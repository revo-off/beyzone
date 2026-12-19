-- Maiaroulette: a European roulette (37 pockets: 0 green, 18 red, 18 black) played with the points.
-- Run once in the Supabase SQL Editor, AFTER cards.sql and achievements.sql (ach_grant is used below).
-- Everything is kept in profiles.data -> 'roulette':
--   net     points won - points lost (can be negative): added to the balance of the shop
--   spins   number of spins
--   best    biggest net gain on one spin
--   won, lost, wins, losses, greens   for the ranking (jeux/maiasino.sql)
-- The draw is made HERE, by the server: the browser only sends the bets and shows the result.
-- Bets: [{ "type": "red" | "black" | "number", "n": 0..36 (number only), "amount": points }]
--   red / black pay 1 to 1, a number (0 = the green pocket) pays 35 to 1.

-- The balance of the shop takes the roulette into account (same function as in cards.sql + the roulette)
create or replace function public.shop_balance(content jsonb, points int) returns int
language sql immutable set search_path = '' as $$
    select points + coalesce((content -> 'kart' ->> 'total')::int, 0)
                  + coalesce((content -> 'squive' ->> 'total')::int, 0) -- points won in Maia-squive
                  + coalesce((content -> 'ach' ->> 'points')::int, 0) -- rewards of the achievements (see achievements.sql)
                  + coalesce((content -> 'roulette' ->> 'net')::int, 0) -- points won (or lost) at Maiaroulette
                  + coalesce((content -> 'jack' ->> 'net')::int, 0) -- points won (or lost) at Maiajack (see jeux/jack.sql)
                  + coalesce((content -> 'shop' ->> 'earned')::int, 0) -- (sales before they counted in the score)
                  - coalesce((content -> 'shop' ->> 'spent')::int, 0);
$$;

-- The balance and the stats of the player
create or replace function public.roulette_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    player uuid := auth.uid();
    content jsonb;
    points int;
begin
    if player is null then
        raise exception 'sign in first';
    end if;
    select p.data, p.score into content, points from public.profiles p where p.id = player;
    content := coalesce(content, '{}'::jsonb);
    return jsonb_build_object(
        'balance', public.shop_balance(content, points),
        'net', coalesce((content -> 'roulette' ->> 'net')::int, 0),
        'spins', coalesce((content -> 'roulette' ->> 'spins')::int, 0),
        'best', coalesce((content -> 'roulette' ->> 'best')::int, 0));
end;
$$;

-- One spin: the bets are paid with the balance, the winnings are given back at once
create or replace function public.roulette_spin(bets jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    player uuid := auth.uid();
    content jsonb;
    points int;
    game jsonb;
    bet jsonb;
    kind text;
    pick int;
    stake bigint := 0;
    amount bigint;
    payout bigint := 0;
    pocket int := floor(random() * 37)::int;
    reds int[] := array[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36];
    color text := case when pocket = 0 then 'green' when pocket = any(reds) then 'red' else 'black' end;
    gain int;
    net int;
    all_in boolean;
    wallet int;
begin
    if player is null then
        raise exception 'sign in first';
    end if;
    if bets is null or jsonb_typeof(bets) <> 'array' or jsonb_array_length(bets) = 0 or jsonb_array_length(bets) > 60 then
        raise exception 'invalid bets';
    end if;
    select p.data, p.score into content, points from public.profiles p where p.id = player for update;
    content := coalesce(content, '{}'::jsonb);

    for bet in select value from jsonb_array_elements(bets) loop
        kind := bet ->> 'type';
        amount := (bet ->> 'amount')::bigint;
        if amount is null or amount < 1 or amount > 100000000 then
            raise exception 'invalid bets';
        end if;
        if kind = 'number' then
            pick := (bet ->> 'n')::int;
            if pick is null or pick < 0 or pick > 36 then
                raise exception 'invalid bets';
            end if;
            if pick = pocket then
                payout := payout + amount * 36;
            end if;
        elsif kind = 'red' or kind = 'black' then
            if kind = color then
                payout := payout + amount * 2;
            end if;
        else
            raise exception 'invalid bets';
        end if;
        stake := stake + amount;
    end loop;

    if stake > public.shop_balance(content, points) then
        raise exception 'not enough points';
    end if;

    -- "Tout sur le rouge / noir / vert": the whole balance (at least 1 000 points) on a single bet that wins
    wallet := public.shop_balance(content, points);
    all_in := jsonb_array_length(bets) = 1 and stake = wallet and stake >= 1000 and payout > 0;
    if all_in and bets -> 0 ->> 'type' = 'red' then
        content := public.ach_grant(content, 'all_rouge');
    elsif all_in and bets -> 0 ->> 'type' = 'black' then
        content := public.ach_grant(content, 'all_noir');
    elsif all_in and bets -> 0 ->> 'type' = 'number' and (bets -> 0 ->> 'n')::int = 0 then
        content := public.ach_grant(content, 'all_vert');
    end if;

    gain := (payout - stake)::int;
    game := coalesce(content -> 'roulette', '{}'::jsonb);
    net := coalesce((game ->> 'net')::int, 0) + gain;
    game := game || jsonb_build_object(
        'net', net,
        'spins', coalesce((game ->> 'spins')::int, 0) + 1,
        'best', greatest(coalesce((game ->> 'best')::int, 0), gain),
        -- for the ranking (jeux/maiasino.sql): points won / lost, spins won / lost, green pockets drawn
        'won', coalesce((game ->> 'won')::int, 0) + greatest(gain, 0),
        'lost', coalesce((game ->> 'lost')::int, 0) + greatest(-gain, 0),
        'wins', coalesce((game ->> 'wins')::int, 0) + case when gain > 0 then 1 else 0 end,
        'losses', coalesce((game ->> 'losses')::int, 0) + case when gain < 0 then 1 else 0 end,
        'greens', coalesce((game ->> 'greens')::int, 0) + case when pocket = 0 then 1 else 0 end);
    content := jsonb_set(content, '{roulette}', game);
    update public.profiles p set data = content where p.id = player;

    return jsonb_build_object(
        'pocket', pocket, 'color', color,
        'stake', stake, 'payout', payout, 'gain', gain,
        'balance', public.shop_balance(content, points),
        'net', net, 'spins', (game ->> 'spins')::int, 'best', (game ->> 'best')::int);
end;
$$;

revoke all on function public.roulette_state() from public, anon;
revoke all on function public.roulette_spin(jsonb) from public, anon;
grant execute on function public.roulette_state() to authenticated;
grant execute on function public.roulette_spin(jsonb) to authenticated;
