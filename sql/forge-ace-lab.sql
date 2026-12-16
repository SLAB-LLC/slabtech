-- Forge Enterprises is an extension of Ace (Alston, 2026-12-16): the same Lab as Ace without its first lesson, and
-- the Vault and Library the same as Ace's.
--
--   * The Lab: Ace's numbered course ("Module N" videos, their quizzes and their units) copied into Forge, leaving out
--     Module 1, and renumbered: Ace's Module 2 is Forge's Module 1, and so on. 19 houses (Ace plans 20), the ones
--     not filmed yet standing as "Coming soon" houses, like Ace's.
--   * The Vault: Marshall and Rylan, the same as every company outside Ace, with Marshall's own videos on his page
--     (features.marshallVideos). The "coming soon" placeholders come off (they would show Forge's own card instead).
--   * The Library: Ace's resources and book list in Forge's colors (features.aceLibrary), like Cade's.
--
-- Run in the Supabase SQL editor, after forge-app-config.sql. Re-run it whenever Ace's course changes: it brings
-- Forge's copy up to date in place (same lessons, so reps keep their progress), adds lessons Ace has added, and
-- never touches anything else in Forge's Lab. Ace's other videos (Marshall's pitch clips) are not copied.

-- ============================================================================
-- 1. The switches
-- ============================================================================
UPDATE company_app_config a
SET features = a.features || '{
    "companyLessons": true,
    "plannedLessons": 19,
    "placeholders": false,
    "library": true,
    "aceLibrary": true,
    "marshallVideos": true
  }'::jsonb
FROM companies c
WHERE c.id = a.company_id AND c.slug = 'forge';

-- ============================================================================
-- 2. The Lab: Ace's Module 2.. as Forge's Module 1..
-- ============================================================================
DO $$
DECLARE
  src uuid;
  dst uuid;
  v record;
  pl record;
  num int;
  new_title text;
  fv uuid;
  fpl uuid;
  added int := 0;
  updated int := 0;
BEGIN
  IF (SELECT count(*) FROM companies WHERE slug ILIKE 'ace%' OR name ILIKE 'ace%') <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one Ace company (slug or name starting with "ace")';
  END IF;
  SELECT id INTO src FROM companies WHERE slug ILIKE 'ace%' OR name ILIKE 'ace%';
  SELECT id INTO dst FROM companies WHERE slug = 'forge';
  IF dst IS NULL THEN RAISE EXCEPTION 'No company with slug forge: run forge-app-config.sql first'; END IF;

  CREATE TEMP TABLE forge_video_map (old_id uuid PRIMARY KEY, new_id uuid) ON COMMIT DROP;

  -- the videos, by module number (the app reads the number the same way: "Module 8 · ...")
  FOR v IN
    SELECT tv.*, substring(tv.title FROM '(?i)\mmodule\s*(\d+)')::int AS n
    FROM training_videos tv
    WHERE tv.company_id = src AND tv.title ~* '\mmodule\s*\d+'
    ORDER BY tv.created_at, tv.id
  LOOP
    IF v.n < 2 THEN CONTINUE; END IF;                       -- Ace's first lesson stays Ace's
    num := v.n - 1;
    new_title := regexp_replace(v.title, '\m[Mm][Oo][Dd][Uu][Ll][Ee]\s*\d+', 'Module ' || num);
    SELECT id INTO fv FROM training_videos
      WHERE company_id = dst AND substring(title FROM '(?i)\mmodule\s*(\d+)')::int = num
      ORDER BY created_at LIMIT 1;
    IF fv IS NULL THEN
      INSERT INTO training_videos (company_id, title, description, video_type, youtube_url, storage_path, thumbnail_url, duration, created_at)
      VALUES (dst, new_title, v.description, v.video_type, v.youtube_url, v.storage_path, v.thumbnail_url, v.duration, v.created_at)
      RETURNING id INTO fv;
      added := added + 1;
    ELSE
      UPDATE training_videos
      SET title = new_title, description = v.description, video_type = v.video_type, youtube_url = v.youtube_url,
          storage_path = v.storage_path, thumbnail_url = v.thumbnail_url, duration = v.duration, created_at = v.created_at
      WHERE id = fv;
      updated := updated + 1;
    END IF;
    INSERT INTO forge_video_map VALUES (v.id, fv);
  END LOOP;

  -- the quizzes, refreshed from Ace's
  DELETE FROM video_quiz_questions WHERE video_id IN (SELECT new_id FROM forge_video_map);
  DELETE FROM video_quiz_settings WHERE video_id IN (SELECT new_id FROM forge_video_map);
  INSERT INTO video_quiz_settings (video_id, quiz_required, blocks_next_videos, blocks_transcripts, blocks_training_playlists, passing_score)
  SELECT m.new_id, s.quiz_required, s.blocks_next_videos, s.blocks_transcripts, s.blocks_training_playlists, s.passing_score
  FROM video_quiz_settings s JOIN forge_video_map m ON m.old_id = s.video_id;
  INSERT INTO video_quiz_questions (video_id, question_text, option_a, option_b, option_c, option_d, correct_answer, position)
  SELECT m.new_id, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d, q.correct_answer, q.position
  FROM video_quiz_questions q JOIN forge_video_map m ON m.old_id = q.video_id;

  -- the units: each of Ace's units that holds any of these lessons, in Ace's order, under the same name (a "Module N"
  -- in the name renumbered too), holding the same lessons in the same places
  FOR pl IN
    SELECT p.* FROM training_playlists p
    WHERE p.company_id = src AND EXISTS (SELECT 1 FROM playlist_videos pv JOIN forge_video_map m ON m.old_id = pv.video_id WHERE pv.playlist_id = p.id)
    ORDER BY p.created_at, p.id
  LOOP
    num := substring(pl.name FROM '(?i)\mmodule\s*(\d+)')::int;
    new_title := CASE WHEN num IS NULL THEN pl.name ELSE regexp_replace(pl.name, '\m[Mm][Oo][Dd][Uu][Ll][Ee]\s*\d+', 'Module ' || (num - 1)) END;
    SELECT id INTO fpl FROM training_playlists WHERE company_id = dst AND name = new_title ORDER BY created_at LIMIT 1;
    IF fpl IS NULL THEN
      INSERT INTO training_playlists (company_id, name, description, created_at)
      VALUES (dst, new_title, pl.description, pl.created_at)
      RETURNING id INTO fpl;
    ELSE
      UPDATE training_playlists SET description = pl.description, created_at = pl.created_at WHERE id = fpl;
    END IF;
    DELETE FROM playlist_videos WHERE playlist_id = fpl AND video_id IN (SELECT new_id FROM forge_video_map);
    INSERT INTO playlist_videos (playlist_id, video_id, position)
    SELECT fpl, m.new_id, pv.position
    FROM playlist_videos pv JOIN forge_video_map m ON m.old_id = pv.video_id
    WHERE pv.playlist_id = pl.id;
  END LOOP;

  RAISE NOTICE 'Forge Lab from Ace: % lessons added, % brought up to date', added, updated;
END $$;

-- ============================================================================
-- Check: Forge's switches, then its Lab in order (Module 1 should be Ace's Module 2)
-- ============================================================================
SELECT c.name, a.features->>'plannedLessons' AS planned, a.features->>'placeholders' AS placeholders,
  a.features->>'aceLibrary' AS ace_library, a.features->>'marshallVideos' AS marshall_videos
FROM companies c JOIN company_app_config a ON a.company_id = c.id
WHERE c.slug = 'forge';

SELECT p.name AS unit, v.title AS lesson, v.video_type,
  (SELECT count(*) FROM video_quiz_questions q WHERE q.video_id = v.id) AS quiz_questions
FROM training_videos v
JOIN companies c ON c.id = v.company_id AND c.slug = 'forge'
LEFT JOIN playlist_videos pv ON pv.video_id = v.id
LEFT JOIN training_playlists p ON p.id = pv.playlist_id
ORDER BY v.created_at;

-- End of forge-ace-lab.sql
