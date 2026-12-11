-- PRODUCTION: removes what only the dev needs. Run it once in the Supabase SQL Editor,
-- when the site goes live (it can be run again).
--
--   1. dev_open_pack(): the unlimited packs of "revo"
--      (supabase/dev-revo-unlimited-packs.sql)
--   2. the free shop of the dev: the usernames of config "shop" > "devFree"
--      (ressources/cards/cards.json) buy everything for free
--
-- Do these too, in the repository:
--   - ressources/cards/cards.json: write "devFree": [] in "shop", then run
--     python tools/build-cards.py : without this, running cards.sql again would give the
--     free shop back to revo (this file empties the list in the database only).
--   - src/js/cards/pack.js: delete the blocks marked "DEV ONLY" (the button "Nouveau
--     paquet (dev)": without the function above, it would only show an error).
--   - delete supabase/dev-revo-unlimited-packs.sql.
-- To reset every account before the launch, see supabase/reset-stats.sql.

begin;

-- 1. The unlimited packs of the dev
drop function if exists public.dev_open_pack();

-- 2. The free shop of the dev
update public.card_config
set config = jsonb_set(config, '{shop,devFree}', '[]'::jsonb)
where config -> 'shop' ? 'devFree';

-- (an old function that nothing uses any more, from before the "Collection" page:
-- uncomment it if it still exists in your database)
-- drop function if exists public.leaderboard();

-- Check before validating: nothing left of the dev
select
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'dev\_%') as dev_functions,
    coalesce((select jsonb_array_length(config -> 'shop' -> 'devFree') from public.card_config), 0) as free_shop_players;

commit;
