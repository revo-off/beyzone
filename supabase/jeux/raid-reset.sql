-- Resets the Raid: the boss, its minions, the teams, the cards used, the damage, the attacks and the journal
-- all go back to zero. The next player who opens the Raid gets a new boss (new hit points, damage, weakness
-- and resistance). The settings (raid_config) are kept.
-- Run it alone in the Supabase SQL Editor. It is final.
-- (The points and packs already paid for a boss beaten are not taken back, nor the achievements won.)
truncate table
    public.raid_log,
    public.raid_minions,
    public.raid_cards,
    public.raid_teams,
    public.raid_damage,
    public.raids
restart identity;
