-- Google Drive training videos (2026-12-14, Ace first): a company can add a training video as a Google Drive
-- share link instead of a YouTube link or an uploaded file. The link is kept in training_videos.youtube_url
-- (the video's link column); the file must be shared as "Anyone with the link" for reps to play it.
-- Website: src/utils/driveVideo.ts and the Training > Manage page. App: slab-mobile src/game/boot.ts.
-- Safe to run more than once.

-- drop the old youtube/upload check, whatever it was named
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'training_videos'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%video_type%'
  LOOP
    EXECUTE format('ALTER TABLE training_videos DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE training_videos ADD CONSTRAINT training_videos_video_type_check
  CHECK (video_type IN ('youtube', 'upload', 'drive'));
