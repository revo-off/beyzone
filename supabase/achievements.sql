-- Achievements (medals): run once in the Supabase SQL Editor, AFTER cards.sql (it can be run again).
-- Everything is kept in profiles.data -> 'ach':
--   done       { achievement: day it was obtained (YYYY-MM-DD) }, the evolving ones have one key per level
--              (packs_1 .. packs_6, megas_1 .. megas_6, rows_1 .. rows_7, crash_1 .. crash_10)
--   counters   { rows: rows crossed in Maia-squive, crash: crashes (Maiakart) and deaths (Maia-squive) }
--   selected   up to 3 medals shown next to the name of the player in the rankings
-- Some achievements are worked out here (packs and Mega packs opened, collections, account date, counters);
-- the others are reported by the browser (ach_sync) with a list of keys that is checked below.
-- The levels (the numbers to reach) are written in ach_levels(): keep them in step with src/js/achievements.js.

create or replace function public.ach_levels(family text) returns int[]
language sql immutable set search_path = '' as $$
    select case family
        when 'packs' then array[10, 50, 100, 1000, 5000, 10000]
        when 'megas' then array[1, 5, 10, 100, 500, 1000]
        when 'rows'  then array[50, 100, 200, 500, 1000, 5000, 10000]
        when 'crash' then array[10, 50, 100, 200, 500, 1000, 5000, 10000, 50000, 100000]
    end;
$$;

