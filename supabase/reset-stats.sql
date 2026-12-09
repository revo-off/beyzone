-- LAUNCH: resets the statistics of ALL players (cards, packs opened, score).
-- Usernames and passwords are kept. Cannot be undone: run it once, in the
-- Supabase SQL Editor, only when you are ready.
--
-- Removed from each profile: score, and the game keys of "data"
-- (cards = collection, pack = pack of the day, packs = packs opened,
-- kart = Maiakart results).
-- Any other key stored in "data" stays.

-- 1. What will be erased (optional, run it alone first):
-- select username, score, data from public.profiles order by score desc;

-- 2. The reset
begin;

update public.profiles
set score = 0,
    data = coalesce(data, '{}'::jsonb) - 'cards' - 'pack' - 'packs' - 'kart';

-- check before validating: every score is 0 and no card is left
select count(*) as players,
       coalesce(sum(score), 0) as total_score,
       count(*) filter (where data ? 'cards' or data ? 'pack' or data ? 'packs' or data ? 'kart') as with_game_data
from public.profiles;

commit;

-- 3. Also before production (see dev-revo-unlimited-packs.sql):
-- drop function public.dev_open_pack();
