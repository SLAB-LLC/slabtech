-- ============================================================================
-- Leaderboard props (2026-12-07)
-- ============================================================================
-- In the app, tapping a teammate on the leaderboard opens their flex card with
-- a "Give props" button. Until now it only bumped a number on the giver's own
-- screen: nothing was saved and the other rep never knew. This saves props and
-- lets the website push the rep who got them.
--
-- Rules
--   * One prop per giver -> rep per calendar month (UTC). Tapping again takes
--     it back. Counts reset each month ("props from other reps this month").
--   * Only to an active rep in your own company, never to yourself.
--   * The rep gets one push per giver per month, however often the giver
--     toggles, and none if notification_preferences.props_alerts is off.
--
-- How it works
--   * give_props(p_to, p_on) saves or takes back a prop (the app calls it).
--   * company_props() gives this month's counts for the caller's company,
--     and which reps the caller already propped (the app loads it on open).
--   * The app pings slabtech POST /api/app/props right after a prop; that
--     claims pending pushes (claim_props_pushes) and sends them through Expo.
--     Pushes not sent within 30 minutes expire.
--
-- Safe to run more than once.
-- ============================================================================

ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS props_alerts BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS rep_props (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  giver_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  month DATE NOT NULL DEFAULT date_trunc('month', now() AT TIME ZONE 'UTC')::date,
  -- false: the giver took it back (the row stays so re-giving doesn't push again)
  active BOOLEAN NOT NULL DEFAULT true,
  -- pending: waiting for the push; sent; muted: the rep turned props alerts
  -- off; expired: never claimed, or taken back before it went out
  push_state TEXT NOT NULL DEFAULT 'pending' CHECK (push_state IN ('pending', 'sent', 'muted', 'expired')),
  pushed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (giver_id, receiver_id, month),
  CHECK (giver_id <> receiver_id)
);
CREATE INDEX IF NOT EXISTS idx_rep_props_company_month ON rep_props(company_id, month) WHERE active;
CREATE INDEX IF NOT EXISTS idx_rep_props_pending ON rep_props(created_at) WHERE push_state = 'pending';

ALTER TABLE rep_props ENABLE ROW LEVEL SECURITY;
-- No policies: only the functions below read or write it

-- ---- give or take back a prop ----
CREATE OR REPLACE FUNCTION give_props(p_to UUID, p_on BOOLEAN DEFAULT true)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me UUID := auth.uid();
  v_company UUID;
  v_month DATE := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
  v_count INT;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Sign in again to give props'; END IF;
  IF p_to IS NULL OR p_to = v_me THEN RAISE EXCEPTION 'You can''t give yourself props'; END IF;

  SELECT company_id INTO v_company FROM user_profiles WHERE id = v_me;
  IF v_company IS NULL THEN RAISE EXCEPTION 'Props go to reps on your team'; END IF;
  IF NOT EXISTS (SELECT 1 FROM user_profiles WHERE id = p_to AND company_id = v_company AND is_active = true) THEN
    RAISE EXCEPTION 'Props go to reps on your team';
  END IF;

  IF p_on THEN
    INSERT INTO rep_props (giver_id, receiver_id, company_id, month)
    VALUES (v_me, p_to, v_company, v_month)
    ON CONFLICT (giver_id, receiver_id, month)
    DO UPDATE SET active = true, updated_at = now();
  ELSE
    UPDATE rep_props SET active = false, updated_at = now(),
      push_state = CASE WHEN push_state = 'pending' THEN 'expired' ELSE push_state END
    WHERE giver_id = v_me AND receiver_id = p_to AND month = v_month;
  END IF;

  SELECT count(*) INTO v_count FROM rep_props
  WHERE receiver_id = p_to AND company_id = v_company AND month = v_month AND active;

  RETURN jsonb_build_object('props', v_count, 'propped', p_on);
END;
$$;
REVOKE ALL ON FUNCTION give_props(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION give_props(UUID, BOOLEAN) TO authenticated;

-- ---- this month's props in the caller's company ----
CREATE OR REPLACE FUNCTION company_props()
RETURNS TABLE (user_id UUID, props INT, propped BOOLEAN)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.receiver_id, count(*)::int, bool_or(r.giver_id = auth.uid())
  FROM rep_props r
  WHERE r.company_id = (SELECT company_id FROM user_profiles WHERE id = auth.uid())
    AND r.month = date_trunc('month', now() AT TIME ZONE 'UTC')::date
    AND r.active
  GROUP BY r.receiver_id;
$$;
REVOKE ALL ON FUNCTION company_props() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION company_props() TO authenticated;

-- ---- the website claims pending pushes (service role only) ----
CREATE OR REPLACE FUNCTION claim_props_pushes(p_limit INT DEFAULT 100)
RETURNS TABLE (id UUID, user_id UUID, title TEXT, body TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE rep_props r SET push_state = 'expired'
  WHERE r.push_state = 'pending' AND (NOT r.active OR r.created_at < now() - interval '30 minutes');

  UPDATE rep_props r SET push_state = 'muted'
  WHERE r.push_state = 'pending'
    AND EXISTS (SELECT 1 FROM notification_preferences np WHERE np.user_id = r.receiver_id AND np.props_alerts = false);

  RETURN QUERY
  WITH claimed AS (
    UPDATE rep_props r SET push_state = 'sent', pushed_at = now()
    WHERE r.id IN (
      SELECT p.id FROM rep_props p
      WHERE p.push_state = 'pending' AND p.active
      ORDER BY p.created_at
      LIMIT p_limit
      FOR UPDATE SKIP LOCKED
    )
    RETURNING r.id, r.giver_id, r.receiver_id
  )
  SELECT c.id, c.receiver_id,
    'You got props 🔥'::text,
    COALESCE(split_part(trim(COALESCE(NULLIF(up.display_name, ''), split_part(up.email, '@', 1))), ' ', 1), 'A teammate')
      || ' just gave you props on the leaderboard. Keep stacking.'
  FROM claimed c
  LEFT JOIN user_profiles up ON up.id = c.giver_id;
END;
$$;
REVOKE ALL ON FUNCTION claim_props_pushes(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_props_pushes(INT) TO service_role;
