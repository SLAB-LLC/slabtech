-- Solo plans: Free and Pro for reps who use SLAB without a company (2026-12).
--
-- Who is Pro:
--   * every rep on a real company (Pro is what companies pay for) and SLAB super admins
--   * a solo rep (house company 'slab-internal') with a live subscription in user_subscriptions
-- Everyone else is Free.
--
-- user_subscriptions is written only by the server (Stripe webhook, service role).
-- The app reads its own plan with my_plan().

BEGIN;

CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  user_id                UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  plan                   TEXT NOT NULL DEFAULT 'pro' CHECK (plan IN ('pro')),
  status                 TEXT NOT NULL DEFAULT 'incomplete',
  stripe_customer_id     TEXT,
  stripe_subscription_id TEXT UNIQUE,
  trial_end              TIMESTAMPTZ,
  current_period_end     TIMESTAMPTZ,
  cancel_at_period_end   BOOLEAN NOT NULL DEFAULT false,
  trial_used             BOOLEAN NOT NULL DEFAULT false,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_subscriptions_customer_idx ON public.user_subscriptions (stripe_customer_id);

ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_subscriptions read own" ON public.user_subscriptions;
CREATE POLICY "user_subscriptions read own" ON public.user_subscriptions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Sign-up attempts, for rate limits (server only; no policies, so only the service role reads or writes)
CREATE TABLE IF NOT EXISTS public.solo_signup_attempts (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ip         TEXT,
  email      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solo_signup_attempts_ip_idx ON public.solo_signup_attempts (ip, created_at DESC);
CREATE INDEX IF NOT EXISTS solo_signup_attempts_email_idx ON public.solo_signup_attempts (email, created_at DESC);
ALTER TABLE public.solo_signup_attempts ENABLE ROW LEVEL SECURITY;

-- Is this account Pro? Used by server code and by other SECURITY DEFINER functions.
CREATE OR REPLACE FUNCTION public.user_is_pro(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
           SELECT 1
           FROM user_profiles up
           JOIN companies c ON c.id = up.company_id
           WHERE up.id = p_user
             AND up.is_active IS NOT FALSE
             AND (up.role = 'super_admin' OR c.slug <> 'slab-internal')
         )
      OR EXISTS (
           SELECT 1
           FROM user_subscriptions s
           WHERE s.user_id = p_user
             AND s.status IN ('trialing', 'active', 'past_due')
         );
$$;

REVOKE ALL ON FUNCTION public.user_is_pro(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_is_pro(UUID) TO service_role;

-- The signed-in rep's own plan, for the app.
--   plan:   'pro' | 'free'
--   source: 'company' | 'admin' | 'subscription' | 'free'
CREATE OR REPLACE FUNCTION public.my_plan()
RETURNS JSONB
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid  UUID := auth.uid();
  v_role TEXT;
  v_slug TEXT;
  v_sub  user_subscriptions%ROWTYPE;
  v_live BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('plan', 'free', 'source', 'free');
  END IF;

  SELECT up.role, c.slug INTO v_role, v_slug
  FROM user_profiles up
  LEFT JOIN companies c ON c.id = up.company_id
  WHERE up.id = v_uid;

  IF v_role = 'super_admin' THEN
    RETURN jsonb_build_object('plan', 'pro', 'source', 'admin');
  END IF;
  IF v_slug IS NOT NULL AND v_slug <> 'slab-internal' THEN
    RETURN jsonb_build_object('plan', 'pro', 'source', 'company');
  END IF;

  SELECT * INTO v_sub FROM user_subscriptions WHERE user_id = v_uid;
  v_live := FOUND AND v_sub.status IN ('trialing', 'active', 'past_due');

  RETURN jsonb_build_object(
    'plan', CASE WHEN v_live THEN 'pro' ELSE 'free' END,
    'source', CASE WHEN v_live THEN 'subscription' ELSE 'free' END,
    'status', CASE WHEN FOUND THEN v_sub.status END,
    'trial_end', CASE WHEN FOUND THEN v_sub.trial_end END,
    'current_period_end', CASE WHEN FOUND THEN v_sub.current_period_end END,
    'cancel_at_period_end', COALESCE(v_sub.cancel_at_period_end, false),
    'trial_available', NOT COALESCE(v_sub.trial_used, false)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.my_plan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_plan() TO authenticated;

-- ---------------------------------------------------------------------------
-- The PRO chip on the leaderboard: which of these reps pay for Pro themselves.
-- (Company reps are Pro through their company and don't carry the chip.)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pro_reps(p_ids UUID[])
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT s.user_id FROM user_subscriptions s
  WHERE auth.uid() IS NOT NULL
    AND s.user_id = ANY ((COALESCE(p_ids, '{}'::uuid[]))[1:500])
    AND s.status IN ('trialing', 'active', 'past_due')
$$;
REVOKE ALL ON FUNCTION public.pro_reps(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pro_reps(UUID[]) TO authenticated;

-- The global board carries it inside the look, next to the Golden Door count and the company gear.
-- (Same function as live on 2026-12-09, plus the one 'pro' line and its join.)
CREATE OR REPLACE FUNCTION public.global_leaderboard(p_limit integer DEFAULT 50)
RETURNS TABLE(rank bigint, name text, company_name text, total_xp integer, streak integer, look jsonb, is_me boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  WITH totals AS (
    SELECT user_id, COALESCE(SUM(amount), 0)::INT AS total_xp
    FROM xp_events
    GROUP BY user_id
  ),
  ranked AS (
    SELECT
      RANK() OVER (ORDER BY COALESCE(t.total_xp, 0) DESC) AS rank,
      up.id AS user_id,
      CASE
        WHEN COALESCE(NULLIF(trim(up.display_name), ''), '') = '' OR up.display_name LIKE '%@%'
          THEN split_part(COALESCE(up.display_name, up.email, 'Rep'), '@', 1)
        WHEN array_length(np.parts, 1) > 1
          THEN np.parts[1] || ' ' || upper(left(np.parts[array_length(np.parts, 1)], 1)) || '.'
        ELSE trim(up.display_name)
      END AS name,
      CASE WHEN c.slug = 'slab-internal' THEN NULL ELSE c.name END AS company_name,
      COALESCE(t.total_xp, 0) AS total_xp,
      COALESCE(us.current_streak, 0) AS streak,
      COALESCE(ua.look, '{}'::jsonb)
        || CASE WHEN COALESCE(ra.golden_doors, 0) > 0 THEN jsonb_build_object('goldenDoors', ra.golden_doors) ELSE '{}'::jsonb END
        || CASE WHEN sub.user_id IS NOT NULL THEN jsonb_build_object('pro', true) ELSE '{}'::jsonb END
        || jsonb_build_object('gear', gb.gear) AS look
    FROM user_profiles up
    CROSS JOIN LATERAL (SELECT regexp_split_to_array(trim(COALESCE(up.display_name, '')), '\s+') AS parts) np
    LEFT JOIN totals t ON t.user_id = up.id
    LEFT JOIN companies c ON c.id = up.company_id
    LEFT JOIN user_streaks us ON us.user_id = up.id
    LEFT JOIN user_avatars ua ON ua.user_id = up.id
    LEFT JOIN rep_awards ra ON ra.user_id = up.id
    LEFT JOIN user_subscriptions sub ON sub.user_id = up.id AND sub.status IN ('trialing', 'active', 'past_due')
    LEFT JOIN company_app_config cac ON cac.company_id = c.id
    CROSS JOIN LATERAL (
      SELECT CASE WHEN c.id IS NULL OR c.slug = 'slab-internal'
        THEN jsonb_build_object('name', 'SLAB', 'letters', 'SLAB', 'primary', '#F4711E', 'dark', '#1b1b20')
        ELSE jsonb_build_object(
          'name', COALESCE(cac.theme->'gear'->>'name', c.name),
          'letters', upper(left(regexp_replace(COALESCE(cac.theme->'gear'->>'letters', cac.theme->'gear'->>'name', c.name), '[^A-Za-z0-9]', '', 'g'), 4)),
          'primary', COALESCE(cac.theme->'gear'->>'primary', cac.theme->'colors'->>'accent', c.primary_color, '#F4711E'),
          'dark', COALESCE(cac.theme->'gear'->>'dark', '#1b1b20'))
        END AS gear
    ) gb
    WHERE up.is_active = true
      AND (COALESCE(t.total_xp, 0) > 0 OR up.id = auth.uid())
  )
  SELECT rank, name, company_name, total_xp, streak, look, user_id = auth.uid() AS is_me
  FROM ranked
  WHERE auth.uid() IS NOT NULL
    AND (rank <= LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200) OR user_id = auth.uid())
  ORDER BY rank, name;
$function$;

COMMIT;
