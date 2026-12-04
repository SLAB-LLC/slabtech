-- More than one manager per team (2026-12-04)
--
-- Duncan: owners can give a team several managers. New table team_managers
-- holds every manager of every team. teams.manager_id stays as the "first"
-- manager so older app builds, reports and the weekly email keep working.
--
-- Changes:
--   team_managers            new table, filled from teams.manager_id
--   is_team_manager()        helper: does this user manage this team?
--   company_roster()         each team gets managerIds (managerId = first one);
--                            managers see the reps of every team they co-manage
--   manage_rep()             managers may set levels on any team they co-manage;
--                            demoting someone to rep removes them from every team
--   save_team(... p_managers) takes a list of managers (old 4-argument calls still work)
--   weekly_inactive_reps()   one row per active manager, so each manager gets the email
--   company_monthly_report() Manager column lists every manager
--
-- Safe to run more than once.

-- 1. The table ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS team_managers (
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_team_managers_user ON team_managers(user_id);

INSERT INTO team_managers (team_id, user_id)
SELECT id, manager_id FROM teams WHERE manager_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- Members read their company's team managers; changes go through save_team()
ALTER TABLE team_managers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read company team managers" ON team_managers;
CREATE POLICY "Members read company team managers" ON team_managers FOR SELECT TO authenticated USING (
  team_id IN (SELECT t.id FROM teams t WHERE t.company_id IN (SELECT company_id FROM user_profiles WHERE id = auth.uid()))
  OR EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND role = 'super_admin')
);

CREATE OR REPLACE FUNCTION public.is_team_manager(p_team UUID, p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT p_team IS NOT NULL AND EXISTS (SELECT 1 FROM team_managers WHERE team_id = p_team AND user_id = p_user);
$function$;
REVOKE ALL ON FUNCTION public.is_team_manager(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_team_manager(UUID, UUID) TO authenticated;

-- 2. company_roster: managerIds on each team, co-managers see their teams' reps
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
      SELECT jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'managerId', t.manager_id, 'goal', t.weekly_goal,
        'managerIds', COALESCE((SELECT jsonb_agg(tm.user_id ORDER BY (tm.user_id = t.manager_id) DESC, tm.created_at)
                                FROM team_managers tm WHERE tm.team_id = t.id), '[]'::jsonb)) ORDER BY t.created_at)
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
        AND (v_owner OR p.id = v_me.id OR p.team_id IN (SELECT team_id FROM team_managers WHERE user_id = v_me.id))
    ), '[]'::jsonb),
    'invites', CASE WHEN v_owner THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'level', COALESCE(i.level, 'rookie'), 'teamId', i.team_id, 'expiresAt', i.expires_at) ORDER BY i.created_at DESC)
      FROM company_invites i WHERE i.company_id = v_me.company_id AND NOT i.accepted AND i.expires_at > now()
    ), '[]'::jsonb) ELSE '[]'::jsonb END
  );
END;
$function$;

