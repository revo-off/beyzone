-- "Raid du mois": a boss each month, fought with the cards of the players.
-- Run it once in the Supabase SQL Editor, AFTER cards.sql (it can be run again), and BEFORE achievements.sql
-- (the achievements "Boss Slayer", "Lasthit" and "MVP" read its tables).
--
-- The rules:
--   * a raid per month ("YYYY-MM"). Days 1 to 5: preparation (each player picks up to 4 cards); from day 6 to the day before the last of
--     the month: the fight (the last day is the day of transition: the raid is closed, a boss still standing is a defeat). The boss has 20 M to 50 M hit points (20 M to 35 M in February), hits for 7 500 to 22 000 (drawn when it appears), and may be
--     weak (x1.5) against one type of attack (magic or physical) and resist (x0.5) the other one. Each day of the fight it
--     summons 2 minions (20 000 hit points, 5 000 damage a day) that must die before the boss can be hurt. After the 5 days of
--     preparation, nobody can change his cards or join the raid any more.
--   * two bosses, drawn at random with the raid: "maiaclown" (2 minions a day) and "maiaxolotl" (Maiaxolotl le Gourmand: no minions,
--     but at the end of each day of the fight it eats a candy that gives it, for the next day, one of: a heal of 15 % of the damage
--     it took the day before, +10 % of resistance (cumulative, 50 % at most) against magic or physical, damage x1.5, one more attack, or a
--     sleeping card (one random card of each player cannot attack).
--   * each card of a player attacks once a day (the damage of the card, x1.5 on the weakness, x2 on a critical hit:
--     the chance depends on the rarity, config "rarities" > "crit"). The team can only be chosen during the days of preparation.
--   * the boss hits 3 times a day, at random, the cards of all the teams (a card with no hit points left is dead until the
--     end of the raid, and rests during the next raid). It is worked out when somebody opens the Raid (not before: nothing moves
--     when nobody looks, the days missed are played in a row).
--   * boss beaten: every player gets 100 000 points and 10 packs. Every card dead, or the month over: lost, nothing happens.
--
-- Settings (table raid_config, change them with a simple update at the bottom of this file):
--   always       true: a raid exists every month, even before start_date (the test period). false: no raid before start_date.
--   start_date   first day of the raids (2027-01-01).
--   force_phase  null (the calendar rules), 'prep' or 'fight': forces the phase of the day (to test).

create table if not exists public.raid_config (
    id boolean primary key default true check (id),
    always boolean not null default false,
    start_date date not null default '2027-01-01',
    force_phase text check (force_phase in ('prep', 'fight'))
);
insert into public.raid_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.raids (
    id text primary key,                 -- the month, "2027-01"
    boss text not null default 'maiaclown',
    max_hp int not null,
    hp int not null,
    boss_damage int not null,            -- the damage of each hit of the boss
    weakness text check (weakness in ('m', 'p')),         -- null: no weakness
    resistance text check (resistance in ('m', 'p')),     -- null: no resistance (the damage are halved)
    status text not null default 'active' check (status in ('active', 'won', 'lost')),
    last_hit uuid,                       -- the player who gave the last blow
    last_hit_name text,
    ticked date,                         -- the last day the boss has attacked
    rewarded boolean not null default false,
    created_at timestamptz not null default now()
);
-- (a raid made before the resistances and the null weakness)
alter table public.raids add column if not exists resistance text check (resistance in ('m', 'p'));
alter table public.raids alter column weakness drop not null;
-- (the candies of Maiaxolotl: the effect of the day, and the resistances won, cumulative: 0.1 = 10 % less damage)
alter table public.raids add column if not exists candy jsonb;
alter table public.raids add column if not exists resist_m numeric not null default 0;
alter table public.raids add column if not exists resist_p numeric not null default 0;

-- The minions of the boss: 2 new ones each day of the fight, 20 000 hit points, one attack of 5 000 a day each.
-- The boss cannot be hurt while one of them is alive.
create table if not exists public.raid_minions (
    id bigserial primary key,
    raid text not null,
    day date not null,
    max_hp int not null default 20000,
    hp int not null default 20000,
    damage int not null default 5000,
    dead boolean not null default false
);
alter table public.raid_minions enable row level security;
revoke all on public.raid_minions from anon, authenticated;
grant select on public.raid_minions to anon, authenticated;
drop policy if exists minions_read on public.raid_minions;
create policy minions_read on public.raid_minions for select to anon, authenticated using (true);
do $$
begin
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'raid_minions') then
        alter publication supabase_realtime add table public.raid_minions;
    end if;
