-- Maiajack: blackjack against an AI dealer, played with the points (the same balance as the
-- shop and the roulette). Run once in the Supabase SQL Editor, AFTER cards.sql and achievements.sql (ach_grant is used below).
-- It also redefines shop_balance (with the roulette AND the jack terms), so run THIS file, not
-- roulette.sql alone, when both games are installed (roulette.sql has the same function).
-- Kept in profiles.data -> 'jack':
--   net      points won - points lost (can be negative): added to the balance of the shop
--   hands, wins, best (biggest net gain on one hand)
--   losses, won, lost, blackjacks   for the ranking (jeux/maiasino.sql)
--   current  the hand in progress { bet, deck, i (cards dealt), p (player), d (dealer), doubled }
-- The deck stays on the server: the browser only sees its own cards and the first card of the dealer.
-- Rules: one 52-card deck shuffled for each hand, blackjack pays 3 to 2, the dealer stands on 17,
-- double down on the first two cards (one card more, the bet doubled). No split, no insurance.
-- The bet is taken from the balance when the hand is dealt; the payout is given at the end.
-- Cards are numbers 0..51: rank = card % 13 (0 = ace, 1..9 = 2..10, 10..12 = J Q K), suit = card / 13.

create or replace function public.shop_balance(content jsonb, points int) returns int
language sql immutable set search_path = '' as $$
    select points + coalesce((content -> 'kart' ->> 'total')::int, 0)
                  + coalesce((content -> 'squive' ->> 'total')::int, 0) -- points won in Maia-squive
                  + coalesce((content -> 'ach' ->> 'points')::int, 0) -- rewards of the achievements (see achievements.sql)
                  + coalesce((content -> 'roulette' ->> 'net')::int, 0) -- points won (or lost) at Maiaroulette (see jeux/roulette.sql)
                  + coalesce((content -> 'jack' ->> 'net')::int, 0) -- points won (or lost) at Maiajack (see jeux/jack.sql)
                  + coalesce((content -> 'shop' ->> 'earned')::int, 0) -- (sales before they counted in the score)
                  - coalesce((content -> 'shop' ->> 'spent')::int, 0);
$$;

-- Best total of a hand (jsonb array of cards): the aces count 11, then 1 while the hand is over 21
create or replace function public.jack_value(hand jsonb) returns int
language plpgsql immutable set search_path = '' as $$
declare
    total int := 0;
    aces int := 0;
    card int;
    rank int;
begin
    for card in select value::int from jsonb_array_elements_text(hand) loop
        rank := card % 13;
        if rank = 0 then
            aces := aces + 1;
            total := total + 11;
        elsif rank >= 9 then
            total := total + 10;
        else
            total := total + rank + 1;
        end if;
    end loop;
    while total > 21 and aces > 0 loop
        total := total - 10;
        aces := aces - 1;
    end loop;
    return total;
end;
$$;

