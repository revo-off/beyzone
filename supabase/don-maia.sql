-- "Don Maia": the account shown apart, in a gold box fixed at the top of the rankings (Collection, Maiakart,
-- Maia-squive). The box always gives its real rank and its score; the account stays in the rankings too.
-- Run in the Supabase SQL Editor (it can be run again: it replaces the account each time).
-- >>> WRITE THE USERNAME BELOW (between the quotes), or leave '' to have no Don Maia <<<

create table if not exists public.don_maia (
    id boolean primary key default true check (id), -- (one single row)
    username text
);
alter table public.don_maia enable row level security; -- read by the function only
revoke all on public.don_maia from anon, authenticated;

do $$
declare
    target text := '';  -- <<< THE ACCOUNT
begin
    if target <> '' and not exists (select 1 from public.profiles p where lower(p.username) = lower(target)) then
        raise exception 'Account not found: "%". Write its username in the line above.', target;
    end if;
    insert into public.don_maia (id, username)
    values (true, nullif(target, ''))
    on conflict (id) do update set username = excluded.username;
end;
$$;

-- The username of the Don Maia (null if there is none): the rankings find it here
create or replace function public.don_maia() returns text
language sql stable security definer set search_path = '' as $$
    select p.username
    from public.don_maia d
    join public.profiles p on lower(p.username) = lower(d.username)
    limit 1;
$$;

revoke all on function public.don_maia() from public;
grant execute on function public.don_maia() to anon, authenticated;

-- check: the account in place
select (select username from public.don_maia) as don_maia, public.don_maia() as found_in_profiles;