end;
$$;

create table if not exists public.raid_teams (
    raid text not null,
    player uuid not null,
    locked boolean not null default false,   -- true from the first attack
    primary key (raid, player)
);
create table if not exists public.raid_cards (
    raid text not null,
    player uuid not null,
    card text not null,
    pos smallint not null,
    kind text not null,                  -- 'm' or 'p'
    atk int not null,
    max_hp int not null,
    hp int not null,
    dead boolean not null default false,
    attacked_on date,                    -- the last day this card has attacked (one attack per card and per day)
    primary key (raid, player, card)
);
alter table public.raid_cards add column if not exists attacked_on date;
alter table public.raid_cards add column if not exists asleep_on date;   -- the day this card sleeps (a candy): it cannot attack
create table if not exists public.raid_damage (
    raid text not null,
    player uuid not null,
    magic bigint not null default 0,
    physical bigint not null default 0,
    hits int not null default 0,
    attacked_on date,
    primary key (raid, player)
);
create table if not exists public.raid_log (
    id bigserial primary key,
    raid text not null,
    at timestamptz not null default now(),
    kind text not null,                  -- 'boss' or 'player'
    info jsonb not null
);

alter table public.raid_config enable row level security;
alter table public.raid_teams enable row level security;
alter table public.raid_cards enable row level security;
alter table public.raid_damage enable row level security;
alter table public.raid_log enable row level security;
alter table public.raids enable row level security;
revoke all on public.raid_config, public.raid_teams, public.raid_cards, public.raid_damage, public.raid_log from anon, authenticated;
-- the boss is public: the players see its hit points change at once (Realtime)
revoke all on public.raids from anon, authenticated;
grant select on public.raids to anon, authenticated;
drop policy if exists raids_read on public.raids;
create policy raids_read on public.raids for select to anon, authenticated using (true);
do $$
begin
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'raids') then
        alter publication supabase_realtime add table public.raids;
    end if;
end;
$$;

-- ---------- Helpers ----------
create or replace function public.raid_today() returns date
language sql stable set search_path = '' as $$
    select (now() at time zone 'Europe/Paris')::date;
$$;

create or replace function public.raid_phase_of(day date, forced text) returns text
language sql immutable set search_path = '' as $$
    -- the last day of the month is the day of transition ('end'): the fight is closed the day before, that day tells the result
    select coalesce(forced, case when extract(day from day + 1) = 1 then 'end'
                                 when extract(day from day) <= 5 then 'prep' else 'fight' end);
$$;

-- The day of the next raid: the start date while it is not reached, then the 1st of the next month
create or replace function public.raid_next_date() returns date
language sql stable security definer set search_path = '' as $$
    select case when public.raid_today() < c.start_date then c.start_date
                else (date_trunc('month', public.raid_today()) + interval '1 month')::date end
    from public.raid_config c;
$$;
revoke all on function public.raid_next_date() from public, anon, authenticated;

-- The raid of the month (created when the first player asks for it); the ones of the past months are over
create or replace function public.raid_current() returns public.raids
language plpgsql volatile security definer set search_path = '' as $$
declare
    conf public.raid_config;
    today date := public.raid_today();
    month text := to_char(public.raid_today(), 'YYYY-MM');
    r public.raids;
    life int;
    weak text;
    resist text;
    roll double precision := random();
    boss_id text := case when random() < 0.5 then 'maiaclown' else 'maiaxolotl' end;
