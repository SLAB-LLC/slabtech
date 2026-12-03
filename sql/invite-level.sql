-- Invites remember Vet or Rookie (2026-12-03)
--
-- Owners now pick Vet or Rookie when they make an invite (app Owner view).
-- invite_rep(p_level) already stores the level on company_invites, and the
-- accept route already gives the new account that level. This only adds
-- 'level' to each pending invite in company_roster(), so the app shows the
-- right badge on invited rows and "resend" keeps the level instead of
-- resetting it to rookie. Additive JSON field; nothing else changes.
--
-- Safe to run more than once.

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
      SELECT jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'level', COALESCE(i.level, 'rookie'), 'teamId', i.team_id, 'expiresAt', i.expires_at) ORDER BY i.created_at DESC)
      FROM company_invites i WHERE i.company_id = v_me.company_id AND NOT i.accepted AND i.expires_at > now()
    ), '[]'::jsonb) ELSE '[]'::jsonb END
  );
END;
$function$;