-- What the player may see: the stats, and the hand in progress (the dealer's hole card hidden)
create or replace function public.jack_view(content jsonb, points int) returns jsonb
language sql immutable set search_path = '' as $$
    select jsonb_build_object(
        'balance', public.shop_balance(content, points),
        'net', coalesce((content -> 'jack' ->> 'net')::int, 0),
        'hands', coalesce((content -> 'jack' ->> 'hands')::int, 0),
        'wins', coalesce((content -> 'jack' ->> 'wins')::int, 0),
        'best', coalesce((content -> 'jack' ->> 'best')::int, 0),
        'current', case when content -> 'jack' -> 'current' is null then null else jsonb_build_object(
            'bet', (content -> 'jack' -> 'current' ->> 'bet')::int,
            'player', content -> 'jack' -> 'current' -> 'p',
            'dealer', jsonb_build_array(content -> 'jack' -> 'current' -> 'd' -> 0),
            'canDouble', jsonb_array_length(content -> 'jack' -> 'current' -> 'p') = 2
                         and not (content -> 'jack' -> 'current' ->> 'doubled')::boolean) end);
$$;

-- Ends the hand: the dealer plays, the payout is given, the hand is cleared. Returns the result.
create or replace function public.jack_finish(content jsonb, points int, player uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    cur jsonb := content -> 'jack' -> 'current';
    game jsonb := content -> 'jack';
    hand_p jsonb := cur -> 'p';
    hand_d jsonb := cur -> 'd';
    bet int := (cur ->> 'bet')::int;
    i int := (cur ->> 'i')::int;
    pv int := public.jack_value(cur -> 'p');
    dv int;
    pbj boolean := jsonb_array_length(cur -> 'p') = 2 and public.jack_value(cur -> 'p') = 21;
    dbj boolean := public.jack_value(cur -> 'd') = 21;
    outcome text;
    payout int := 0;
    gain int;
begin
    if pv <= 21 and not pbj and not dbj then -- the dealer draws up to 17
        while public.jack_value(hand_d) < 17 loop
            hand_d := hand_d || (cur -> 'deck' -> i);
            i := i + 1;
        end loop;
    end if;
    dv := public.jack_value(hand_d);
    if pv > 21 then
        outcome := 'bust';
    elsif pbj and dbj then
        outcome := 'push';
    elsif pbj then
        outcome := 'blackjack';
    elsif dbj then
        outcome := 'lose';
    elsif dv > 21 or pv > dv then
        outcome := 'win';
    elsif pv = dv then
        outcome := 'push';
    else
        outcome := 'lose';
    end if;
    payout := case outcome
        when 'blackjack' then bet + (bet * 3) / 2
        when 'win' then bet * 2
        when 'push' then bet
        else 0 end;
    gain := payout - bet;
    game := (game - 'current') || jsonb_build_object(
        'net', coalesce((game ->> 'net')::int, 0) + payout,
        'hands', coalesce((game ->> 'hands')::int, 0) + 1,
        'wins', coalesce((game ->> 'wins')::int, 0) + case when gain > 0 then 1 else 0 end,
        -- for the ranking (jeux/maiasino.sql)
        'losses', coalesce((game ->> 'losses')::int, 0) + case when gain < 0 then 1 else 0 end,
        'won', coalesce((game ->> 'won')::int, 0) + greatest(gain, 0),
        'lost', coalesce((game ->> 'lost')::int, 0) + greatest(-gain, 0),
        'blackjacks', coalesce((game ->> 'blackjacks')::int, 0) + case when outcome = 'blackjack' then 1 else 0 end,
        'best', greatest(coalesce((game ->> 'best')::int, 0), gain));
    content := jsonb_set(content, '{jack}', game);
    if pv = 21 and outcome in ('win', 'blackjack') then -- the achievement "21": a hand won with 21
        content := public.ach_grant(content, 'vingt_et_un');
    end if;
    update public.profiles p set data = content where p.id = player;
    return public.jack_view(content, points) || jsonb_build_object(
        'result', outcome, 'player', hand_p, 'dealer', hand_d,
        'bet', bet, 'payout', payout, 'gain', gain);
end;
$$;

create or replace function public.jack_state() returns jsonb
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
    return public.jack_view(coalesce(content, '{}'::jsonb), points);
end;
$$;

-- A new hand: the bet is taken, two cards each
create or replace function public.jack_deal(bet bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    player uuid := auth.uid();
    content jsonb;
    points int;
    game jsonb;
    deck int[];
    cur jsonb;
begin
    if player is null then
        raise exception 'sign in first';
    end if;
    if bet is null or bet < 1 or bet > 100000000 then
        raise exception 'invalid bet';
    end if;
    -- the row is locked: two clicks at once cannot deal two hands
    select p.data, p.score into content, points from public.profiles p where p.id = player for update;
    content := coalesce(content, '{}'::jsonb);
    game := coalesce(content -> 'jack', '{}'::jsonb);
    if game -> 'current' is not null then
        raise exception 'hand in progress';
    end if;
    if bet > public.shop_balance(content, points) then
        raise exception 'not enough points';
    end if;
    deck := array(select g from generate_series(0, 51) as g order by random());
    cur := jsonb_build_object(
        'bet', bet, 'deck', to_jsonb(deck), 'i', 4, 'doubled', false,
        'p', jsonb_build_array(deck[1], deck[3]),
        'd', jsonb_build_array(deck[2], deck[4]));
    game := game || jsonb_build_object(
        'net', coalesce((game ->> 'net')::int, 0) - bet, 'current', cur);
    content := jsonb_set(content, '{jack}', game);
    if public.jack_value(cur -> 'p') = 21 or public.jack_value(cur -> 'd') = 21 then
        return public.jack_finish(content, points, player); -- a blackjack: nothing to play
    end if;
    update public.profiles p set data = content where p.id = player;
    return public.jack_view(content, points);
end;
$$;

-- action: 'hit', 'stand' or 'double'
create or replace function public.jack_act(action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    player uuid := auth.uid();
    content jsonb;
    points int;
    game jsonb;
    cur jsonb;
    bet int;
begin
    if player is null then
        raise exception 'sign in first';
    end if;
    if action not in ('hit', 'stand', 'double') then
        raise exception 'invalid action';
    end if;
    select p.data, p.score into content, points from public.profiles p where p.id = player for update;
    content := coalesce(content, '{}'::jsonb);
    game := coalesce(content -> 'jack', '{}'::jsonb);
    cur := game -> 'current';
    if cur is null then
        raise exception 'no hand in progress';
    end if;
    bet := (cur ->> 'bet')::int;

    if action = 'double' then
        if jsonb_array_length(cur -> 'p') <> 2 or (cur ->> 'doubled')::boolean then
            raise exception 'cannot double';
        end if;
        if bet > public.shop_balance(content, points) then
            raise exception 'not enough points';
        end if;
        game := jsonb_set(game, '{net}', to_jsonb(coalesce((game ->> 'net')::int, 0) - bet));
        cur := cur || jsonb_build_object(
            'bet', bet * 2, 'doubled', true,
            'p', (cur -> 'p') || (cur -> 'deck' -> (cur ->> 'i')::int),
            'i', (cur ->> 'i')::int + 1);
    elsif action = 'hit' then
        cur := cur || jsonb_build_object(
            'p', (cur -> 'p') || (cur -> 'deck' -> (cur ->> 'i')::int),
            'i', (cur ->> 'i')::int + 1);
    end if;

    content := jsonb_set(content, '{jack}', jsonb_set(game, '{current}', cur));
    if action <> 'hit' or public.jack_value(cur -> 'p') >= 21 then -- stand, double, bust or 21
        return public.jack_finish(content, points, player);
    end if;
    update public.profiles p set data = content where p.id = player;
    return public.jack_view(content, points);
end;
$$;

revoke all on function public.jack_value(jsonb) from public, anon, authenticated;
revoke all on function public.jack_view(jsonb, int) from public, anon, authenticated;
revoke all on function public.jack_finish(jsonb, int, uuid) from public, anon, authenticated;
revoke all on function public.jack_state() from public, anon;
revoke all on function public.jack_deal(bigint) from public, anon;
revoke all on function public.jack_act(text) from public, anon;
grant execute on function public.jack_state() to authenticated;
grant execute on function public.jack_deal(bigint) to authenticated;
grant execute on function public.jack_act(text) to authenticated;