begin
    select * into conf from public.raid_config;
    update public.raids set status = 'lost' where status = 'active' and id < month;
    select * into r from public.raids where id = month;
    -- the last day of the month decides: a boss still standing is a defeat
    if r.status = 'active' and conf.force_phase is null and public.raid_phase_of(today, null) = 'end' then
        update public.raids set status = 'lost' where id = month returning * into r;
    end if;
    if r.id is null and (conf.always or today >= conf.start_date) then
        -- 20 M to 50 M; February is shorter: 20 M to 35 M
        life := 20000000 + floor(random() * (case when extract(month from today) = 2 then 15000001 else 30000001 end))::int;
        -- the weakness: magic, physical or none; the resistance: the opposite of the weakness, or none
        weak := case when roll < 1.0 / 3 then 'm' when roll < 2.0 / 3 then 'p' end;
        resist := case when weak is not null and random() < 0.5 then (case when weak = 'm' then 'p' else 'm' end) end;
        insert into public.raids (id, boss, max_hp, hp, boss_damage, weakness, resistance, ticked)
        values (month, boss_id, life, life, 7500 + floor(random() * 14501)::int, weak, resist,
                greatest((date_trunc('month', today) + interval '4 days')::date, today - 1))
        on conflict (id) do nothing;
        select * into r from public.raids where id = month;
    end if;
    return r;
end;
$$;

-- The cards that died in the previous raid rest during this one
create or replace function public.raid_resting(who uuid, rid text) returns text[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(c.card), '{}'::text[])
    from public.raid_cards c
    where c.player = who and c.dead and c.raid = (select max(r.id) from public.raids r where r.id < rid);
$$;

