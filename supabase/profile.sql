-- Profile of a player, for the window opened from the rankings (click on a profile picture).
-- Run once in the Supabase SQL Editor, AFTER cards.sql, achievements.sql and the games (kart.sql, squive.sql).
-- Open to everyone, like the rankings. It only gives what the rankings already show or summarise: the
-- achievements obtained (their name and day, never how to win them), the cards counted, the stats of the games.
drop function if exists public.player_profile(text);
create function public.player_profile(target text) returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'username', p.username,
        'icon', p.data -> 'shop' ->> 'icon',
        'banner', p.data -> 'shop' ->> 'banner',
        -- the day shown for the account, never before the launch of Beyzone (same rule as the achievement "Depuis")
        'created', greatest(coalesce(to_char(u.created_at at time zone 'Europe/Paris', 'YYYY-MM-DD'), '2026-12-21'), '2026-12-21'),
        'score', p.score,
        'packs', public.packs_opened(coalesce(p.data, '{}'::jsonb)),
        'megas', coalesce((p.data -> 'mega' ->> 'opened')::int, 0),
        'cards', public.cards_net(coalesce(p.data, '{}'::jsonb)),
        'sold', public.cards_sold(coalesce(p.data, '{}'::jsonb)),
        'kart', jsonb_build_object(
            'races', coalesce((p.data -> 'kart' ->> 'races')::int, 0),
            'finishes', coalesce((p.data -> 'kart' ->> 'finishes')::int, 0),
            'perfects', coalesce((p.data -> 'kart' ->> 'perfects')::int, 0),
            'bestTime', (p.data -> 'kart' ->> 'bestTime')::int,
            'bestScore', coalesce((p.data -> 'kart' ->> 'bestScore')::int, 0),
            'total', coalesce((p.data -> 'kart' ->> 'total')::int, 0)),
        'squive', jsonb_build_object(
            'games', coalesce((p.data -> 'squive' ->> 'games')::int, 0),
            'bestScore', coalesce((p.data -> 'squive' ->> 'bestScore')::int, 0),
            'bestHops', coalesce((p.data -> 'squive' ->> 'bestHops')::int, 0),
            'total', coalesce((p.data -> 'squive' ->> 'total')::int, 0)),
        'done', coalesce(p.data -> 'ach' -> 'done', '{}'::jsonb))
    from public.profiles p
    left join auth.users u on u.id = p.id
    where lower(p.username) = lower(target)
    limit 1;
$$;

revoke all on function public.player_profile(text) from public;
grant execute on function public.player_profile(text) to anon, authenticated;
