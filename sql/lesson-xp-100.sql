-- Lesson XP 30 -> 100 for every company (Alston, 2026-12-15).
-- Run once in the Supabase SQL editor. A finished lesson (video plus its quiz, reason 'lesson_complete') now pays
-- 100 XP before streak and power hour multipliers. XP already earned is unchanged; new lessons pay 100.
--
-- grant_xp() has been redefined more than once (xp-engine, lesson-xp-30, then slot-machine-migration added the
-- Slots boost), so this doesn't paste an old copy over the live one. It takes the function as it is in the
-- database right now, swaps only the lesson default (30 -> 100), and puts it back. Owner, SECURITY DEFINER and the
-- EXECUTE grants stay as they are (CREATE OR REPLACE keeps them). It stops without changing anything if the live
-- function doesn't have exactly one 30-XP lesson default.

DO $$
DECLARE
  v_def TEXT;
  v_old CONSTANT TEXT := 'COALESCE((v_xp->>''lesson'')::int, 30)';
  v_new CONSTANT TEXT := 'COALESCE((v_xp->>''lesson'')::int, 100)';
  v_n INT;
BEGIN
  SELECT pg_get_functiondef('grant_xp(text, text, text)'::regprocedure) INTO v_def;
  v_n := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'grant_xp(): expected one 30-XP lesson default, found %. Nothing changed.', v_n;
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$$;

-- Companies that set their own lesson amount get 100 too
UPDATE company_app_config
SET features = jsonb_set(features, '{xp,lesson}', '100'::jsonb)
WHERE features ? 'xp' AND features->'xp' ? 'lesson';

-- Check: default_is_100 true, other_overrides 0
SELECT (SELECT prosrc LIKE '%''lesson'')::int, 100)%' FROM pg_proc WHERE proname = 'grant_xp' LIMIT 1) AS default_is_100,
  (SELECT count(*) FROM company_app_config WHERE features->'xp' ? 'lesson' AND features->'xp'->>'lesson' <> '100') AS other_overrides;

-- End of lesson-xp-100.sql