-- A hit of the boss or of a minion on a random card still alive
create or replace function public.raid_hit(rid text, dmg int, source text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
    victim public.raid_cards;
    after int;
begin
    select * into victim from public.raid_cards c where c.raid = rid and not c.dead order by random() limit 1;
    if victim.card is null then
        return;
    end if;
    after := victim.hp - dmg;
    update public.raid_cards c set hp = greatest(after, 0), dead = after <= 0
    where c.raid = rid and c.player = victim.player and c.card = victim.card;
    insert into public.raid_log (raid, kind, info) values (rid, 'boss', jsonb_build_object(
        'player', (select p.username from public.profiles p where p.id = victim.player),
        'card', victim.card, 'damage', dmg, 'dead', after <= 0, 'source', source));
end;
$$;

-- Maiaxolotl eats a candy at the end of the day before `day`: its effect is for `day`
create or replace function public.raid_eat(rid text, day date) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
    r public.raids;
    effect text := (array['heal', 'resist', 'rage', 'extra', 'sleep'])[1 + floor(random() * 5)::int];
    info jsonb;
    taken bigint;
    heal bigint;
    kind text;
    victims jsonb;
begin
    select * into r from public.raids where id = rid for update;
    if r.id is null or r.status <> 'active' then
        return;
    end if;
    if effect = 'heal' then
        select coalesce(sum((l.info ->> 'damage')::bigint), 0) into taken
        from public.raid_log l
        where l.raid = rid and l.kind = 'player' and l.info ->> 'target' = 'boss'
          and (l.at at time zone 'Europe/Paris')::date = day - 1;
        heal := least(round(taken * 0.15), r.max_hp - r.hp);
        update public.raids set hp = hp + heal where id = rid;
        info := jsonb_build_object('taken', taken, 'amount', heal);
    elsif effect = 'resist' then
        kind := case when random() < 0.5 then 'm' else 'p' end;
        update public.raids
        set resist_m = least(0.5, resist_m + case when kind = 'm' then 0.1 else 0 end),
            resist_p = least(0.5, resist_p + case when kind = 'p' then 0.1 else 0 end)
        where id = rid returning * into r;
        info := jsonb_build_object('kind', kind, 'total', case when kind = 'm' then r.resist_m else r.resist_p end);
    elsif effect = 'rage' then
        info := jsonb_build_object('multiplier', 1.5);
    elsif effect = 'extra' then
        info := jsonb_build_object('attacks', 1);
    else
        with picked as (
            select distinct on (c.player) c.player, c.card from public.raid_cards c
            where c.raid = rid and not c.dead order by c.player, random()),
        done as (
            update public.raid_cards c set asleep_on = day from picked pk
            where c.raid = rid and c.player = pk.player and c.card = pk.card returning c.player, c.card)
        select coalesce(jsonb_agg(jsonb_build_object('player', (select p.username from public.profiles p where p.id = d.player), 'card', d.card)), '[]'::jsonb)
        into victims from done d;
        info := jsonb_build_object('victims', victims);
    end if;
    info := jsonb_build_object('event', 'candy', 'effect', effect) || info;
    update public.raids set candy = info || jsonb_build_object('for', day) where id = rid;
    insert into public.raid_log (raid, kind, info) values (rid, 'boss', info);
end;
$$;

-- The boss attacks: 3 times a day (the days not played yet are played now), on random cards still alive
create or replace function public.raid_tick(rid text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
    r public.raids;
    conf public.raid_config;
    today date := public.raid_today();
    day date;
    mini record;
    k int;
    today_candy text;
begin
    select * into r from public.raids where id = rid for update;
    if r.id is null or r.status <> 'active' then
        return;
    end if;
    select * into conf from public.raid_config;
    day := coalesce(r.ticked, today - 1) + 1;
    while day <= today loop
        if public.raid_phase_of(day, case when day = today then conf.force_phase end) = 'fight' then
            -- Maiaxolotl: the candy eaten at the end of the day before
            if r.boss = 'maiaxolotl' and public.raid_phase_of(day - 1, null) = 'fight' then
                perform public.raid_eat(rid, day);
                select * into r from public.raids where id = rid;
            end if;
            today_candy := case when (r.candy ->> 'for')::date = day then r.candy ->> 'effect' end;
            -- Maiaclown: 2 new minions each day
            if r.boss = 'maiaclown' then
                insert into public.raid_minions (raid, day) select rid, day from generate_series(1, 2);
                insert into public.raid_log (raid, kind, info) values (rid, 'boss', jsonb_build_object('event', 'summon', 'count', 2));
            end if;
            -- the boss attacks 3 times (4 with the candy "extra", its damage x1.5 with the candy "rage"), then every minion alive once
            for k in 1 .. (case when today_candy = 'extra' then 4 else 3 end) loop
                perform public.raid_hit(rid, (case when today_candy = 'rage' then round(r.boss_damage * 1.5) else r.boss_damage end)::int, 'boss');
            end loop;
            for mini in select m.damage from public.raid_minions m where m.raid = rid and not m.dead order by m.id loop
                perform public.raid_hit(rid, mini.damage, 'minion');
            end loop;
        end if;
        day := day + 1;
    end loop;
    update public.raids set ticked = today where id = rid;
    -- every card is dead (and there were some): lost
    if exists (select 1 from public.raid_cards c where c.raid = rid)
       and not exists (select 1 from public.raid_cards c where c.raid = rid and not c.dead) then
        update public.raids set status = 'lost' where id = rid;
    end if;
end;
$$;

-- The boss is beaten: 100 000 points and 10 packs for every player (once)
create or replace function public.raid_reward(rid text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
    r public.raids;
    cfg jsonb;
begin
    select * into r from public.raids where id = rid for update;
    if r.id is null or r.rewarded then
        return;
    end if;
    select c.config into cfg from public.card_config c;
    update public.profiles p
    set data = jsonb_set(
        jsonb_set(coalesce(p.data, '{}'::jsonb), '{raid}',
            coalesce(p.data -> 'raid', '{}'::jsonb)
            || jsonb_build_object('points', coalesce((p.data -> 'raid' ->> 'points')::int, 0) + 100000)),
        '{starter}',
        coalesce(p.data -> 'starter', '{}'::jsonb)
            || jsonb_build_object('left', public.starter_left(cfg, coalesce(p.data, '{}'::jsonb)) + 10));
    update public.raids set rewarded = true where id = rid;
end;
$$;

-- ---------- What the player sees ----------
create or replace function public.raid_state() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
    r public.raids;
    conf public.raid_config;
    today date := public.raid_today();
    phase text;
begin
    if me is null then
        raise exception 'sign in first';
    end if;
    r := public.raid_current();
    select * into conf from public.raid_config;
    if r.id is null then
        return jsonb_build_object('raid', null, 'phase', 'none', 'prepDays', 5,
            'nextDate', public.raid_next_date(), 'nextIn', public.raid_next_date() - today);
    end if;
    perform public.raid_tick(r.id);
    select * into r from public.raids where id = r.id;
    phase := case when r.status = 'won' then 'won' when r.status = 'lost' then 'lost'
                  else public.raid_phase_of(today, conf.force_phase) end;
    return jsonb_build_object(
        'raid', jsonb_build_object('id', r.id, 'boss', r.boss, 'maxHp', r.max_hp, 'hp', r.hp, 'bossDamage', r.boss_damage,
                                   'weakness', r.weakness, 'resistance', r.resistance, 'status', r.status, 'lastHit', r.last_hit_name,
                                   'resistM', r.resist_m, 'resistP', r.resist_p,
                                   'candy', case when (r.candy ->> 'for')::date = today then r.candy end),
        'minions', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'hp', m.hp, 'maxHp', m.max_hp, 'damage', m.damage) order by m.id)
                             from public.raid_minions m where m.raid = r.id and not m.dead), '[]'::jsonb),
        'phase', phase,
        'closing', public.raid_phase_of(today, null) = 'end', -- the day of transition (the last of the month): the result is shown
        'nextDate', public.raid_next_date(), 'nextIn', public.raid_next_date() - today,
        -- (a forced phase shows its first day: 1 for the preparation, at least 6 for the fight)
        'day', case when conf.force_phase = 'prep' then 1
                    when conf.force_phase = 'fight' then greatest(extract(day from today)::int, 6)
                    else extract(day from today)::int end,
        'days', extract(day from (date_trunc('month', today) + interval '1 month' - interval '1 day'))::int,
        'prepDays', 5,
        'team', coalesce((
            select jsonb_agg(jsonb_build_object('card', t.card, 'kind', t.kind, 'atk', t.atk, 'maxHp', t.max_hp, 'hp', t.hp, 'dead', t.dead, 'attacked', t.attacked_on = today, 'asleep', t.asleep_on = today) order by t.pos)
            from public.raid_cards t where t.raid = r.id and t.player = me), '[]'::jsonb),
        'locked', coalesce((select tm.locked from public.raid_teams tm where tm.raid = r.id and tm.player = me), false),
        -- nothing left to attack with today: every card alive has attacked
        'attackedToday', exists (select 1 from public.raid_cards t where t.raid = r.id and t.player = me)
                         and not exists (select 1 from public.raid_cards t where t.raid = r.id and t.player = me and not t.dead and t.asleep_on is distinct from today and t.attacked_on is distinct from today),
        'rest', to_jsonb(public.raid_resting(me, r.id)),
        'me', coalesce((select jsonb_build_object('magic', d.magic, 'physical', d.physical) from public.raid_damage d where d.raid = r.id and d.player = me),
                       jsonb_build_object('magic', 0, 'physical', 0)),
        'log', coalesce((
            select jsonb_agg(l.info || jsonb_build_object('id', l.id, 'kind', l.kind, 'at', l.at) order by l.id desc)
            from (select * from public.raid_log g where g.raid = r.id order by g.id desc limit 60) l), '[]'::jsonb),
        'reward', jsonb_build_object('points', 100000, 'packs', 10));
