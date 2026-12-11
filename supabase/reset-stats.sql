-- RESET the statistics of ONE account (or of ALL of them for the launch): cards,
-- packs opened, welcome packs, score, Maiakart results.
-- Username and password are kept. Cannot be undone: read the check at the end
-- before the commit, and run it in the Supabase SQL Editor.
--
-- HOW TO USE: write the username on the first line of step 2 (between the quotes),
-- or '*' to reset EVERY account. Then run the whole file.
--
-- Removed from the profile: score, and the game keys of "data"
-- (cards = collection, pack = pack of the day, packs = packs opened,
-- kart = Maiakart results, mega = Mega Maia-packs opened, starter = welcome packs,
-- shop = cosmetics bought and points spent, squive = Maia-squive results).
-- Any other key stored in "data" stays. The account starts again with its
-- welcome packs, like a new one.

-- 1. What will be erased (optional, run it alone first):
-- select username, score, data from public.profiles order by score desc;

-- 2. The reset
begin;

-- >>> THE ACCOUNT TO RESET: its username, or '*' for everyone <<<
create temp table reset_target on commit drop as
select 'NOM_DU_COMPTE'::text as username;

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
    data = coalesce(p.data, '{}'::jsonb) - 'cards' - 'pack' - 'packs' - 'kart' - 'mega' - 'starter' - 'shop' - 'squive'
where (select username from reset_target) = '*'
   or lower(p.username) = lower((select username from reset_target));

-- check before validating: the accounts reset have a score of 0 and no game data left
select count(*) as accounts_reset,
       coalesce(sum(p.score), 0) as total_score,
       count(*) filter (
           where p.data ? 'cards' or p.data ? 'pack' or p.data ? 'packs' or p.data ? 'kart'
              or p.data ? 'mega' or p.data ? 'starter' or p.data ? 'shop' or p.data ? 'squive'
       ) as with_game_data
from public.profiles p
where (select username from reset_target) = '*'
   or lower(p.username) = lower((select username from reset_target));

commit;


-- 3. Also before production: remove the test function of the extra packs
-- (see dev-revo-unlimited-packs.sql, and the "DEV ONLY" blocks of src/js/cards/pack.js):
-- drop function public.dev_open_pack();
-- And the free shop of the dev: write "devFree": [] in "shop" of ressources/cards/cards.json,
-- run python tools/build-cards.py, then supabase/cards.sql.
