-- Maiakart: results and ranking of the players.
-- Run once in the Supabase SQL Editor, AFTER cards.sql (which already forbids
-- the browser to write in `profiles`: results only go through these functions).
-- Everything is kept in profiles.data -> 'kart':
--   races, finishes  number of races played / finished
--   perfects         races finished without touching a vehicle ("Perfect !")
--   total            sum of the scores of all the races (points to spend in the shop)
--   bestScore        best score, with bestScoreTime / bestScoreHits of that race
--   bestTime         best time of a finished race (ms): the ranking is made on it,
--                    with bestTimeScore / bestTimeHits / bestTimeGrazes (dodges) / bestTimeCombo (best combo) of that race
--   startedAt        start of the race in progress (set by kart_start)
--
-- The race itself runs in the browser, so a result cannot be fully proven.
-- The server refuses the impossible ones: no start, a score above what the speed
-- limit allows.

-- A race begins: the server notes the time
create or replace function public.kart_start() returns void
language plpgsql security definer set search_path = '' as $$
declare
    player uuid := auth.uid();
begin
    if player is null then
        raise exception 'sign in first';
    end if;
    update public.profiles p
    set data = coalesce(p.data, '{}'::jsonb) || jsonb_build_object(
        'kart', coalesce(p.data -> 'kart', '{}'::jsonb)
                || jsonb_build_object('startedAt', extract(epoch from clock_timestamp())))
    where p.id = player;
end;
$$;

-- A race ends. score: points after the penalties (up to 500 to 2000 per vehicle touched, by speed);
-- time_ms: duration of the race; hits: vehicles touched; finished: the line
-- was crossed (otherwise the time ran out); grazes: vehicles passed very close, graze_points: what they gave (100 points, +100 for each level of the combo, see the game).
-- One result per start.
drop function if exists public.kart_finish(int, int, int, boolean); -- (the old ones, without grazes)
drop function if exists public.kart_finish(int, int, int, boolean, int);
drop function if exists public.kart_finish(int, int, int, boolean, int, int, int, int); -- (the one with the item boxes)
drop function if exists public.kart_box();
drop function if exists public.kart_finish(int, int, int, boolean, int, int);
create or replace function public.kart_finish(score int, time_ms int, hits int, finished boolean, grazes int default 0, graze_points int default 0,
                                         max_combo int default 0)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    player uuid := auth.uid();
    content jsonb;
    kart jsonb;
    started numeric;
begin
    if player is null then
        raise exception 'sign in first';
    end if;
    select p.data into content from public.profiles p where p.id = player for update;
    kart := coalesce(content -> 'kart', '{}'::jsonb);
    started := (kart ->> 'startedAt')::numeric;
    if started is null then
        raise exception 'no race in progress';
    end if;
    -- one message per check, to know which one refuses a result
    if score < 0 or hits < 0 then
        raise exception 'invalid result: negative score or hits (score %, hits %)', score, hits;
    end if;
    if time_ms < 1000 or time_ms > 900000 then
        raise exception 'invalid result: time out of range (% ms)', time_ms;
    end if;
    if grazes < 0 or grazes > time_ms / 1000.0 * 2 then -- (a vehicle gives a graze once per 1.5 s at most)
        raise exception 'invalid result: % grazes in % ms', grazes, time_ms;
    end if;
    if graze_points < 0 or graze_points > 100 * grazes * (grazes + 1) / 2 then -- (at most: one single combo, 100 + 200 + 300…)
        raise exception 'invalid result: % points for % grazes', graze_points, grazes;
    end if;
    if max_combo < 0 or max_combo > grazes then -- (a combo is made of dodges in a row)
        raise exception 'invalid result: combo % for % grazes', max_combo, grazes;
    end if;
    if score > time_ms / 1000.0 * 225 + 500 + graze_points then -- the speed limit is 200, 225 during a boost (a graze), plus the points of the grazes
        raise exception 'invalid result: score % too high for % ms', score, time_ms;
    end if;

    kart := (kart - 'startedAt') || jsonb_build_object(
        'races', coalesce((kart ->> 'races')::int, 0) + 1,
        'finishes', coalesce((kart ->> 'finishes')::int, 0) + (case when finished then 1 else 0 end),
        'perfects', coalesce((kart ->> 'perfects')::int, 0) + (case when finished and hits = 0 then 1 else 0 end),
        'total', coalesce((kart ->> 'total')::int, 0) + score); -- points won, to spend in the shop
    if score > coalesce((kart ->> 'bestScore')::int, -1) then
        kart := kart || jsonb_build_object(
            'bestScore', score, 'bestScoreTime', time_ms, 'bestScoreHits', hits);
    end if;
    if finished and time_ms < coalesce((kart ->> 'bestTime')::int, 2147483647) then
        kart := kart || jsonb_build_object('bestTime', time_ms, 'bestTimeScore', score, 'bestTimeHits', hits, 'bestTimeGrazes', grazes, 'bestTimeCombo', max_combo);
    end if;
    update public.profiles p set data = jsonb_set(coalesce(content, '{}'::jsonb), '{kart}', kart)
    where p.id = player;
    return kart;
end;
$$;

-- Everyone's results, for the ranking page (nothing else is exposed)
-- The result changed: the old function is dropped first.
-- Ranked by the best time of a finished race; the players who never finished come after
drop function if exists public.kart_ranking();
create function public.kart_ranking()
returns table (username text, best_time int, best_time_score int, best_time_hits int,
               best_score int, races int, finishes int, perfects int, best_grazes int, best_combo int, icon text, banner text)
language sql stable security definer set search_path = '' as $$
    select p.username,
           (p.data -> 'kart' ->> 'bestTime')::int,
           (p.data -> 'kart' ->> 'bestTimeScore')::int,
           (p.data -> 'kart' ->> 'bestTimeHits')::int,
           (p.data -> 'kart' ->> 'bestScore')::int,
           (p.data -> 'kart' ->> 'races')::int,
           coalesce((p.data -> 'kart' ->> 'finishes')::int, 0),
           coalesce((p.data -> 'kart' ->> 'perfects')::int, 0),
           (p.data -> 'kart' ->> 'bestTimeGrazes')::int,
           (p.data -> 'kart' ->> 'bestTimeCombo')::int,
           p.data -> 'shop' ->> 'icon', p.data -> 'shop' ->> 'banner'
    from public.profiles p
    where (p.data -> 'kart' ->> 'races')::int > 0
    order by 2 nulls last, 5 desc, p.username
    limit 100;
$$;

revoke all on function public.kart_start() from public, anon;
revoke all on function public.kart_finish(int, int, int, boolean, int, int, int) from public, anon;
revoke all on function public.kart_ranking() from public;
grant execute on function public.kart_start() to authenticated;
grant execute on function public.kart_finish(int, int, int, boolean, int, int, int) to authenticated;
grant execute on function public.kart_ranking() to anon, authenticated;
