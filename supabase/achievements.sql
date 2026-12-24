-- Achievements (medals): run once in the Supabase SQL Editor, AFTER cards.sql (it can be run again).
-- Everything is kept in profiles.data -> 'ach':
--   (boutiste, tresor and cent are taken back when what they needed grows: a card, a shop item, an achievement)
--   done       { achievement: day it was obtained (YYYY-MM-DD) }, the evolving ones have one key per level
--              (packs_1 .. packs_6, megas_1 .. megas_6, rows_1 .. rows_7, crash_1 .. crash_10)
--   counters   { rows: rows crossed in Maia-squive, crash: crashes (Maiakart) and deaths (Maia-squive) }
--   paid       { achievement: true } the ones whose reward was given; points: the total, added to the shop points
--   selected   up to 3 medals shown next to the name of the player in the rankings
-- Some achievements are worked out here (packs and Mega packs opened, collections, account date, counters);
-- the others are reported by the browser (ach_sync) with a list of keys that is checked below.
-- The levels (the numbers to reach) are written in ach_levels(): keep them in step with src/js/achievements.js.

create or replace function public.ach_levels(family text) returns int[]
language sql immutable set search_path = '' as $$
    select case family
        when 'packs' then array[10, 50, 100, 500, 1000, 2000]
        when 'megas' then array[1, 5, 10, 50, 100, 500]
        when 'rows'  then array[50, 100, 200, 500, 1000, 5000, 10000, 50000, 100000, 500000]
        when 'crash' then array[10, 50, 100, 200, 500, 1000, 5000, 10000, 50000, 100000]
    end;
$$;

