-- ============================================================================
-- Coach lessons: the coach learns the company's Lab course and cites it (Alston, 2026-12-15)
-- ============================================================================
-- Each Lab lesson video ("Module N", training_videos) is transcribed and cut into ~300-word passages
-- (slab-pipeline coach/lessons.py). The coach searches them with search_lessons
-- (src/app/api/app/coach/route.ts) and the app shows which lesson, and where in it, an answer came from.
--
-- coach_lesson_passages   one row per passage: its lesson video, the lesson's title, and where it starts and
--                         ends in the video (seconds)
-- coach_lesson_search()   a company's passages best matching a question
--
-- Run once in the Supabase SQL editor; safe to run again. Then: uv run coach/lessons.py publish
-- ============================================================================

CREATE TABLE IF NOT EXISTS coach_lesson_passages (
  id BIGSERIAL PRIMARY KEY,
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  video_id UUID NOT NULL REFERENCES training_videos(id) ON DELETE CASCADE,
  lesson_title TEXT NOT NULL,
  seq INT NOT NULL,
  text TEXT NOT NULL,
  st NUMERIC NOT NULL DEFAULT 0,
  en NUMERIC NOT NULL DEFAULT 0,
  search TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', lesson_title || ' ' || text)) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_coach_lesson_passages_company ON coach_lesson_passages(company_id, video_id, seq);
CREATE INDEX IF NOT EXISTS idx_coach_lesson_passages_search ON coach_lesson_passages USING GIN (search);

ALTER TABLE coach_lesson_passages ENABLE ROW LEVEL SECURITY;

-- Reps read their own company's lessons; SLAB admins read every company's (they can try any coach).
-- Written only by the pipeline with the service role.
DROP POLICY IF EXISTS "Members read own company lesson passages" ON coach_lesson_passages;
CREATE POLICY "Members read own company lesson passages"
ON coach_lesson_passages FOR SELECT
TO authenticated
USING (
  company_id = (SELECT up.company_id FROM public.user_profiles up WHERE up.id = auth.uid())
  OR EXISTS (SELECT 1 FROM public.user_profiles up WHERE up.id = auth.uid() AND up.role = 'super_admin')
);

-- A company's lesson passages best matching a question (any of the words), as the caller so the policy applies
CREATE OR REPLACE FUNCTION coach_lesson_search(p_company UUID, p_query TEXT, p_limit INT DEFAULT 4)
RETURNS SETOF coach_lesson_passages
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public
AS $$
  SELECT p.* FROM coach_lesson_passages p
  WHERE p.company_id = p_company
  ORDER BY
    ts_rank(p.search, to_tsquery('english', coalesce(nullif(
      array_to_string(array(SELECT quote_literal(w) FROM regexp_split_to_table(lower(p_query), '[^a-z0-9]+') w
                            WHERE length(w) > 2), ' | '), ''), 'xyzzy'))) DESC,
    p.id
  LIMIT least(p_limit, 8);
$$;

REVOKE ALL ON FUNCTION coach_lesson_search(UUID, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION coach_lesson_search(UUID, TEXT, INT) TO authenticated;

-- coach_messages: which lessons an answer cited (passage ids), next to clip_ids
ALTER TABLE coach_messages ADD COLUMN IF NOT EXISTS lesson_passage_ids BIGINT[] NOT NULL DEFAULT '{}';

-- Check: the table and function exist
SELECT to_regclass('coach_lesson_passages') IS NOT NULL AS table_ok,
  (SELECT count(*) FROM pg_proc WHERE proname = 'coach_lesson_search') = 1 AS search_ok;

-- End of coach-lessons-migration.sql
