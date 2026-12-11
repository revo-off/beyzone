-- Maia-squive: results and ranking of the players.
-- Run once in the Supabase SQL Editor, AFTER cards.sql (which already forbids the browser
-- to write in `profiles`: results only go through these functions).
-- Everything is kept in profiles.data -> 'squive':
--   games       number of games played
--   bestScore   best score (the rows crossed x the multiplier), with bestHops = the rows
--   total       sum of the scores of all the games
--   startedAt   start of the game in progress (set by squive_start)
--
-- The game runs in the browser, so a result cannot be fully proven. The server refuses the
-- impossible ones: no start, a time longer than the real time elapsed since the start, more
-- rows than the player can cross in that time (a step takes 0.2 s), a score that is not the
-- rows x the multiplier (x10, +10 at each golden line, every 50 rows, up to x100), more Mega
-- packs than the 100-row lines crossed. The Mega packs picked up are added to the packs the
-- player can open (data.mega.bought, like the ones bought in the shop).

-- A game begins: the server notes the time
create or replace function public.squive_start() returns void
language plpgsql security definer set search_path = '' as $$
declare
    player uuid := auth.uid();
begin
    if player is null then
        raise exception 'sign in first';
    end if;
    update public.profiles p
    set data = coalesce(p.data, '{}'::jsonb) || jsonb_build_object(
        'squive', coalesce(p.data -> 'squive', '{}'::jsonb)
                  || jsonb_build_object('startedAt', extract(epoch from clock_timestamp())))
    where p.id = player;
end;
$$;

-- A game ends (the player is hit, drowned or carried off the board). hops: the rows crossed;
-- score: hops x the multiplier; time_ms: duration of the game; packs: the Mega packs picked up.
-- One result per start.
drop function if exists public.squive_finish(int, int, int);
create or replace function public.squive_finish(score int, hops int, time_ms int, packs int default 0)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    player uuid := auth.uid();
    content jsonb;
    game jsonb;
    started numeric;
    elapsed numeric; -- seconds since squive_start
    factor int := least(10 + 10 * (hops / 50), 100); -- x10, +10 every 50 rows, up to x100
begin
    if player is null then
        raise exception 'sign in first';
    end if;
    select p.data into content from public.profiles p where p.id = player for update;
    game := coalesce(content -> 'squive', '{}'::jsonb);
    started := (game ->> 'startedAt')::numeric;
    if started is null then
        raise exception 'no game in progress';
    end if;
    elapsed := extract(epoch from clock_timestamp()) - started;
    if hops < 0 or score <> hops * factor then
        raise exception 'invalid result: the score is the rows x % (score %, rows %)', factor, score, hops;
    end if;
    if packs < 0 or packs > hops / 100 then
        raise exception 'invalid result: % Mega packs for % rows', packs, hops;
    end if;
    if time_ms < 0 or time_ms > 3600000 then
        raise exception 'invalid result: time out of range (% ms)', time_ms;
    end if;
    if time_ms / 1000.0 > elapsed + 3 then -- longer than the real time
        raise exception 'invalid result: time % ms but only % s since the start', time_ms, round(elapsed, 1);
    end if;
    if hops > time_ms / 1000.0 * 5.2 + 3 then -- a step takes 0.2 s
        raise exception 'invalid result: % rows in % ms', hops, time_ms;
    end if;

    game := (game - 'startedAt') || jsonb_build_object(
        'games', coalesce((game ->> 'games')::int, 0) + 1,
        'total', coalesce((game ->> 'total')::int, 0) + score);
    if score > coalesce((game ->> 'bestScore')::int, -1) then
        game := game || jsonb_build_object('bestScore', score, 'bestHops', hops);
    end if;
    content := jsonb_set(coalesce(content, '{}'::jsonb), '{squive}', game);
    if packs > 0 then -- the Mega packs picked up: to open, like the ones of the shop
        content := jsonb_set(content, '{mega}', coalesce(content -> 'mega', '{}'::jsonb)
            || jsonb_build_object('bought', coalesce((content -> 'mega' ->> 'bought')::int, 0) + packs));
    end if;
    update public.profiles p set data = content where p.id = player;
    return game || jsonb_build_object('packs', packs);
end;
$$;

-- Everyone's results, for the ranking page (nothing else is exposed)
-- (the result changed: best_hops)
drop function if exists public.squive_ranking();
create function public.squive_ranking()
returns table (username text, best_score int, best_hops int, games int, icon text, banner text)
language sql stable security definer set search_path = '' as $$
    select p.username,
           coalesce((p.data -> 'squive' ->> 'bestScore')::int, 0),
           coalesce((p.data -> 'squive' ->> 'bestHops')::int, 0),
           (p.data -> 'squive' ->> 'games')::int,
           p.data -> 'shop' ->> 'icon', p.data -> 'shop' ->> 'banner'
    from public.profiles p
    where (p.data -> 'squive' ->> 'games')::int > 0
    order by 2 desc, 4, p.username
    limit 100;
$$;

revoke all on function public.squive_start() from public, anon;
revoke all on function public.squive_finish(int, int, int, int) from public, anon;
revoke all on function public.squive_ranking() from public;
grant execute on function public.squive_start() to authenticated;
grant execute on function public.squive_finish(int, int, int, int) to authenticated;
grant execute on function public.squive_ranking() to anon, authenticated;