-- The reward of each achievement, in shop points (paid once, the first time it is obtained, and kept
-- even if the medal is taken back; see data.ach.points, added to the shop balance by shop_balance()):
-- 1 000 or 5 000 for the simple ones, 10 000 for each Fan, 100 000 for 100%, Treasure Hunter and
-- Jusqu'au-boutiste (and Artiste peintre and Membre du premier jour, by choice), 1 000 000 for the secret shiny one, and for the evolving ones a rise from 1 000 (level 1) to 100 000 (last level).
create or replace function public.ach_rewards() returns jsonb
language sql immutable set search_path = '' as $$
    select jsonb_build_object(
               'depart', 1000, 'nouveau', 1000, 'glace', 1000, 'artiste', 100000, 'explosif', 1000, 'depuis', 1000,
               'noel', 1000, 'copieur', 1000, 'editeur_gif', 1000, 'jval', 1000, 'megaclown', 1000,
               'tout_casse', 5000, 'conduite', 5000, 'premier_jour', 100000, 'hacker', 5000, 'revolution', 100000,
               'fan_maia', 10000, 'fan_duddy', 10000, 'fan_lunaris', 10000, 'fan_bellegarde', 10000,
               'boutiste', 100000, 'tresor', 100000, 'cent', 100000, 'shiny', 1000000,
               'boss_slayer', 100000, 'lasthit', 100000, 'mvp', 100000)
           || (select jsonb_object_agg(t.family || '_' || i, t.points[i])
               from (values
                   ('packs', array[1000, 2500, 6000, 16000, 40000, 100000]),
                   ('megas', array[1000, 2500, 6000, 16000, 40000, 100000]),
                   ('rows', array[1000, 2000, 4500, 10000, 22000, 46000, 100000, 150000, 250000, 500000]),
                   ('crash', array[1000, 1700, 2800, 4600, 7700, 13000, 22000, 36000, 60000, 100000])
               ) as t(family, points), generate_subscripts(t.points, 1) as i);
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
    raid_flags jsonb;
    shown text; -- the day shown for "Depuis": the account date, but never before the launch of Beyzone
    family text;
    levels int[];
    value int;
    level int;
    key text;
    allowed text[] := array['depart', 'glace', 'tout_casse', 'artiste', 'explosif', 'conduite', 'noel',
                            'editeur_gif', 'copieur', 'jval', 'hacker', 'megaclown', 'revolution'];
    owned jsonb;
    col record;
    complete boolean;
    every boolean := true;
    bought_all boolean;
    rewards jsonb := public.ach_rewards();
    paid jsonb;
    points int;
    gain jsonb := '{}'::jsonb;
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
    paid := coalesce(ach -> 'paid', '{}'::jsonb);
    points := coalesce((ach ->> 'points')::int, 0);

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
    shown := greatest(created, '2026-12-22'); -- (an account older than the launch shows the launch day)
    done := done || jsonb_build_object('depuis', shown); -- (also corrects the day kept by the older accounts)
    -- the accounts created on the launch days (the 22nd and the 23rd) or before, and anyone who signs in those days
    if (created <= '2026-12-23' or today in ('2026-12-22', '2026-12-23')) and not done ? 'premier_jour' then
        done := done || jsonb_build_object('premier_jour',
            case when today in ('2026-12-22', '2026-12-23') then today else shown end);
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

    -- the collections (without their shiny cards): "fan_<name>" when one is complete, "boutiste" when all of them are
    -- (taken back when a card or a collection is added)
    owned := public.cards_net(content);
    for col in select c.value ->> 'name' as name, c.value -> 'cards' as cards
               from jsonb_array_elements(cfg -> 'collections') as c(value) loop
        select (count(*) > 0 and bool_and(coalesce((owned ->> card.id)::int, 0) > 0))
          into complete
        from jsonb_each(col.cards) as r(rarity, list), jsonb_array_elements_text(r.list) as card(id)
        where r.rarity <> 'shiny'; -- (the secret shiny cards are not needed: they have a medal of their own)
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

    -- "shiny" (secret, not needed for the 100%): every shiny card owned. Taken back when a new one appears.
    select (count(*) > 0 and bool_and(coalesce((owned ->> card.id)::int, 0) > 0)) into complete
    from jsonb_array_elements(cfg -> 'collections') as c(value),
         jsonb_each(c.value -> 'cards') as r(rarity, list), jsonb_array_elements_text(r.list) as card(id)
    where r.rarity = 'shiny';
    if coalesce(complete, false) then
        if not done ? 'shiny' then
            done := done || jsonb_build_object('shiny', today);
        end if;
    else
        done := done - 'shiny';
    end if;

    -- "tresor": the whole shop bought (the icon and the banner of every card that has them, the special
    -- icons, the wallpapers; the shiny ones are not sold). Taken back when a new item arrives in the shop.
    select exists (select 1 from jsonb_array_elements(cfg -> 'collections') as c(value),
                        jsonb_each(c.value -> 'cards') as r(rarity, list), jsonb_array_elements_text(r.list) as card(id)
                   where r.rarity <> 'shiny')
       and not exists (
            select 1 from jsonb_array_elements(cfg -> 'collections') as c(value),
                 jsonb_each(c.value -> 'cards') as r(rarity, list), jsonb_array_elements_text(r.list) as card(id)
            where r.rarity <> 'shiny'
              and (not coalesce((content -> 'shop' -> 'icons') ? card.id, false)
                   or (not coalesce((cfg -> 'nobanner') ? card.id, false)
                       and not coalesce((content -> 'shop' -> 'banners') ? card.id, false))))
       and not exists (
            select 1 from jsonb_array_elements(coalesce(cfg -> 'shop' -> 'specials', '[]'::jsonb)) as sp(value)
            where not coalesce((sp.value ->> 'xmasOnly')::boolean, false) -- (a seasonal icon is not always on sale: not needed)
              and not coalesce((content -> 'shop' -> 'icons') ? (sp.value ->> 'id'), false))
       and not exists (
            select 1 from jsonb_array_elements_text(coalesce(cfg -> 'shop' -> 'wallpapers', '[]'::jsonb)) as w(value)
            where not coalesce((content -> 'shop' -> 'wallpapers') ? w.value, false))
      into bought_all;
    if bought_all then
        if not done ? 'tresor' then
            done := done || jsonb_build_object('tresor', today);
        end if;
    else
        done := done - 'tresor';
    end if;

    -- The Raid (see jeux/raid.sql; not needed for the 100%): "boss_slayer" a boss beaten while having hit it, "lasthit" the last blow,
    -- "mvp" the most damage of a raid that is over. Skipped while raid.sql has not been run.
    if to_regclass('public.raid_damage') is not null then
        execute $q$select jsonb_build_object(
            'boss_slayer', exists (select 1 from public.raid_damage d join public.raids r on r.id = d.raid
                                   where d.player = $1 and r.status = 'won'),
            'lasthit', exists (select 1 from public.raids r where r.last_hit = $1),
            'mvp', exists (select 1 from (select distinct on (d.raid) d.raid, d.player
                                          from public.raid_damage d join public.raids r on r.id = d.raid
                                          where r.status in ('won', 'lost')
                                          order by d.raid, d.magic + d.physical desc, d.player) t where t.player = $1))$q$
        into raid_flags using player;
        foreach key in array array['boss_slayer', 'lasthit', 'mvp'] loop
            if (raid_flags ->> key)::boolean and not done ? key then
                done := done || jsonb_build_object(key, today);
            end if;
        end loop;
    end if;

    -- "cent" (100%): every other achievement obtained (except "premier_jour": only the accounts of the first days can have it, and the packs / Mega packs levels: too long to reach). Taken back when a new achievement is added.
    every := true;
    foreach key in array array['depart', 'nouveau', 'glace', 'tout_casse', 'artiste', 'explosif', 'conduite', 'boutiste',
                               'noel', 'depuis', 'editeur_gif', 'copieur', 'jval', 'hacker', 'megaclown', 'revolution', 'tresor']
                         || array(select 'fan_' || lower(c.value ->> 'name')
                                  from jsonb_array_elements(cfg -> 'collections') as c(value)
                                  where exists (select 1 from jsonb_each(c.value -> 'cards') as r(rarity, list)
                                                where jsonb_array_length(r.list) > 0)) loop
        every := every and done ? key;
    end loop;
    foreach family in array array['rows', 'crash'] loop
        for level in 1 .. array_length(public.ach_levels(family), 1) loop
            every := every and done ? (family || '_' || level);
        end loop;
    end loop;
    if every then
        if not done ? 'cent' then
            done := done || jsonb_build_object('cent', today);
        end if;
    else
        done := done - 'cent';
    end if;

    -- the medals shown: at most 3, obtained
    select coalesce(jsonb_agg(s.value order by s.first), '[]'::jsonb) into selected
    from (select e.value, min(e.ord) as first
          from jsonb_array_elements_text(selected) with ordinality as e(value, ord)
          where done ? e.value group by e.value order by min(e.ord) limit 3) s;

    -- the reward of each achievement, paid once
    for key in select k.key from jsonb_object_keys(done) as k(key) loop
        if not paid ? key then
            paid := paid || jsonb_build_object(key, true);
            points := points + coalesce((rewards ->> key)::int, 0);
            gain := gain || jsonb_build_object(key, coalesce((rewards ->> key)::int, 0));
        end if;
    end loop;

    update public.profiles
    set data = jsonb_set(content, '{ach}', jsonb_build_object(
        'done', done, 'counters', counters, 'selected', selected, 'paid', paid, 'points', points))
    where id = player;

    return jsonb_build_object(
        'done', done,
        'selected', selected,
        'progress', progress,
        'since', shown,
        'points', points,
        'rewards', rewards,
        'gain', gain,
        'new', (select coalesce(jsonb_agg(k.key), '[]'::jsonb) from jsonb_object_keys(done) as k(key) where not before ? k.key),
        -- the ones taken back (boutiste, tresor, cent): the player is told
        'lost', (select coalesce(jsonb_agg(k.key), '[]'::jsonb) from jsonb_object_keys(before) as k(key) where not done ? k.key));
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
revoke all on function public.ach_rewards() from public, anon, authenticated;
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
