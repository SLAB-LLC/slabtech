-- Forge Enterprises: Alston's own company, based in Tucson, Arizona. A new company in the app, set up like Zak's (2026-12-15)
-- Run once in the Supabase SQL editor. Re-running is safe: it refreshes the branding and the coach's pitches,
-- and never touches a playbook the team has filled in on the website.
--
-- Since 2026-12-16 Forge is an extension of Ace: forge-ace-lab.sql copies Ace's course into its Lab (without Module 1),
-- the Vault is Marshall and Rylan, the Library is Ace's, and the placeholders are off. What follows was the first setup:
-- The app starts empty on purpose:
--   * no lessons, no Vault days and no Library files of its own yet. features.placeholders fills each page with
--     "coming soon" stand-ins (numbered Lab houses, a Forge Enterprises Vault card and reels, Library rows),
--     slab-mobile tools/game/zak.js
--   * the skin 'forge' (slab-mobile tools/game/forge.js): near-black desert night with the Forge orange, the logo
--     glowing in the top bar (public/brands/forge/logo.png, served by this site), and the Lab is Tucson at night in
--     the monsoon: stars and the Milky Way over the Santa Catalinas, green Sonoran desert with a neon saguaro sign,
--     and a high-end foothills neighborhood (pueblo revival, desert modern, Spanish colonial) with luminarias
--   * a green street sign at the top of the Lab: Forge Rd crossing Slab Ave
--   * the coach is Marshall for now (no coach of Forge's own yet), answering from his own material
--
-- Afterwards: move your SLAB login (and your reps') into this company on the website.

-- ============================================================================
-- 1. The company
-- ============================================================================
INSERT INTO companies (name, slug, logo_url, primary_color, secondary_color, is_active)
VALUES ('Forge Enterprises', 'forge', 'https://www.slabtraining.com/brands/forge/logo.png', '#FF5C10', '#0E0C12', true)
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
    "cobrand": "SLAB x FORGE",
    "logoUrl": "https://www.slabtraining.com/brands/forge/logo.png",
    "wordmarkUrl": "https://www.slabtraining.com/brands/forge/logo.png",
    "skin": "forge",
    "statusBar": "light",
    "appStyle": "game",
    "colors": {
      "background": "#0E0C12",
      "backgroundGradient": ["#12101A", "#0E0C12", "#0A090D"],
      "surface": "rgba(244,238,230,0.06)",
      "surfaceRaised": "rgba(244,238,230,0.11)",
      "accent": "#FF5C10",
      "accentSoft": "rgba(255,92,16,0.15)",
      "accentLine": "rgba(255,92,16,0.35)",
      "onAccent": "#0E0C12",
      "text": "#F4EEE6",
      "textMuted": "rgba(244,238,230,0.58)",
      "header": "#0E0C12",
      "tabBar": "#0E0C12"
    },
    "gear": { "name": "Forge", "letters": "FG", "primary": "#FF5C10", "dark": "#18151C" },
    "coach": { "name": "Marshall", "fullName": "Marshall" },
    "streetSign": { "street": "Forge Rd", "cross": "Slab Ave" }
  }'::jsonb,
  '{
    "companyLessons": true,
    "vaultUnlockXp": 0,
    "chatUnlockXp": 0,
    "library": true,
    "aceLibrary": true,
    "placeholders": false,
    "plannedLessons": 19,
    "marshallVideos": true,
    "monthlyPrize": false
  }'::jsonb,
  '{}'::jsonb
FROM companies c
WHERE c.slug = 'forge'
ON CONFLICT (company_id) DO UPDATE
SET theme = EXCLUDED.theme,
    features = EXCLUDED.features,
    labels = EXCLUDED.labels;

-- ============================================================================
-- 3. The coach: Marshall, with his style notes and tagged pitch moments copied from Ace's Marshall (like Zak's and
--    Cade's apps). Each run refreshes the copy.
-- ============================================================================
INSERT INTO coach_personas (company_id, name, style)
SELECT c.id, 'Marshall', m.style
FROM companies c
CROSS JOIN LATERAL (
  SELECT p.style FROM coach_personas p JOIN companies a ON a.id = p.company_id
  WHERE p.name = 'Marshall' AND (a.slug ILIKE 'ace%' OR a.name ILIKE 'ace%')
  ORDER BY p.updated_at DESC LIMIT 1
) m
WHERE c.slug = 'forge'
ON CONFLICT (company_id, name) DO UPDATE SET style = EXCLUDED.style, updated_at = now();

DELETE FROM coach_moments
WHERE persona_id IN (
  SELECT p.id FROM coach_personas p JOIN companies c ON c.id = p.company_id
  WHERE c.slug = 'forge' AND p.name = 'Marshall'
);

INSERT INTO coach_moments (persona_id, tag, outcome, title, recording_date, text, customer_line, st, en, audio_path)
SELECT coach.id, m.tag, m.outcome, m.title, m.recording_date, m.text, m.customer_line, m.st, m.en, m.audio_path
FROM coach_moments m
JOIN coach_personas marshall ON marshall.id = m.persona_id
JOIN companies a ON a.id = marshall.company_id
CROSS JOIN (
  SELECT p.id FROM coach_personas p JOIN companies c ON c.id = p.company_id
  WHERE c.slug = 'forge' AND p.name = 'Marshall'
) coach
WHERE marshall.name = 'Marshall' AND (a.slug ILIKE 'ace%' OR a.name ILIKE 'ace%');

-- Business facts: Marshall's playbook, copied only while Forge's is empty so website edits are never
-- overwritten. (These are Ace's answers: put in Forge's own prices and policies on the playbook page.)
INSERT INTO coach_playbook (company_id, topic, question, answer, sort)
SELECT c.id, pb.topic, pb.question, pb.answer, pb.sort
FROM companies c
CROSS JOIN coach_playbook pb
JOIN companies a ON a.id = pb.company_id
WHERE c.slug = 'forge'
  AND (a.slug ILIKE 'ace%' OR a.name ILIKE 'ace%')
  AND NOT EXISTS (SELECT 1 FROM coach_playbook x WHERE x.company_id = c.id);

-- Check: one row, the coach has moments, and the Lab is empty (placeholders show instead)
SELECT c.name, c.slug, a.theme->>'cobrand' AS cobrand, a.theme->>'skin' AS skin, a.theme->'coach'->>'name' AS coach,
  a.features->'placeholders' AS placeholders,
  (SELECT count(*) FROM coach_moments m JOIN coach_personas p ON p.id = m.persona_id WHERE p.company_id = c.id) AS coach_moments,
  (SELECT count(*) FROM coach_playbook pb WHERE pb.company_id = c.id) AS playbook_rows,
  (SELECT count(*) FROM training_videos v WHERE v.company_id = c.id) AS lessons
FROM companies c JOIN company_app_config a ON a.company_id = c.id
WHERE c.slug = 'forge';

-- End of forge-app-config.sql
