-- ============================================================================
-- Video reels: Marshall's filmed clips play in the Vault's Reels feed (Alston, 2026-12-15)
-- ============================================================================
-- Most reels are cuts from a door's audio, with captions and gameplay behind them. These are real videos
-- with their own picture, sound and burned-in captions, so the app plays them as they are.
--
-- training_videos.in_reels   true puts the video in the Reels feed too (it stays on Marshall's Vault page)
-- marshall_reel_videos()     Marshall's reel videos for any signed-in rep, matched to Ace the same way as
--                            marshall_videos() (sql/solo-mode-migration.sql)
--
-- Run once in the Supabase SQL editor; safe to run again.
-- ============================================================================

ALTER TABLE training_videos ADD COLUMN IF NOT EXISTS in_reels BOOLEAN NOT NULL DEFAULT false;

-- Marshall Clip 1-4 (uploaded 2026-12-15)
UPDATE training_videos SET in_reels = true
WHERE id IN ('b993093c-4fe2-48e9-a344-b2d54976405b', '0cfc12c2-7637-4880-b5b8-8be8dfc2b64f',
             '384301c3-a703-45ce-afe1-ed81e349680c', '5b4ecd57-cf5c-4396-8b66-33195052c6d6');

CREATE OR REPLACE FUNCTION marshall_reel_videos()
RETURNS TABLE (
  id UUID,
  title TEXT,
  duration INT,
  video_type TEXT,
  youtube_url TEXT,
  storage_path TEXT,
  thumbnail_url TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ace AS (
    SELECT id FROM companies
    WHERE slug ILIKE 'ace%' OR name ILIKE 'ace%'
    ORDER BY created_at
    LIMIT 1
  )
  SELECT v.id, v.title, v.duration::INT, v.video_type, v.youtube_url, v.storage_path, v.thumbnail_url
  FROM training_videos v
  WHERE v.company_id = (SELECT id FROM ace)
    AND v.in_reels
    AND auth.uid() IS NOT NULL
  ORDER BY v.created_at;
$$;

REVOKE ALL ON FUNCTION marshall_reel_videos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION marshall_reel_videos() TO authenticated;

-- Check: reel_videos = 4
SELECT count(*) AS reel_videos FROM training_videos WHERE in_reels;

-- End of reel-videos-migration.sql
