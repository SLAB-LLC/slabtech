-- Pro perks and house ads (run after sql/solo-plans-migration.sql and the slot machine migrations)
--
-- Pro perks, handed out when the app opens (pro_perks_claim):
--   * Streak freezes: every Pro rep (company reps included) is topped up to 2 unused streak shields once a
--     calendar month. Shields are the slot machine's (slot_boosts kind 'shield'), so Free reps still only
--     get them by winning one at SLAB Slots.
--   * Daily spin: a rep paying for Pro themselves gets 1 free Slots spin a day. Company reps don't.
--
-- House ads, shown to Free reps only:
--   * house_ads holds SLAB's own ads and sponsor spots. Super admins manage them on the website at /ads.
--   * ad_seen() counts views and taps, so a sponsor can be shown what their spot did.
--   * ad_reward_claim(): a Free rep who sits through an ad earns +1 coach question (up to 3 a day) or
--     +1 Slots spin (up to 2 a day). ad_coach_bonus() tells the coach how many bonus questions today.
-- Days and months are America/Denver, like the coach's daily limit.

BEGIN;

-- ---------------------------------------------------------------------------
-- Pro perks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pro_perk_grants (
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,           -- 'shields'
  period     TEXT NOT NULL,           -- 'YYYY-MM'
  amount     INT  NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, period)
);
ALTER TABLE public.pro_perk_grants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Read own pro perks" ON public.pro_perk_grants;
CREATE POLICY "Read own pro perks" ON public.pro_perk_grants FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.pro_perks_claim()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_company UUID;
  v_today DATE := (now() AT TIME ZONE 'America/Denver')::date;
  v_month TEXT := to_char(now() AT TIME ZONE 'America/Denver', 'YYYY-MM');
  v_have INT;
  v_give INT;
  v_out JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT user_is_pro(v_uid) THEN RETURN v_out; END IF;
  SELECT company_id INTO v_company FROM user_profiles WHERE id = v_uid;

  -- 2 streak freezes a month: top up to 2 unused, once per month
  INSERT INTO pro_perk_grants (user_id, kind, period) VALUES (v_uid, 'shields', v_month) ON CONFLICT DO NOTHING;
  IF FOUND THEN
    SELECT count(*) INTO v_have FROM slot_boosts WHERE user_id = v_uid AND kind = 'shield' AND used_at IS NULL;
    v_give := GREATEST(0, 2 - v_have);
    IF v_give > 0 THEN
      INSERT INTO slot_boosts (user_id, kind) SELECT v_uid, 'shield' FROM generate_series(1, v_give);
      UPDATE pro_perk_grants SET amount = v_give WHERE user_id = v_uid AND kind = 'shields' AND period = v_month;
      v_out := v_out || jsonb_build_object('kind', 'shields', 'amount', v_give,
        'label', CASE WHEN v_give = 1 THEN 'Pro: 1 streak freeze for this month' ELSE 'Pro: 2 streak freezes for this month' END);
    END IF;
  END IF;

  -- 1 free spin a day, for reps who pay for Pro themselves
  IF EXISTS (SELECT 1 FROM user_subscriptions WHERE user_id = v_uid AND status IN ('trialing', 'active', 'past_due')) THEN
    INSERT INTO slot_spin_ledger (user_id, company_id, delta, reason, source_id)
    VALUES (v_uid, v_company, 1, 'pro_daily', v_today::text)
    ON CONFLICT DO NOTHING;
    IF FOUND THEN v_out := v_out || jsonb_build_object('kind', 'spin', 'amount', 1, 'label', 'Pro: your free spin for today'); END IF;
  END IF;

  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.pro_perks_claim() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pro_perks_claim() TO authenticated;

-- ---------------------------------------------------------------------------
-- House ads
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.house_ads (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sponsor    TEXT,                               -- null = SLAB's own ad; otherwise who paid for the spot
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  cta_label  TEXT NOT NULL DEFAULT 'Learn more',
  url        TEXT,                               -- https link; the word 'pro' opens the Go Pro sheet; null = no button
  image_url  TEXT,
  active     BOOLEAN NOT NULL DEFAULT true,
  starts_on  DATE,
  ends_on    DATE,
  weight     INT NOT NULL DEFAULT 1 CHECK (weight BETWEEN 1 AND 10),
  views      BIGINT NOT NULL DEFAULT 0,
  clicks     BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.house_ads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Signed-in reps read running ads" ON public.house_ads;
CREATE POLICY "Signed-in reps read running ads" ON public.house_ads FOR SELECT TO authenticated
USING (
  (active AND (starts_on IS NULL OR starts_on <= (now() AT TIME ZONE 'America/Denver')::date)
          AND (ends_on IS NULL OR ends_on >= (now() AT TIME ZONE 'America/Denver')::date))
  OR EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND role = 'super_admin')
);
DROP POLICY IF EXISTS "Super admins manage ads" ON public.house_ads;
CREATE POLICY "Super admins manage ads" ON public.house_ads FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND role = 'super_admin'))
WITH CHECK (EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND role = 'super_admin'));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.house_ads TO authenticated;

