-- Ranking shown by the "Classement" page, visible to everyone (even signed out).
-- Run once in the Supabase SQL Editor.
-- Only the username and the score leave the table: the rest of the profiles
-- stays private.
create or replace function public.leaderboard()
returns table (username text, score integer)
language sql stable security definer set search_path = '' as $$
    select p.username, p.score
    from public.profiles p
    order by p.score desc, p.username
    limit 100;
$$;

revoke all on function public.leaderboard() from public;
grant execute on function public.leaderboard() to anon, authenticated;
