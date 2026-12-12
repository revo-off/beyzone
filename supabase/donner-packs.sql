-- Gives packs and Mega packs to a player. Run it in the Supabase SQL Editor (it can be run
-- again: each run adds the numbers below, it never replaces them).
--   - "packs": extra packs to open right away, one after the other, on top of the daily pack
--     (the same mechanism as the welcome packs: "Ouvrir le paquet suivant" on the pack page)
--   - "megas": Mega Maia-packs added to the ones to open (as if bought in the shop)
-- Run supabase/cards.sql first if it has changed.

begin;

-- >>> THE PLAYER, AND HOW MANY OF EACH <<<
create temp table gift on commit drop as
select 'pseudo'::text as username,  -- the username of the account
       5 as packs,                  -- packs to give (0 for none)
       1 as megas;                  -- Mega packs to give (0 for none)

-- the account must exist: otherwise nothing is done
do $$
declare
    target text := (select username from gift);
begin
    if not exists (select 1 from public.profiles p where lower(p.username) = lower(target)) then
        raise exception 'Account not found: "%". Write its username in the line above.', target;
    end if;
end;
$$;

update public.profiles p
set data = jsonb_set(
        jsonb_set(
            coalesce(p.data, '{}'::jsonb),
            '{starter}',
            jsonb_build_object('left', public.starter_left(
                (select c.config from public.card_config c), coalesce(p.data, '{}'::jsonb)) + g.packs)),
        '{mega}',
        coalesce(p.data -> 'mega', '{}'::jsonb)
            || jsonb_build_object('bought', coalesce((p.data -> 'mega' ->> 'bought')::int, 0) + g.megas))
from gift g
where lower(p.username) = lower(g.username);

-- check before validating: the packs and Mega packs the player has to open now
select p.username,
       public.starter_left((select c.config from public.card_config c), p.data) as packs_waiting,
       coalesce((p.data -> 'mega' ->> 'bought')::int, 0) as megas_bought
from public.profiles p
where lower(p.username) = lower((select username from gift));

commit;
