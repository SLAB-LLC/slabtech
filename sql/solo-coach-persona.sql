-- Gives solo reps (the SLAB Internal house company) Ask Marshall.
--
-- The coach only answers when the rep's company has a coach_personas row. This copies Ace's Marshall
-- (his style guide and his recorded moments) to SLAB Internal, the same way Militia got theirs.
-- Ace's own playbook answers are NOT copied: those are Ace's.
-- Safe to run twice: it refreshes the style and only adds moments that aren't there yet.
-- Marshall's OK for the free plan was by email on 2026-12-08 (tentative); remove with:
--   DELETE FROM coach_personas WHERE company_id = (SELECT id FROM companies WHERE slug = 'slab-internal');

BEGIN;

INSERT INTO coach_personas (company_id, name, style)
SELECT solo.id, p.name, p.style
FROM coach_personas p
JOIN companies ace ON ace.id = p.company_id AND ace.slug = 'ace'
CROSS JOIN (SELECT id FROM companies WHERE slug = 'slab-internal') solo
WHERE p.name = 'Marshall'
ON CONFLICT (company_id, name) DO UPDATE SET style = EXCLUDED.style, updated_at = now();

INSERT INTO coach_moments (persona_id, tag, outcome, title, recording_date, text, customer_line, st, en, audio_path)
SELECT mine.id, m.tag, m.outcome, m.title, m.recording_date, m.text, m.customer_line, m.st, m.en, m.audio_path
FROM coach_moments m
JOIN coach_personas p ON p.id = m.persona_id AND p.name = 'Marshall'
JOIN companies ace ON ace.id = p.company_id AND ace.slug = 'ace'
JOIN coach_personas mine ON mine.name = 'Marshall' AND mine.company_id = (SELECT id FROM companies WHERE slug = 'slab-internal')
WHERE NOT EXISTS (
  SELECT 1 FROM coach_moments x
  WHERE x.persona_id = mine.id AND x.title = m.title AND x.st = m.st AND x.en = m.en AND x.audio_path IS NOT DISTINCT FROM m.audio_path
);

COMMIT;
