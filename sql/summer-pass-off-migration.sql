-- Summer pass-off (2026-12-03, Ace first)
--
-- Rookies at a company with features.summerPassOff pick the day they head out for the summer (in the app's
-- signup, or once on open if they signed up before this). The app's Lab shows a live countdown to it and they
-- must pass off every lesson and boss in the required units (the Owner view's Training tab) before that day.
-- Owners and managers see each rookie's date and status on the Roster (slab-mobile tools/game/summer.js).
--
-- Safe to run more than once.

-- 1. The rookie's start date
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS season_start_date DATE;

-- 2. The rookie sets their own date (only their own row, only the date)
CREATE OR REPLACE FUNCTION public.set_season_start(p_date DATE)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first';
  END IF;
  IF p_date IS NULL OR p_date < current_date - 1 OR p_date > current_date + 400 THEN
    RAISE EXCEPTION 'Pick a date between today and next year';
  END IF;
  UPDATE user_profiles SET season_start_date = p_date, updated_at = now() WHERE id = auth.uid();
END;
$$;
REVOKE ALL ON FUNCTION public.set_season_start(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_season_start(DATE) TO authenticated;

-- 3. The roster also carries each rep's start date and which lessons they passed
CREATE OR REPLACE FUNCTION public.company_roster()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_me user_profiles;
  v_owner BOOLEAN;
BEGIN
  SELECT * INTO v_me FROM user_profiles WHERE id = auth.uid();
  IF v_me.id IS NULL OR v_me.role NOT IN ('company_admin', 'super_admin', 'manager') THEN
    RAISE EXCEPTION 'Only owners and managers can see the roster';
  END IF;
  IF v_me.company_id IS NULL THEN
    RAISE EXCEPTION 'Your account has no company';
  END IF;
  v_owner := v_me.role IN ('company_admin', 'super_admin');

  RETURN jsonb_build_object(
    'seats', (SELECT account_limit FROM companies WHERE id = v_me.company_id),
    'teams', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'managerId', t.manager_id, 'goal', t.weekly_goal) ORDER BY t.created_at)
      FROM teams t WHERE t.company_id = v_me.company_id
    ), '[]'::jsonb),
    'reps', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', p.id,
        'name', COALESCE(NULLIF(p.display_name, ''), p.email),
        'email', p.email,
        'role', p.role,
        'level', COALESCE(p.level, 'rookie'),
        'active', COALESCE(p.is_active, true),
        'teamId', p.team_id,
        'weekXp', COALESCE(x.week_xp, 0),
        'totalXp', COALESCE(x.total_xp, 0),
        'lessons', COALESCE(x.lessons, 0),
        'lessonIds', COALESCE(x.lesson_ids, '[]'::jsonb),
        'vaultMinutes', COALESCE(x.vault_minutes, 0),
        'bosses', COALESCE(x.bosses, '[]'::jsonb),
        'seasonStart', p.season_start_date,
        'streak', CASE WHEN s.last_activity_date >= current_date - 1 THEN COALESCE(s.current_streak, 0) ELSE 0 END,
        'lastActive', GREATEST(x.last_xp, u.last_sign_in_at),
        'look', a.look
      ) ORDER BY COALESCE(x.week_xp, 0) DESC)
      FROM user_profiles p
      LEFT JOIN auth.users u ON u.id = p.id
      LEFT JOIN user_streaks s ON s.user_id = p.id
      LEFT JOIN user_avatars a ON a.user_id = p.id
      LEFT JOIN LATERAL (
        SELECT
          SUM(e.amount) FILTER (WHERE e.created_at >= date_trunc('week', now()))::INT AS week_xp,
          SUM(e.amount)::INT AS total_xp,
          COUNT(DISTINCT e.source_id) FILTER (WHERE e.reason = 'lesson_complete')::INT AS lessons,
          jsonb_agg(DISTINCT e.source_id) FILTER (WHERE e.reason = 'lesson_complete' AND e.source_id IS NOT NULL) AS lesson_ids,
          COUNT(*) FILTER (WHERE e.reason = 'vault_minute')::INT AS vault_minutes,
          jsonb_agg(DISTINCT e.source_id) FILTER (WHERE e.reason = 'boss_win' AND e.source_id IS NOT NULL) AS bosses,
          MAX(e.created_at) AS last_xp
        FROM xp_events e WHERE e.user_id = p.id
      ) x ON true
      WHERE p.company_id = v_me.company_id
        AND (v_owner OR p.id = v_me.id OR p.team_id IN (SELECT id FROM teams WHERE manager_id = v_me.id))
    ), '[]'::jsonb),
    'invites', CASE WHEN v_owner THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'teamId', i.team_id, 'expiresAt', i.expires_at) ORDER BY i.created_at DESC)
      FROM company_invites i WHERE i.company_id = v_me.company_id AND NOT i.accepted AND i.expires_at > now()
    ), '[]'::jsonb) ELSE '[]'::jsonb END
  );
END;
$function$;

-- 4. Turn it on for Ace
UPDATE company_app_config
SET features = COALESCE(features, '{}'::jsonb) || '{"summerPassOff": true}'::jsonb
WHERE company_id = (SELECT id FROM companies WHERE slug = 'ace');
