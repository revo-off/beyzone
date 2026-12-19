begin;

-- >>> THE ACCOUNT TO RESET: its username, or '*' for everyone <<<
create temp table reset_target on commit drop as
select '*'::text as username;

-- the account must exist: otherwise nothing is done
do $$
declare
    target text := (select username from reset_target);
begin
    if target <> '*' and not exists (
        select 1 from public.profiles p where lower(p.username) = lower(target)
    ) then
        raise exception 'Account not found: "%". Write its username in the line above.', target;
    end if;
end;
$$;

update public.profiles p
set score = 0,
    data = coalesce(p.data, '{}'::jsonb) - 'cards' - 'pack' - 'packs' - 'kart' - 'mega' - 'starter' - 'shop' - 'squive' - 'roulette' - 'jack' - 'ach'
where (select username from reset_target) = '*'
   or lower(p.username) = lower((select username from reset_target));

-- check before validating: the accounts reset have a score of 0 and no game data left
select count(*) as accounts_reset,
       coalesce(sum(p.score), 0) as total_score,
       count(*) filter (
           where p.data ? 'cards' or p.data ? 'pack' or p.data ? 'packs' or p.data ? 'kart'
              or p.data ? 'mega' or p.data ? 'starter' or p.data ? 'shop' or p.data ? 'squive' or p.data ? 'roulette' or p.data ? 'jack' or p.data ? 'ach'
       ) as with_game_data
from public.profiles p
where (select username from reset_target) = '*'
   or lower(p.username) = lower((select username from reset_target));

commit;