CREATE OR REPLACE FUNCTION public.ad_seen(p_id UUID, p_click BOOLEAN DEFAULT false)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE house_ads
  SET views = views + CASE WHEN COALESCE(p_click, false) THEN 0 ELSE 1 END,
      clicks = clicks + CASE WHEN COALESCE(p_click, false) THEN 1 ELSE 0 END
  WHERE id = p_id AND auth.uid() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.ad_seen(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ad_seen(UUID, BOOLEAN) TO authenticated;

-- ---- rewards for sitting through an ad (Free reps) ----
CREATE TABLE IF NOT EXISTS public.ad_rewards (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('coach', 'spin')),
  local_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ad_rewards_user_day ON public.ad_rewards(user_id, local_date, kind);
ALTER TABLE public.ad_rewards ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Read own ad rewards" ON public.ad_rewards;
CREATE POLICY "Read own ad rewards" ON public.ad_rewards FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.ad_reward_claim(p_kind TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_company UUID;
  v_today DATE := (now() AT TIME ZONE 'America/Denver')::date;
  v_cap INT;
  v_n INT;
  v_last TIMESTAMPTZ;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in again'; END IF;
  IF p_kind NOT IN ('coach', 'spin') THEN RAISE EXCEPTION 'Unknown reward'; END IF;
  -- (SLAB admins are let through so they can test what a Free rep gets)
  IF user_is_pro(v_uid) AND NOT EXISTS (SELECT 1 FROM user_profiles WHERE id = v_uid AND role = 'super_admin') THEN
    RAISE EXCEPTION 'Pro reps don''t need ads';
  END IF;
  v_cap := CASE p_kind WHEN 'coach' THEN 3 ELSE 2 END;
  -- one at a time, so two taps can't both squeeze under the cap
  PERFORM pg_advisory_xact_lock(hashtext('ad_reward:' || v_uid::text));
  SELECT count(*), max(created_at) INTO v_n, v_last FROM ad_rewards WHERE user_id = v_uid AND local_date = v_today AND kind = p_kind;
  IF v_n >= v_cap THEN RAISE EXCEPTION 'That''s every ad bonus for today. Back tomorrow.'; END IF;
  -- an ad runs 15 seconds: a second reward can't arrive sooner than that
  SELECT max(created_at) INTO v_last FROM ad_rewards WHERE user_id = v_uid;
  IF v_last IS NOT NULL AND v_last > now() - INTERVAL '12 seconds' THEN RAISE EXCEPTION 'Watch the whole ad first'; END IF;
  INSERT INTO ad_rewards (user_id, kind, local_date) VALUES (v_uid, p_kind, v_today);
  IF p_kind = 'spin' THEN
    SELECT company_id INTO v_company FROM user_profiles WHERE id = v_uid;
    INSERT INTO slot_spin_ledger (user_id, company_id, delta, reason, source_id)
    VALUES (v_uid, v_company, 1, 'ad', v_today::text || ':' || (v_n + 1));
  END IF;
  RETURN jsonb_build_object('kind', p_kind, 'left', v_cap - v_n - 1);
END;
$$;
REVOKE ALL ON FUNCTION public.ad_reward_claim(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ad_reward_claim(TEXT) TO authenticated;

-- How many bonus coach questions this rep earned from ads today (the coach route adds it to the Free limit)
CREATE OR REPLACE FUNCTION public.ad_coach_bonus(p_user UUID)
RETURNS INT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT count(*)::int FROM ad_rewards
  WHERE user_id = p_user AND kind = 'coach' AND local_date = (now() AT TIME ZONE 'America/Denver')::date
$$;
REVOKE ALL ON FUNCTION public.ad_coach_bonus(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ad_coach_bonus(UUID) TO service_role;

-- ---- SLAB's own starter ads (only when the table is empty) ----
INSERT INTO public.house_ads (sponsor, title, body, cta_label, url, active, weight)
SELECT * FROM (VALUES
  (NULL::text, 'Car Mode', 'Pro keeps the Vault playing when you leave the app. Plug in, drive, and learn on the way to your area.', 'Try Pro free', 'pro', true, 3),
  (NULL, 'The whole Vault', 'You''re hearing the sampler. Pro opens every day from every rep.', 'Try Pro free', 'pro', true, 3),
  (NULL, 'Ask as much as you want', 'Free gets one coach question a day. Pro gets as many as you need, and no ads.', 'Try Pro free', 'pro', true, 2),
  (NULL, 'The Zak Pack is coming', 'Zak Kornfeld''s live sales, his coaching sessions and his own AI coach. Turn this ad on when it is ready.', 'Learn more', NULL, false, 2),
  (NULL, 'Your company here', 'Put your offer in front of door-to-door reps every day. Message SLAB for a sponsor spot.', 'Learn more', NULL, false, 1)
) AS seed
WHERE NOT EXISTS (SELECT 1 FROM public.house_ads);

COMMIT;
