-- Ad spots and sponsor colors for house ads (2026-12-16, Duncan: "I want to place ads specifically").
--   * placements: which spots in the app an ad may show in. Empty = every spot.
--       board  = the rotating bar at the top of the leaderboard
--       reel   = the full-screen card after the last free reel in the Vault
--       lesson = the card under a training
--       quiz   = the card under a quiz
--       break  = the full-screen ad break before a Vault day
--       reward = the 15-second ad a rep watches for +1 question or +1 spin
--   * accent: the sponsor's color (#rrggbb); the app tints the ad with it. Empty = SLAB orange.
-- Run after sql/pro-perks-and-ads-migration.sql. Safe to run twice.

BEGIN;

ALTER TABLE public.house_ads ADD COLUMN IF NOT EXISTS placements TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.house_ads ADD COLUMN IF NOT EXISTS accent TEXT;

ALTER TABLE public.house_ads DROP CONSTRAINT IF EXISTS house_ads_placements_check;
ALTER TABLE public.house_ads ADD CONSTRAINT house_ads_placements_check
  CHECK (placements <@ ARRAY['board','reel','lesson','quiz','break','reward']::TEXT[]);
ALTER TABLE public.house_ads DROP CONSTRAINT IF EXISTS house_ads_accent_check;
ALTER TABLE public.house_ads ADD CONSTRAINT house_ads_accent_check
  CHECK (accent IS NULL OR accent ~ '^#[0-9A-Fa-f]{6}$');

COMMIT;
