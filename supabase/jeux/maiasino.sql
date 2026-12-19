-- Ranking of Maiasino (Maiaroulette + Maiajack): players ranked by their score = the points they won
-- (the sum of what each winning spin or hand gave) minus the points they lost.
-- Run once in the Supabase SQL Editor, AFTER roulette.sql and jack.sql. Only the games played since
-- these counters exist are counted.
drop function if exists public.casino_ranking();
create function public.casino_ranking()
returns table (username text, won int, lost int, jack_wins int, jack_losses int, blackjacks int,
               roulette_wins int, roulette_losses int, greens int, games int, icon text, banner text)
language sql stable security definer set search_path = '' as $$
    select p.username,
           coalesce((p.data -> 'roulette' ->> 'won')::int, 0) + coalesce((p.data -> 'jack' ->> 'won')::int, 0),
           coalesce((p.data -> 'roulette' ->> 'lost')::int, 0) + coalesce((p.data -> 'jack' ->> 'lost')::int, 0),
           coalesce((p.data -> 'jack' ->> 'wins')::int, 0),
           coalesce((p.data -> 'jack' ->> 'losses')::int, 0),
           coalesce((p.data -> 'jack' ->> 'blackjacks')::int, 0),
           coalesce((p.data -> 'roulette' ->> 'wins')::int, 0),
           coalesce((p.data -> 'roulette' ->> 'losses')::int, 0),
           coalesce((p.data -> 'roulette' ->> 'greens')::int, 0),
           coalesce((p.data -> 'roulette' ->> 'spins')::int, 0) + coalesce((p.data -> 'jack' ->> 'hands')::int, 0),
           p.data -> 'shop' ->> 'icon', p.data -> 'shop' ->> 'banner'
    from public.profiles p
    where coalesce((p.data -> 'roulette' ->> 'spins')::int, 0) + coalesce((p.data -> 'jack' ->> 'hands')::int, 0) > 0
    order by (coalesce((p.data -> 'roulette' ->> 'won')::int, 0) + coalesce((p.data -> 'jack' ->> 'won')::int, 0) - coalesce((p.data -> 'roulette' ->> 'lost')::int, 0) - coalesce((p.data -> 'jack' ->> 'lost')::int, 0)) desc, (coalesce((p.data -> 'roulette' ->> 'won')::int, 0) + coalesce((p.data -> 'jack' ->> 'won')::int, 0)) desc, p.username
    limit 100;
$$;
revoke all on function public.casino_ranking() from public;
grant execute on function public.casino_ranking() to anon, authenticated;