-- 3. manage_rep: co-managers count; a demoted manager leaves every team they managed
CREATE OR REPLACE FUNCTION public.manage_rep(p_target uuid, p_role text DEFAULT NULL::text, p_level text DEFAULT NULL::text, p_team uuid DEFAULT NULL::uuid, p_clear_team boolean DEFAULT false, p_active boolean DEFAULT NULL::boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_me user_profiles;
  v_target user_profiles;
BEGIN
  SELECT * INTO v_me FROM user_profiles WHERE id = auth.uid();
  SELECT * INTO v_target FROM user_profiles WHERE id = p_target;
  IF v_me.id IS NULL OR v_target.id IS NULL THEN RAISE EXCEPTION 'User not found'; END IF;

  -- Managers may only set the level of reps on teams they manage
  IF v_me.role = 'manager' THEN
    IF p_role IS NOT NULL OR p_team IS NOT NULL OR p_clear_team OR p_active IS NOT NULL THEN
      RAISE EXCEPTION 'Only owners can do that';
    END IF;
    IF v_target.company_id IS DISTINCT FROM v_me.company_id
       OR NOT is_team_manager(v_target.team_id, v_me.id) THEN
      RAISE EXCEPTION 'That rep isn''t on your team';
    END IF;
  ELSIF v_me.role = 'company_admin' THEN
    IF v_target.company_id IS DISTINCT FROM v_me.company_id OR v_target.role = 'super_admin' THEN
      RAISE EXCEPTION 'Forbidden';
    END IF;
    IF p_role IS NOT NULL AND p_role NOT IN ('user', 'manager', 'company_admin') THEN
      RAISE EXCEPTION 'You can''t give that role';
    END IF;
  ELSIF v_me.role <> 'super_admin' THEN
    RAISE EXCEPTION 'Only owners can do that';
  END IF;

  IF p_role IS NOT NULL AND p_role NOT IN ('user', 'manager', 'company_admin', 'super_admin') THEN
    RAISE EXCEPTION 'Unknown role';
  END IF;
  IF p_role IS NOT NULL AND p_target = v_me.id AND p_role <> v_me.role THEN
    RAISE EXCEPTION 'You can''t change your own role';
  END IF;
  IF p_level IS NOT NULL AND p_level NOT IN ('rookie', 'vet') THEN
    RAISE EXCEPTION 'Level must be rookie or vet';
  END IF;
  IF p_team IS NOT NULL AND NOT EXISTS (SELECT 1 FROM teams WHERE id = p_team AND company_id = v_target.company_id) THEN
    RAISE EXCEPTION 'That team isn''t in this company';
  END IF;
  IF p_active IS NOT NULL AND p_target = v_me.id THEN
    RAISE EXCEPTION 'You can''t turn off your own account';
  END IF;

  UPDATE user_profiles SET
    role = COALESCE(p_role, role),
    level = COALESCE(p_level, level),
    team_id = CASE WHEN p_clear_team THEN NULL ELSE COALESCE(p_team, team_id) END,
    is_active = COALESCE(p_active, is_active),
    updated_at = now()
  WHERE id = p_target;

  -- A rep who stops being a manager stops managing their teams
  IF p_role IS NOT NULL AND p_role = 'user' THEN
    DELETE FROM team_managers WHERE user_id = p_target;
    UPDATE teams t SET manager_id = (
      SELECT tm.user_id FROM team_managers tm WHERE tm.team_id = t.id ORDER BY tm.created_at LIMIT 1
    ) WHERE t.manager_id = p_target;
  END IF;
END;
$function$;

-- 4. save_team: a list of managers. p_managers NULL (older app builds) swaps only
--    the first manager and keeps any co-managers.
DROP FUNCTION IF EXISTS public.save_team(UUID, TEXT, UUID, INT);
CREATE OR REPLACE FUNCTION public.save_team(p_id uuid, p_name text, p_manager uuid DEFAULT NULL::uuid, p_goal integer DEFAULT NULL::integer, p_managers uuid[] DEFAULT NULL::uuid[])
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_me user_profiles := owner_caller();
  v_id UUID := p_id;
  v_old UUID;
  v_list UUID[];
  v_bad UUID;
BEGIN
  IF COALESCE(trim(p_name), '') = '' THEN RAISE EXCEPTION 'Give the team a name'; END IF;

  IF v_id IS NOT NULL THEN
    SELECT manager_id INTO v_old FROM teams WHERE id = v_id AND company_id = v_me.company_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Team not found'; END IF;
  END IF;

  IF p_managers IS NOT NULL THEN
    v_list := p_managers;
  ELSE
    v_list := ARRAY(
      SELECT x FROM (
        SELECT p_manager AS x, 0 AS o WHERE p_manager IS NOT NULL
        UNION ALL
        SELECT tm.user_id, 1 FROM team_managers tm
        WHERE v_id IS NOT NULL AND tm.team_id = v_id AND tm.user_id IS DISTINCT FROM v_old AND tm.user_id IS DISTINCT FROM p_manager
      ) s ORDER BY o
    );
  END IF;
  -- no blanks, no repeats, first pick first
  v_list := ARRAY(
    SELECT u FROM (SELECT u, MIN(n) AS n FROM unnest(v_list) WITH ORDINALITY AS a(u, n) WHERE u IS NOT NULL GROUP BY u) s ORDER BY n
  );
  IF array_length(v_list, 1) > 10 THEN RAISE EXCEPTION 'A team can have up to 10 managers'; END IF;

  SELECT u INTO v_bad FROM unnest(v_list) AS u
  WHERE u <> v_me.id AND NOT EXISTS (
    SELECT 1 FROM user_profiles WHERE id = u AND company_id = v_me.company_id AND role <> 'super_admin'
  ) LIMIT 1;
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'Managers have to be in your company'; END IF;

  IF v_id IS NULL THEN
    INSERT INTO teams (company_id, name, manager_id, weekly_goal)
    VALUES (v_me.company_id, trim(p_name), v_list[1], GREATEST(500, COALESCE(p_goal, 3000)))
    RETURNING id INTO v_id;
  ELSE
    UPDATE teams SET
      name = trim(p_name),
      manager_id = v_list[1],
      weekly_goal = GREATEST(500, COALESCE(p_goal, weekly_goal))
    WHERE id = v_id AND company_id = v_me.company_id;
  END IF;

  DELETE FROM team_managers WHERE team_id = v_id AND NOT (user_id = ANY (v_list));
  INSERT INTO team_managers (team_id, user_id)
  SELECT v_id, u FROM unnest(v_list) AS u
  ON CONFLICT DO NOTHING;

  -- Reps picked as managers become managers and join the team; managers who
  -- already run another team stay where they are
  UPDATE user_profiles SET
    team_id = CASE WHEN team_id IS NULL OR role = 'user' THEN v_id ELSE team_id END,
    role = CASE WHEN role = 'user' THEN 'manager' ELSE role END,
    updated_at = now()
  WHERE id = ANY (v_list);
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.save_team(UUID, TEXT, UUID, INT, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_team(UUID, TEXT, UUID, INT, UUID[]) TO authenticated;

-- 5. Weekly "reps haven't opened SLAB" email: one row per active manager of the
--    rep's team, so every co-manager gets it. Reps with no active manager keep
--    one row with manager_id NULL (the owners' email).
CREATE OR REPLACE FUNCTION public.weekly_inactive_reps()
RETURNS TABLE(company_id uuid, company_name text, company_slug text, team_id uuid, team_name text, manager_id uuid, user_id uuid, name text, email text, last_active timestamp with time zone)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT c.id, trim(c.name), c.slug, t.id, t.name, mg.user_id, up.id,
         COALESCE(NULLIF(up.display_name, ''), up.email), up.email,
         (SELECT MAX(h.heartbeat_at) FROM activity_heartbeats h WHERE h.user_id = up.id)
  FROM user_profiles up
  JOIN companies c ON c.id = up.company_id AND c.weekly_nudge_enabled
  LEFT JOIN teams t ON t.id = up.team_id
  LEFT JOIN LATERAL (
    SELECT tm.user_id FROM team_managers tm
    JOIN user_profiles m ON m.id = tm.user_id AND m.is_active IS NOT FALSE
    WHERE tm.team_id = t.id
  ) mg ON true
  WHERE up.role = 'user' AND up.is_active IS NOT FALSE
    AND NOT EXISTS (
      SELECT 1 FROM activity_heartbeats h
      WHERE h.user_id = up.id AND h.heartbeat_at >= now() - interval '7 days'
    );
$function$;

-- 6. Monthly usage report: the Manager column lists every manager
CREATE OR REPLACE FUNCTION company_monthly_report(
  p_company_id uuid,
  p_start date,
  p_end date,            -- inclusive
  p_tz text DEFAULT 'America/Denver'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from timestamptz := (p_start::timestamp AT TIME ZONE p_tz);
  v_to   timestamptz := ((p_end + 1)::timestamp AT TIME ZONE p_tz);
  v_videos int;
  v_result jsonb;
BEGIN
  SELECT COUNT(*) INTO v_videos FROM training_videos WHERE company_id = p_company_id;

  WITH members AS (
    SELECT up.id, up.email, up.display_name, up.role, up.is_active, up.created_at,
           up.team_id, t.name AS team_name, m.manager_name, NULL::text AS manager_email
    FROM user_profiles up
    LEFT JOIN teams t ON t.id = up.team_id
    LEFT JOIN LATERAL (
      SELECT string_agg(COALESCE(NULLIF(mm.display_name, ''), mm.email), ', '
                        ORDER BY (tm.user_id = t.manager_id) DESC, tm.created_at) AS manager_name
      FROM team_managers tm JOIN user_profiles mm ON mm.id = tm.user_id
      WHERE tm.team_id = t.id
    ) m ON true
    WHERE up.company_id = p_company_id
      AND up.role IS DISTINCT FROM 'super_admin'  -- SLAB staff are not counted
  ),
  hb AS (
    SELECT h.user_id, h.heartbeat_at, h.activity_type,
           CASE WHEN s.user_agent LIKE 'SLAB-mobile%' THEN 60 ELSE 30 END AS nominal,
           EXTRACT(EPOCH FROM h.heartbeat_at
             - LAG(h.heartbeat_at) OVER (PARTITION BY h.user_id ORDER BY h.heartbeat_at)) AS gap
    FROM activity_heartbeats h
    JOIN members ON members.id = h.user_id
    LEFT JOIN user_sessions s ON s.id = h.session_id
    WHERE h.heartbeat_at >= v_from - INTERVAL '30 minutes' AND h.heartbeat_at < v_to
  ),
  daily AS (
    SELECT user_id, (heartbeat_at AT TIME ZONE p_tz)::date AS day,
           SUM(LEAST(COALESCE(gap, nominal), nominal)) AS secs,
           SUM(LEAST(COALESCE(gap, nominal), nominal)) FILTER (WHERE activity_type = 'audio_playing') AS listen
    FROM hb WHERE heartbeat_at >= v_from
    GROUP BY 1, 2
  ),
  time_tot AS (
    SELECT user_id, SUM(secs)::int AS active_seconds, COALESCE(SUM(listen), 0)::int AS listening_seconds,
           COUNT(*) FILTER (WHERE secs >= 120)::int AS active_days
    FROM daily GROUP BY 1
  ),
  last_hb AS (
    SELECT h.user_id, MAX(h.heartbeat_at) AS last_active
    FROM activity_heartbeats h JOIN members ON members.id = h.user_id
    GROUP BY 1
  ),
  xp_period AS (
    SELECT user_id, SUM(amount)::int AS xp,
           COUNT(DISTINCT source_id) FILTER (WHERE reason = 'lesson_complete')::int AS lessons
    FROM xp_events
    WHERE company_id = p_company_id AND created_at >= v_from AND created_at < v_to
    GROUP BY 1
  ),
  lessons_all AS (
    SELECT user_id, COUNT(DISTINCT source_id)::int AS lessons
    FROM xp_events WHERE company_id = p_company_id AND reason = 'lesson_complete'
    GROUP BY 1
  ),
  videos_done AS (
    SELECT vc.user_id, COUNT(DISTINCT vc.video_id)::int AS done
    FROM video_completions vc JOIN training_videos v ON v.id = vc.video_id
    WHERE v.company_id = p_company_id
    GROUP BY 1
  ),
  rows AS (
    SELECT jsonb_build_object(
      'name', COALESCE(NULLIF(m.display_name, ''), m.email),
      'email', m.email,
      'role', m.role,
      'status', CASE WHEN m.is_active IS FALSE THEN 'inactive' ELSE 'active' END,
      'team', m.team_name,
      'manager', COALESCE(NULLIF(m.manager_name, ''), m.manager_email),
      'joined', m.created_at,
      'last_sign_in', au.last_sign_in_at,
      'last_active', lh.last_active,
      'active_seconds', COALESCE(tt.active_seconds, 0),
      'listening_seconds', COALESCE(tt.listening_seconds, 0),
      'active_days', COALESCE(tt.active_days, 0),
      'xp_period', COALESCE(xp.xp, 0),
      'xp_total', COALESCE(xt.total_xp, 0),
      'streak', COALESCE(st.current_streak, 0),
      'lessons_period', COALESCE(xp.lessons, 0),
      'lessons_total', COALESCE(la.lessons, 0),
      'videos_done', COALESCE(vd.done, 0),
      'videos_total', v_videos
    ) AS j, m.team_name, m.display_name, m.email
    FROM members m
    LEFT JOIN auth.users au ON au.id = m.id
    LEFT JOIN last_hb lh ON lh.user_id = m.id
    LEFT JOIN time_tot tt ON tt.user_id = m.id
    LEFT JOIN xp_period xp ON xp.user_id = m.id
    LEFT JOIN user_xp_totals xt ON xt.user_id = m.id
    LEFT JOIN user_streaks st ON st.user_id = m.id
    LEFT JOIN lessons_all la ON la.user_id = m.id
    LEFT JOIN videos_done vd ON vd.user_id = m.id
  )
  SELECT jsonb_build_object(
    'company', (SELECT jsonb_build_object('id', id, 'name', name, 'slug', slug) FROM companies WHERE id = p_company_id),
    'start', p_start, 'end', p_end, 'timezone', p_tz,
    'users', COALESCE((SELECT jsonb_agg(j ORDER BY team_name NULLS LAST, lower(COALESCE(display_name, email))) FROM rows), '[]'::jsonb),
    'invites', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'email', ci.email, 'role', ci.role, 'team', t.name,
        'invited', ci.created_at, 'expires', ci.expires_at,
        'expired', ci.expires_at IS NOT NULL AND ci.expires_at < now()
      ) ORDER BY ci.created_at)
      FROM company_invites ci LEFT JOIN teams t ON t.id = ci.team_id
      WHERE ci.company_id = p_company_id AND ci.accepted IS NOT TRUE
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;
