-- TEST: the raid starts at the first day of the 5 days of preparation (before the 1st January 2027 too).
-- Run it alone; then run raid-reset.sql if a boss already exists (to get a new one).
update public.raid_config set always = true, force_phase = 'prep';

-- To test the fight afterwards:   update public.raid_config set force_phase = 'fight';
-- To go back to the real rules:   update public.raid_config set always = false, force_phase = null;
