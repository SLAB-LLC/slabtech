-- Zak Kornfeld: a new company of his own in the app, set up like Cade's (2026-12-08)
-- Run once in the Supabase SQL editor. Re-running is safe: it refreshes the branding and the coach's pitches,
-- and never touches a playbook the team has filled in on the website.
--
-- Zak sells on his own (no company behind him), so his app starts empty on purpose:
--   * no lessons, no Vault days and no Library files of his own yet. features.placeholders fills each page with
--     "coming soon" stand-ins (numbered Lab houses, Zak's own Vault card and reels, Library rows) so the layout shows,
--     slab-mobile tools/game/zak.js
--   * the skin 'zak': warm blacks, greys and cream with an orange accent, and his ZAK KORNFELD neon sign
--     flickering in the top bar (public/brands/zak/logo.png, served by this site)
--   * his wardrobe free in the locker: tee over hoodie, sand tee, sky knit polo, paisley shirt, dark green
--     backwards cap, purple head scarf, charcoal pants, pearl necklace, wraparound shades, a lit cigar
--   * a green street sign at the top of the Lab: Kornfeld St crossing Slab Ave
--   * the coach is Zak: his hand-drawn portrait (curly hair, navy hood, white hoodie) as an 8-frame talking sheet,
--     public/brands/zak/coach-sheet.png and coach.png. His Vault card shows the same portrait, tagged "2x Golden Door Winner". Until his own pitches are tagged he answers from
--     Marshall's material, like Cade's app.
--
-- Afterwards: move Zak's SLAB login (and anyone else's) into this company on the website.

-- ============================================================================
-- 1. The company
-- ============================================================================
INSERT INTO companies (name, slug, logo_url, primary_color, secondary_color, is_active)
VALUES ('Zak Kornfeld', 'zak', 'https://www.slabtraining.com/brands/zak/logo.png', '#FF7A1A', '#120F0C', true)
ON CONFLICT (slug) DO UPDATE
SET name = EXCLUDED.name,
    logo_url = EXCLUDED.logo_url,
    primary_color = EXCLUDED.primary_color,
    secondary_color = EXCLUDED.secondary_color;

-- ============================================================================
-- 2. App config
-- ============================================================================
INSERT INTO company_app_config (company_id, theme, features, labels)
SELECT c.id,
  '{
    "cobrand": "SLAB x ZAK",
    "logoUrl": "https://www.slabtraining.com/brands/zak/logo.png",
    "wordmarkUrl": "https://www.slabtraining.com/brands/zak/logo.png",
    "skin": "zak",
    "statusBar": "light",
    "appStyle": "game",
    "colors": {
      "background": "#120F0C",
      "backgroundGradient": ["#16120F", "#120F0C", "#0D0B09"],
      "surface": "rgba(255,240,220,0.06)",
      "surfaceRaised": "rgba(255,240,220,0.11)",
      "accent": "#FF7A1A",
      "accentSoft": "rgba(255,122,26,0.15)",
      "accentLine": "rgba(255,122,26,0.35)",
      "onAccent": "#120F0C",
      "text": "#F4E9D4",
      "textMuted": "rgba(244,233,212,0.58)",
      "header": "#120F0C",
      "tabBar": "#120F0C"
    },
    "gear": { "name": "Zak", "letters": "ZK", "primary": "#FF7A1A", "dark": "#1B1713" },
    "coach": {
      "name": "Zak",
      "fullName": "Zak Kornfeld",
      "avatarUrl": "https://www.slabtraining.com/brands/zak/coach.png",
      "spriteUrl": "https://www.slabtraining.com/brands/zak/coach-sheet.png"
    },
    "streetSign": { "street": "Kornfeld St", "cross": "Slab Ave" }
  }'::jsonb,
  '{
    "companyLessons": true,
    "vaultUnlockXp": 0,
    "chatUnlockXp": 0,
    "library": true,
    "aceLibrary": false,
    "placeholders": true,
    "monthlyPrize": false,
    "extraGear": ["zklayer", "zksand", "zkpolo", "zkpaisley", "zkcap", "zkscarf", "zkgrey", "zkpearls", "zkjackets", "zkcigar"]
  }'::jsonb,
  '{}'::jsonb