-- Works out the achievements of the signed-in player. report: the achievements the browser says were
-- done (checked against a list); bump / amount: a counter that grows (rows, crash).
create or replace function public.ach_run(report text[], bump text, amount int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    player uuid := auth.uid();
    content jsonb;
    cfg jsonb;
    ach jsonb;
    done jsonb;
    before jsonb;
    counters jsonb;
    selected jsonb;
    today text := to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD');
    created text;
    family text;
    levels int[];
    value int;
    level int;
    key text;
    allowed text[] := array['depart', 'glace', 'tout_casse', 'artiste', 'explosif', 'conduite', 'noel',
                            'editeur_gif', 'copieur', 'jval', 'hacker'];
    owned jsonb;
    col record;
    complete boolean;
    every boolean := true;
    seen boolean := false;
    progress jsonb;
begin
    if player is null then
        raise exception 'sign in first';
    end if;
    select p.data into content from public.profiles p where p.id = player for update;
    select c.config into cfg from public.card_config c;
    content := coalesce(content, '{}'::jsonb);
    ach := coalesce(content -> 'ach', '{}'::jsonb);
    done := coalesce(ach -> 'done', '{}'::jsonb);
    before := done;
    counters := coalesce(ach -> 'counters', '{}'::jsonb);
    selected := coalesce(ach -> 'selected', '[]'::jsonb);

    -- a counter that grows (a limit per call: a game cannot cross thousands of rows at once)
    if bump in ('rows', 'crash') and amount > 0 then
        counters := counters || jsonb_build_object(bump,
            coalesce((counters ->> bump)::int, 0) + least(amount, case when bump = 'rows' then 5000 else 500 end));
    end if;

    -- the ones reported by the browser
    if report is not null then
        foreach key in array report loop
            if key = any (allowed) and not done ? key then
                done := done || jsonb_build_object(key, today);
            end if;
        end loop;
    end if;

    -- a first connection, and the date of the account
    if not done ? 'nouveau' then
        done := done || jsonb_build_object('nouveau', today);
    end if;
    select to_char(u.created_at at time zone 'Europe/Paris', 'YYYY-MM-DD') into created from auth.users u where u.id = player;
    created := coalesce(created, today);
    if not done ? 'depuis' then
        done := done || jsonb_build_object('depuis', created);
    end if;
    if created in ('2026-12-21', '2026-12-22') and not done ? 'premier_jour' then
        done := done || jsonb_build_object('premier_jour', created);
    end if;

    -- the evolving ones
    progress := jsonb_build_object(
        'packs', public.packs_opened(content),
        'megas', coalesce((content -> 'mega' ->> 'opened')::int, 0),
        'rows', coalesce((counters ->> 'rows')::int, 0),
        'crash', coalesce((counters ->> 'crash')::int, 0));
    foreach family in array array['packs', 'megas', 'rows', 'crash'] loop
        levels := public.ach_levels(family);
        value := (progress ->> family)::int;
        for level in 1 .. array_length(levels, 1) loop
            key := family || '_' || level;
            if value >= levels[level] and not done ? key then
                done := done || jsonb_build_object(key, today);
            end if;
        end loop;
    end loop;

    -- the collections: "fan_<name>" when one is complete, "boutiste" when all of them are
    -- (taken back when a card or a collection is added)
    owned := public.cards_net(content);
    for col in select c.value ->> 'name' as name, c.value -> 'cards' as cards
               from jsonb_array_elements(cfg -> 'collections') as c(value) loop
        select (count(*) > 0 and bool_and(coalesce((owned ->> card.id)::int, 0) > 0))
          into complete
        from jsonb_each(col.cards) as r(rarity, list), jsonb_array_elements_text(r.list) as card(id);
        if coalesce(complete, false) then
            seen := true;
            key := 'fan_' || lower(col.name);
            if not done ? key then
                done := done || jsonb_build_object(key, today);
            end if;
        elsif complete is not null then
            seen := true;
            every := false;
        end if;
    end loop;
    if seen and every then
        if not done ? 'boutiste' then
            done := done || jsonb_build_object('boutiste', today);
        end if;
    else
        done := done - 'boutiste';
    end if;

    -- the medals shown: at most 3, obtained
    select coalesce(jsonb_agg(s.value order by s.first), '[]'::jsonb) into selected
    from (select e.value, min(e.ord) as first
          from jsonb_array_elements_text(selected) with ordinality as e(value, ord)
          where done ? e.value group by e.value order by min(e.ord) limit 3) s;

    update public.profiles
    set data = jsonb_set(content, '{ach}', jsonb_build_object('done', done, 'counters', counters, 'selected', selected))
    where id = player;

    return jsonb_build_object(
        'done', done,
        'selected', selected,
        'progress', progress,
        'since', created,
        'new', (select coalesce(jsonb_agg(k.key), '[]'::jsonb) from jsonb_object_keys(done) as k(key) where not before ? k.key));
end;
$$;

create or replace function public.ach_sync(report text[] default '{}') returns jsonb
language sql security definer set search_path = '' as $$
    select public.ach_run(report, null, 0);
$$;

create or replace function public.ach_add(counter text, amount int) returns jsonb
language sql security definer set search_path = '' as $$
    select public.ach_run('{}', counter, amount);
$$;

-- The medals worn: up to 3 of the ones obtained, in order
create or replace function public.ach_select(keys text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    player uuid := auth.uid();
begin
    if player is null then
        raise exception 'sign in first';
    end if;
    update public.profiles p
    set data = jsonb_set(coalesce(p.data, '{}'::jsonb), '{ach}',
        coalesce(p.data -> 'ach', '{}'::jsonb) || jsonb_build_object('selected', to_jsonb(coalesce(keys, '{}'::text[]))))
    where p.id = player;
    return public.ach_run('{}', null, 0); -- (keeps only the ones obtained, 3 at most)
end;
$$;

-- How many players have each achievement: { total, counts: { key: n } }
create or replace function public.ach_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'total', (select count(*) from public.profiles),
        'counts', coalesce((
            select jsonb_object_agg(t.key, t.n)
            from (select k.key, count(*) as n
                  from public.profiles p, jsonb_object_keys(coalesce(p.data -> 'ach' -> 'done', '{}'::jsonb)) as k(key)
                  group by k.key) t), '{}'::jsonb));
$$;

-- The medals worn by each player (for the rankings, open to everyone): [{ k: achievement, d: day obtained }]
create or replace function public.ach_medals() returns table (username text, medals jsonb)
language sql stable security definer set search_path = '' as $$
    select p.username,
           (select coalesce(jsonb_agg(jsonb_build_object('k', e.value, 'd', p.data -> 'ach' -> 'done' ->> e.value) order by e.ord), '[]'::jsonb)
            from jsonb_array_elements_text(p.data -> 'ach' -> 'selected') with ordinality as e(value, ord)
            where (p.data -> 'ach' -> 'done') ? e.value)
    from public.profiles p
    where jsonb_array_length(coalesce(p.data -> 'ach' -> 'selected', '[]'::jsonb)) > 0;
$$;

revoke all on function public.ach_levels(text) from public, anon, authenticated;
revoke all on function public.ach_run(text[], text, int) from public, anon, authenticated;
revoke all on function public.ach_sync(text[]) from public, anon;
revoke all on function public.ach_add(text, int) from public, anon;
revoke all on function public.ach_select(text[]) from public, anon;
revoke all on function public.ach_stats() from public, anon;
revoke all on function public.ach_medals() from public;
grant execute on function public.ach_sync(text[]) to authenticated;
grant execute on function public.ach_add(text, int) to authenticated;
grant execute on function public.ach_select(text[]) to authenticated;
grant execute on function public.ach_stats() to authenticated;
grant execute on function public.ach_medals() to anon, authenticated;