end;
$$;

-- The team (up to 4 different cards, in order). Possible during the days of preparation only.
create or replace function public.raid_set_team(picks text[]) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    conf public.raid_config;
    me uuid := auth.uid();
    r public.raids;
    content jsonb;
    cfg jsonb;
    resting text[];
    pick text;
    stat jsonb;
    slot int := 0;
begin
    if me is null then
        raise exception 'sign in first';
    end if;
    r := public.raid_current();
    if r.id is null then
        raise exception 'no raid at the moment';
    end if;
    perform public.raid_tick(r.id);
    select * into r from public.raids where id = r.id;
    if r.status <> 'active' then
        raise exception 'the raid is over';
    end if;
    if coalesce((select tm.locked from public.raid_teams tm where tm.raid = r.id and tm.player = me), false) then
        raise exception 'the team is locked: you have attacked';
    end if;
    -- after the days of preparation, nobody can change his cards any more (and nobody can join)
    select * into conf from public.raid_config;
    if public.raid_phase_of(public.raid_today(), conf.force_phase) <> 'prep' then
        raise exception 'too late: the preparation is over';
    end if;
    select p.data into content from public.profiles p where p.id = me for update;
    select c.config into cfg from public.card_config c;
    content := public.ensure_stats(coalesce(content, '{}'::jsonb), cfg);
    update public.profiles p set data = content where p.id = me;
    resting := public.raid_resting(me, r.id);
    delete from public.raid_cards c where c.raid = r.id and c.player = me;
    foreach pick in array coalesce(picks, '{}'::text[]) loop
        continue when pick is null;
        continue when exists (select 1 from public.raid_cards c where c.raid = r.id and c.player = me and c.card = pick);
        if slot >= 4 then
            raise exception 'four cards at most';
        end if;
        if coalesce((public.cards_net(content) ->> pick)::int, 0) <= 0 then
            raise exception 'card not owned: %', pick;
        end if;
        if pick = any (resting) then
            raise exception 'this card is resting: %', pick;
        end if;
        stat := content -> 'stats' -> pick;
        insert into public.raid_cards (raid, player, card, pos, kind, atk, max_hp, hp)
        values (r.id, me, pick, slot, coalesce(stat ->> 'kind', 'p'), coalesce((stat ->> 'atk')::int, 0),
                greatest(coalesce((stat ->> 'hp')::int, 1), 1), greatest(coalesce((stat ->> 'hp')::int, 1), 1));
        slot := slot + 1;
    end loop;
    insert into public.raid_teams (raid, player) values (r.id, me) on conflict (raid, player) do nothing;
    return public.raid_state();
