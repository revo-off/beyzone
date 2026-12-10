    -- DEV ONLY: lets the player "revo" open as many packs as wanted, to test.
    -- Run after cards.sql. The real functions (open_pack, claim_pack…) are untouched.
    -- Checked by the database: any other player gets an error.
    --
    -- BEFORE GOING TO PRODUCTION, run the last line of this file (drop function)
    -- and delete the blocks marked "DEV ONLY" in src/js/cards/pack.js.

    create or replace function public.dev_open_pack() returns jsonb
    language plpgsql security definer set search_path = '' as $$
    declare
        player uuid := auth.uid();
        cfg jsonb;
        content jsonb;
        drawn jsonb;
    begin
        if player is null or not exists (
            select 1 from public.profiles p where p.id = player and p.username = 'revo'
        ) then
            raise exception 'not allowed';
        end if;
        -- the pack in progress is granted, then a new one is drawn for today
        perform public.credit_pack(player);
        select p.data into content from public.profiles p where p.id = player for update;
        select c.config into cfg from public.card_config c;
        select jsonb_agg(public.draw_card(cfg)) into drawn
        from generate_series(1, (cfg ->> 'cardsPerPack')::int);
        update public.profiles
        set data = jsonb_set(
            jsonb_set(content, '{pack}', jsonb_build_object(
                'day', public.card_day(), 'cards', drawn, 'claimed', false)),
            '{packs}', to_jsonb(public.packs_opened(content) + 1))
        where id = player;
        return public.pack_status();
    end;
    $$;

    revoke all on function public.dev_open_pack() from public, anon;
    grant execute on function public.dev_open_pack() to authenticated;

    -- To remove (production):
    -- drop function public.dev_open_pack();