FROM companies c
WHERE c.slug = 'zak'
ON CONFLICT (company_id) DO UPDATE
SET theme = EXCLUDED.theme,
    features = EXCLUDED.features,
    labels = EXCLUDED.labels;

-- ============================================================================
-- 3. The coach: Zak, answering from Marshall's material for now (his style notes and tagged pitch moments,
--    copied from Ace's Marshall, like Cade's own app). Each run refreshes the copy.
-- ============================================================================
INSERT INTO coach_personas (company_id, name, style)
SELECT c.id, 'Zak', m.style
FROM companies c
CROSS JOIN LATERAL (
  SELECT p.style FROM coach_personas p JOIN companies a ON a.id = p.company_id
  WHERE p.name = 'Marshall' AND (a.slug ILIKE 'ace%' OR a.name ILIKE 'ace%')
  ORDER BY p.updated_at DESC LIMIT 1
) m
WHERE c.slug = 'zak'
ON CONFLICT (company_id, name) DO UPDATE SET style = EXCLUDED.style, updated_at = now();

DELETE FROM coach_moments
WHERE persona_id IN (
  SELECT p.id FROM coach_personas p JOIN companies c ON c.id = p.company_id
  WHERE c.slug = 'zak' AND p.name = 'Zak'
);

INSERT INTO coach_moments (persona_id, tag, outcome, title, recording_date, text, customer_line, st, en, audio_path)
SELECT coach.id, m.tag, m.outcome, m.title, m.recording_date, m.text, m.customer_line, m.st, m.en, m.audio_path
FROM coach_moments m
JOIN coach_personas marshall ON marshall.id = m.persona_id
JOIN companies a ON a.id = marshall.company_id
CROSS JOIN (
  SELECT p.id FROM coach_personas p JOIN companies c ON c.id = p.company_id
  WHERE c.slug = 'zak' AND p.name = 'Zak'
) coach
WHERE marshall.name = 'Marshall' AND (a.slug ILIKE 'ace%' OR a.name ILIKE 'ace%');

-- Business facts: Marshall's playbook, copied only while Zak's is empty so website edits are never
-- overwritten. (These are Ace's answers: put in Zak's own prices and policies on the playbook page.)
INSERT INTO coach_playbook (company_id, topic, question, answer, sort)
SELECT c.id, pb.topic, pb.question, pb.answer, pb.sort
FROM companies c
CROSS JOIN coach_playbook pb
JOIN companies a ON a.id = pb.company_id
WHERE c.slug = 'zak'
  AND (a.slug ILIKE 'ace%' OR a.name ILIKE 'ace%')
  AND NOT EXISTS (SELECT 1 FROM coach_playbook x WHERE x.company_id = c.id);

-- Check: one row, the coach has moments, and the Lab is empty (placeholders show instead)
SELECT c.name, c.slug, a.theme->>'cobrand' AS cobrand, a.theme->>'skin' AS skin, a.theme->'coach'->>'name' AS coach,
  a.features->'placeholders' AS placeholders, a.features->'extraGear' AS gear,
  (SELECT count(*) FROM coach_moments m JOIN coach_personas p ON p.id = m.persona_id WHERE p.company_id = c.id) AS coach_moments,
  (SELECT count(*) FROM coach_playbook pb WHERE pb.company_id = c.id) AS playbook_rows,
  (SELECT count(*) FROM training_videos v WHERE v.company_id = c.id) AS lessons
FROM companies c JOIN company_app_config a ON a.company_id = c.id
WHERE c.slug = 'zak';

-- End of zak-app-config.sql