end;
$$;

-- An attack: one card, once a day each, during the fight. target: null = the boss (only when no minion is alive), or the id of a minion
drop function if exists public.raid_attack(text);
create or replace function public.raid_attack(pick text, target bigint default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
    r public.raids;
    conf public.raid_config;
    today date := public.raid_today();
    mine public.raid_cards;
    minion public.raid_minions;
    cfg jsonb;
    rarity jsonb;
    uname text;
    crit boolean;
    weak boolean := false;
    resist boolean := false;
    dmg bigint;
    dealt bigint;
    cut numeric := 0;
begin
    if me is null then
        raise exception 'sign in first';
    end if;
    r := public.raid_current();
    if r.id is null then
        raise exception 'no raid at the moment';
    end if;
    perform public.raid_tick(r.id);
    select * into r from public.raids where id = r.id for update;
    if r.status <> 'active' then
        raise exception 'the raid is over';
    end if;
    select * into conf from public.raid_config;
    if public.raid_phase_of(today, conf.force_phase) <> 'fight' then
        raise exception 'the fight has not started';
    end if;
    select * into mine from public.raid_cards c where c.raid = r.id and c.player = me and c.card = pick;
    if mine.card is null then
        raise exception 'this card is not in your team';
    end if;
    if mine.dead then
        raise exception 'this card is dead';
    end if;
    if mine.attacked_on = today then
        raise exception 'this card has already attacked today';
    end if;
    if mine.asleep_on = today then
        raise exception 'this card is asleep';
    end if;
    if target is null then
        if exists (select 1 from public.raid_minions m where m.raid = r.id and not m.dead) then
            raise exception 'kill the minions first';
        end if;
    else
        select * into minion from public.raid_minions m where m.id = target and m.raid = r.id and not m.dead for update;
        if minion.id is null then
            raise exception 'no such minion';
        end if;
    end if;
    select c.config into cfg from public.card_config c;
    rarity := public.card_rarity(cfg, pick);
    crit := random() < coalesce((rarity ->> 'crit')::numeric, 0.05);
    select p.username into uname from public.profiles p where p.id = me;

    if target is null then
        weak := mine.kind = r.weakness;
        resist := mine.kind = r.resistance;
        cut := case when mine.kind = 'm' then r.resist_m else r.resist_p end; -- the resistance won with the candies
        dmg := round(mine.atk * (case when weak then 1.5 when resist then 0.5 else 1 end) * (case when crit then 2 else 1 end) * (1 - cut));
        update public.raids set hp = greatest(hp - dmg, 0) where id = r.id returning * into r;
        insert into public.raid_damage (raid, player, magic, physical, hits, attacked_on)
        values (r.id, me, case when mine.kind = 'm' then dmg else 0 end, case when mine.kind = 'p' then dmg else 0 end, 1, today)
        on conflict (raid, player) do update
        set magic = public.raid_damage.magic + excluded.magic, physical = public.raid_damage.physical + excluded.physical,
            hits = public.raid_damage.hits + 1, attacked_on = today;
    else
        dmg := round(mine.atk * (case when crit then 2 else 1 end));
        dealt := least(dmg, minion.hp);
        update public.raid_minions m set hp = m.hp - dealt, dead = m.hp - dealt <= 0 where m.id = minion.id returning * into minion;
    end if;
    update public.raid_cards c set attacked_on = today where c.raid = r.id and c.player = me and c.card = pick;
    update public.raid_teams tm set locked = true where tm.raid = r.id and tm.player = me;
    insert into public.raid_log (raid, kind, info) values (r.id, 'player', jsonb_build_object(
        'player', uname, 'card', pick, 'damage', dmg, 'crit', crit, 'weak', weak, 'resist', resist, 'cut', cut, 'type', mine.kind,
        'target', case when target is null then 'boss' else 'minion' end,
        'killed', target is not null and minion.dead));
    if target is null and r.hp <= 0 then
        update public.raids set status = 'won', last_hit = me, last_hit_name = uname where id = r.id returning * into r;
        perform public.raid_reward(r.id);
    end if;
    return jsonb_build_object('damage', dmg, 'base', mine.atk, 'crit', crit, 'weak', weak, 'resist', resist, 'cut', cut, 'kind', mine.kind,
                              'target', case when target is null then 'boss' else 'minion' end,
                              'minion', case when target is null then null else jsonb_build_object('id', minion.id, 'hp', minion.hp, 'dead', minion.dead) end,
                              'hp', r.hp, 'maxHp', r.max_hp, 'status', r.status);
end;
$$;

-- ---------- Rankings (open to everyone) ----------
-- The boss of the month, or the last one: the damage of each player
create or replace function public.raid_ranking() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
    -- the new boss of the month is made first (when it is due): the ranking starts again from zero with it
    perform public.raid_current();
    return (
    with r as (select * from public.raids order by id desc limit 1)
    select jsonb_build_object(
        'raid', (select jsonb_build_object('id', r.id, 'maxHp', r.max_hp, 'hp', r.hp, 'status', r.status, 'weakness', r.weakness, 'resistance', r.resistance,
                                           'bossDamage', r.boss_damage, 'lastHit', r.last_hit_name) from r),
        'rows', coalesce((
            select jsonb_agg(jsonb_build_object(
                'username', p.username, 'icon', p.data -> 'shop' ->> 'icon', 'banner', p.data -> 'shop' ->> 'banner',
                'magic', d.magic, 'physical', d.physical, 'total', d.magic + d.physical, 'hits', d.hits,
                'lastHit', (select x.last_hit = d.player from r x))
                order by d.magic + d.physical desc, p.username)
            from r join public.raid_damage d on d.raid = r.id join public.profiles p on p.id = d.player), '[]'::jsonb)));
end;
$$;

-- All the raids: total damage, MVPs (the most damage of a raid that is over) and last hits
create or replace function public.raid_ranking_global() returns jsonb
language sql stable security definer set search_path = '' as $$
    with totals as (
        select d.player, sum(d.magic) as magic, sum(d.physical) as physical, count(*) as raids,
               count(*) filter (where r.status = 'won') as wins, count(*) filter (where r.status = 'lost') as losses
        from public.raid_damage d join public.raids r on r.id = d.raid group by d.player),
    tops as (
        select distinct on (d.raid) d.raid, d.player
        from public.raid_damage d join public.raids r on r.id = d.raid
        where r.status in ('won', 'lost')
        order by d.raid, d.magic + d.physical desc, d.player),
    mvps as (select t.player, count(*) as n from tops t group by t.player),
    lasts as (select r.last_hit as player, count(*) as n from public.raids r where r.status = 'won' and r.last_hit is not null group by r.last_hit)
    select coalesce(jsonb_agg(jsonb_build_object(
        'username', p.username, 'icon', p.data -> 'shop' ->> 'icon', 'banner', p.data -> 'shop' ->> 'banner',
        'magic', t.magic, 'physical', t.physical, 'total', t.magic + t.physical, 'raids', t.raids, 'wins', t.wins, 'losses', t.losses,
        'mvps', coalesce(m.n, 0), 'lasthits', coalesce(l.n, 0))
        order by t.magic + t.physical desc, p.username), '[]'::jsonb)
    from totals t
    join public.profiles p on p.id = t.player
    left join mvps m on m.player = t.player
    left join lasts l on l.player = t.player;
$$;

revoke all on function public.raid_today() from public, anon, authenticated;
revoke all on function public.raid_phase_of(date, text) from public, anon, authenticated;
revoke all on function public.raid_current() from public, anon, authenticated;
revoke all on function public.raid_resting(uuid, text) from public, anon, authenticated;
revoke all on function public.raid_hit(text, int, text) from public, anon, authenticated;
revoke all on function public.raid_eat(text, date) from public, anon, authenticated;
revoke all on function public.raid_tick(text) from public, anon, authenticated;
revoke all on function public.raid_reward(text) from public, anon, authenticated;
revoke all on function public.raid_state() from public, anon;
revoke all on function public.raid_set_team(text[]) from public, anon;
revoke all on function public.raid_attack(text, bigint) from public, anon;
revoke all on function public.raid_ranking() from public;
revoke all on function public.raid_ranking_global() from public;
grant execute on function public.raid_state() to authenticated;
grant execute on function public.raid_set_team(text[]) to authenticated;
grant execute on function public.raid_attack(text, bigint) to authenticated;
grant execute on function public.raid_ranking() to anon, authenticated;
grant execute on function public.raid_ranking_global() to anon, authenticated;

-- To change the settings, run one of these lines (alone):
--   update public.raid_config set always = true;                 -- a raid every month at once, even before the start date (test)
--   update public.raid_config set force_phase = 'fight';         -- to test the fight whatever the day (null: the calendar)

-- The rule is on: no raid before the 1st January 2027, then one raid a month (the table kept an older value)
update public.raid_config set always = false;
