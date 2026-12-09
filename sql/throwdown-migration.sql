-- Throwdown Thursday (2026-12): once a week, a rep calls out another rep for an XP sprint.
--
-- Rules:
--   * Only on Thursdays (America/Denver). A call-out can be declined; one left unanswered expires at midnight.
--   * Only Pro reps can send one (sql/solo-plans-migration.sql user_is_pro), one per Thursday.
--     Anyone can accept. Both reps must be in the same company (solo reps are all in the house company).
--   * A rep can be in one throwdown at a time.
--   * The fight runs from the moment it's accepted until midnight. Whoever earns more XP in that
--     window wins: the winner takes up to 15 XP from the loser and picks the loser's punishment
--     (a loser hat or a leash) for the next 24 hours. A tie moves no XP.
--
-- Everything here is called by the website's /api/app/throwdown route with the service role, after
-- it has checked who is asking; nothing is callable by the app directly. Run after solo-plans-migration.sql.

BEGIN;

CREATE TABLE IF NOT EXISTS public.throwdowns (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    UUID REFERENCES public.companies(id) ON DELETE CASCADE,
  challenger    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opponent      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'declined', 'expired', 'finished')),
  day           DATE NOT NULL,
  ends_at       TIMESTAMPTZ NOT NULL,
  accepted_at   TIMESTAMPTZ,
  challenger_xp INTEGER NOT NULL DEFAULT 0,
  opponent_xp   INTEGER NOT NULL DEFAULT 0,
  winner        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  stake         INTEGER NOT NULL DEFAULT 0,
  punishment    TEXT CHECK (punishment IN ('hat', 'leash')),
  punish_until  TIMESTAMPTZ,
  settled_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (challenger <> opponent)
);

CREATE INDEX IF NOT EXISTS throwdowns_challenger_idx ON public.throwdowns (challenger, created_at DESC);
CREATE INDEX IF NOT EXISTS throwdowns_opponent_idx ON public.throwdowns (opponent, created_at DESC);
CREATE INDEX IF NOT EXISTS throwdowns_open_idx ON public.throwdowns (status) WHERE status IN ('pending', 'active');

-- Server only: no policies, so only the service role reads or writes
ALTER TABLE public.throwdowns ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.throwdown_today()
RETURNS DATE LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'America/Denver')::date $$;

CREATE OR REPLACE FUNCTION public.throwdown_is_thursday()
RETURNS BOOLEAN LANGUAGE sql STABLE AS $$ SELECT EXTRACT(DOW FROM now() AT TIME ZONE 'America/Denver') = 4 $$;

-- Midnight tonight in Denver
CREATE OR REPLACE FUNCTION public.throwdown_midnight()
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE AS $$
  SELECT (date_trunc('day', now() AT TIME ZONE 'America/Denver') + interval '1 day') AT TIME ZONE 'America/Denver'
$$;

-- XP a rep earned inside a window (throwdown winnings and losses don't count)
CREATE OR REPLACE FUNCTION public.throwdown_xp(p_user UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(SUM(amount), 0)::int
  FROM xp_events
  WHERE user_id = p_user AND amount > 0 AND reason NOT LIKE 'throwdown%'
    AND created_at >= p_from AND created_at < p_to
$$;

-- Closes anything of this rep's whose time is up: unanswered call-outs expire, finished fights are scored.
-- Returns the ids of fights settled by this call (so the server can tell both reps).
CREATE OR REPLACE FUNCTION public.throwdown_settle(p_user UUID)
RETURNS UUID[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  t        throwdowns%ROWTYPE;
  v_cx     INTEGER;
  v_ox     INTEGER;
  v_win    UUID;
  v_lose   UUID;
  v_stake  INTEGER;
  v_done   UUID[] := '{}';
BEGIN
  UPDATE throwdowns SET status = 'expired'
  WHERE status = 'pending' AND ends_at <= now() AND (challenger = p_user OR opponent = p_user);

  FOR t IN
    SELECT * FROM throwdowns
    WHERE status = 'active' AND ends_at <= now() AND (challenger = p_user OR opponent = p_user)
    FOR UPDATE SKIP LOCKED
  LOOP
    v_cx := throwdown_xp(t.challenger, t.accepted_at, t.ends_at);
    v_ox := throwdown_xp(t.opponent, t.accepted_at, t.ends_at);
    v_win := CASE WHEN v_cx > v_ox THEN t.challenger WHEN v_ox > v_cx THEN t.opponent END;
    v_lose := CASE WHEN v_win = t.challenger THEN t.opponent WHEN v_win = t.opponent THEN t.challenger END;
    v_stake := 0;

    IF v_win IS NOT NULL THEN
      -- The loser can't go below zero
      SELECT LEAST(15, GREATEST(COALESCE(SUM(amount), 0), 0))::int INTO v_stake FROM xp_events WHERE user_id = v_lose;
      IF v_stake > 0 THEN
        INSERT INTO xp_events (user_id, company_id, reason, source_id, base_amount, multiplier, amount, local_date, power_hour)
        VALUES
          (v_win, t.company_id, 'throwdown_win', t.id::text, v_stake, 1, v_stake, t.day, false),
          (v_lose, t.company_id, 'throwdown_loss', t.id::text, -v_stake, 1, -v_stake, t.day, false);
      END IF;
    END IF;

    UPDATE throwdowns
    SET status = 'finished', challenger_xp = v_cx, opponent_xp = v_ox, winner = v_win, stake = v_stake, settled_at = now()
    WHERE id = t.id;
    v_done := v_done || t.id;
  END LOOP;
  RETURN v_done;
END;
$$;

-- One throwdown as the app shows it, from p_user's side
CREATE OR REPLACE FUNCTION public.throwdown_json(p_id UUID, p_user UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'id', t.id,
    'status', t.status,
    'iStarted', t.challenger = p_user,
    'endsAt', t.ends_at,
    'acceptedAt', t.accepted_at,
    'me', jsonb_build_object(
      'name', COALESCE(NULLIF(trim(me.display_name), ''), 'You'),
      'look', COALESCE(ma.look, '{}'::jsonb),
      'xp', CASE WHEN t.status = 'active' THEN throwdown_xp(p_user, t.accepted_at, LEAST(now(), t.ends_at))
                 WHEN t.challenger = p_user THEN t.challenger_xp ELSE t.opponent_xp END),
    'them', jsonb_build_object(
      'name', COALESCE(NULLIF(trim(them.display_name), ''), 'Rep'),
      'look', COALESCE(ta.look, '{}'::jsonb),
      'xp', CASE WHEN t.status = 'active' THEN throwdown_xp(them.id, t.accepted_at, LEAST(now(), t.ends_at))
                 WHEN t.challenger = p_user THEN t.opponent_xp ELSE t.challenger_xp END),
    'result', CASE WHEN t.status <> 'finished' THEN NULL WHEN t.winner IS NULL THEN 'tie' WHEN t.winner = p_user THEN 'won' ELSE 'lost' END,
    'stake', t.stake,
    'punishment', t.punishment,
    'punishUntil', t.punish_until,
    'settledAt', t.settled_at
  )
  FROM throwdowns t
  JOIN user_profiles me ON me.id = p_user
  JOIN user_profiles them ON them.id = CASE WHEN t.challenger = p_user THEN t.opponent ELSE t.challenger END
  LEFT JOIN user_avatars ma ON ma.user_id = me.id
  LEFT JOIN user_avatars ta ON ta.user_id = them.id
  WHERE t.id = p_id AND (t.challenger = p_user OR t.opponent = p_user)
$$;

-- Everything the app needs about this rep's throwdowns right now
CREATE OR REPLACE FUNCTION public.throwdown_state(p_user UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_settled UUID[];
  v_current UUID;
  v_last    UUID;
  v_shame   JSONB;
BEGIN
  v_settled := throwdown_settle(p_user);

  SELECT id INTO v_current FROM throwdowns
  WHERE status IN ('pending', 'active') AND (challenger = p_user OR opponent = p_user)
  ORDER BY (status = 'active') DESC, created_at DESC LIMIT 1;

  -- The last finished fight stays on show for two days
  SELECT id INTO v_last FROM throwdowns
  WHERE status = 'finished' AND (challenger = p_user OR opponent = p_user) AND settled_at > now() - interval '48 hours'
  ORDER BY settled_at DESC LIMIT 1;

  -- A punishment this rep is wearing right now
  SELECT jsonb_build_object('kind', t.punishment, 'until', t.punish_until, 'by', COALESCE(NULLIF(trim(w.display_name), ''), 'Rep'))
  INTO v_shame
  FROM throwdowns t JOIN user_profiles w ON w.id = t.winner
  WHERE t.status = 'finished' AND t.winner IS NOT NULL AND t.winner <> p_user
    AND (t.challenger = p_user OR t.opponent = p_user)
    AND t.punishment IS NOT NULL AND t.punish_until > now()
  ORDER BY t.punish_until DESC LIMIT 1;

  RETURN jsonb_build_object(
    'thursday', throwdown_is_thursday(),
    'canStart', user_is_pro(p_user),
    'sentToday', EXISTS (SELECT 1 FROM throwdowns WHERE challenger = p_user AND day = throwdown_today()),
    'current', CASE WHEN v_current IS NULL THEN NULL ELSE throwdown_json(v_current, p_user) END,
    'last', CASE WHEN v_last IS NULL THEN NULL ELSE throwdown_json(v_last, p_user) END,
    'shame', v_shame,
    'settled', to_jsonb(v_settled)
  );
END;
$$;

-- Who this rep could call out: active reps in the same company who aren't already in a throwdown
CREATE OR REPLACE FUNCTION public.throwdown_candidates(p_user UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'xp', c.xp, 'look', c.look) ORDER BY c.xp DESC), '[]'::jsonb)
  FROM (
    SELECT up.id,
           COALESCE(NULLIF(trim(up.display_name), ''), 'Rep') AS name,
           COALESCE(x.total_xp, 0) AS xp,
           COALESCE(ua.look, '{}'::jsonb) AS look
    FROM user_profiles me
    JOIN user_profiles up ON up.company_id = me.company_id AND up.id <> me.id AND up.is_active IS NOT FALSE
    LEFT JOIN (SELECT user_id, SUM(amount)::int AS total_xp FROM xp_events GROUP BY user_id) x ON x.user_id = up.id
    LEFT JOIN user_avatars ua ON ua.user_id = up.id
    WHERE me.id = p_user
      AND up.display_name NOT LIKE '%@%'
      AND NOT EXISTS (
        SELECT 1 FROM throwdowns t
        WHERE t.status IN ('pending', 'active') AND t.ends_at > now() AND (t.challenger = up.id OR t.opponent = up.id))
    ORDER BY COALESCE(x.total_xp, 0) DESC
    LIMIT 60
  ) c
$$;

CREATE OR REPLACE FUNCTION public.throwdown_challenge(p_user UUID, p_opponent UUID)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_company UUID;
  v_other   UUID;
  v_id      UUID;
BEGIN
  PERFORM throwdown_settle(p_user);
  PERFORM throwdown_settle(p_opponent);
  IF NOT throwdown_is_thursday() THEN RAISE EXCEPTION 'Throwdowns only happen on Thursdays'; END IF;
  IF p_user = p_opponent THEN RAISE EXCEPTION 'You can''t call yourself out'; END IF;
  IF NOT user_is_pro(p_user) THEN RAISE EXCEPTION 'Only Pro reps can start a throwdown'; END IF;

  SELECT company_id INTO v_company FROM user_profiles WHERE id = p_user AND is_active IS NOT FALSE;
  SELECT company_id INTO v_other FROM user_profiles WHERE id = p_opponent AND is_active IS NOT FALSE;
  IF v_company IS NULL OR v_other IS NULL OR v_company <> v_other THEN RAISE EXCEPTION 'That rep isn''t on your board'; END IF;

  -- One row lock per rep keeps two call-outs from landing at once
  PERFORM 1 FROM user_profiles WHERE id IN (p_user, p_opponent) ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM throwdowns WHERE challenger = p_user AND day = throwdown_today()) THEN
    RAISE EXCEPTION 'You already called someone out today';
  END IF;
  IF EXISTS (SELECT 1 FROM throwdowns WHERE status IN ('pending', 'active') AND (challenger = p_user OR opponent = p_user)) THEN
    RAISE EXCEPTION 'You''re already in a throwdown';
  END IF;
  IF EXISTS (SELECT 1 FROM throwdowns WHERE status IN ('pending', 'active') AND (challenger = p_opponent OR opponent = p_opponent)) THEN
    RAISE EXCEPTION 'They''re already in a throwdown';
  END IF;

  INSERT INTO throwdowns (company_id, challenger, opponent, day, ends_at)
  VALUES (v_company, p_user, p_opponent, throwdown_today(), throwdown_midnight())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- The rep who was called out accepts (the fight starts now) or declines
CREATE OR REPLACE FUNCTION public.throwdown_respond(p_user UUID, p_id UUID, p_accept BOOLEAN)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  t throwdowns%ROWTYPE;
BEGIN
  SELECT * INTO t FROM throwdowns WHERE id = p_id AND opponent = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Call-out not found'; END IF;
  IF t.status <> 'pending' OR t.ends_at <= now() THEN RAISE EXCEPTION 'That call-out is over'; END IF;
  IF p_accept THEN
    UPDATE throwdowns SET status = 'active', accepted_at = now() WHERE id = p_id;
  ELSE
    UPDATE throwdowns SET status = 'declined' WHERE id = p_id;
  END IF;
  RETURN t.challenger;
END;
$$;

-- The winner picks the loser's punishment, once, within a day of the result. It lasts 24 hours.
CREATE OR REPLACE FUNCTION public.throwdown_punish(p_user UUID, p_id UUID, p_kind TEXT)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  t throwdowns%ROWTYPE;
BEGIN
  IF p_kind NOT IN ('hat', 'leash') THEN RAISE EXCEPTION 'Pick the hat or the leash'; END IF;
  SELECT * INTO t FROM throwdowns WHERE id = p_id AND winner = p_user FOR UPDATE;
  IF NOT FOUND OR t.status <> 'finished' THEN RAISE EXCEPTION 'Only the winner picks'; END IF;
  IF t.punishment IS NOT NULL THEN RAISE EXCEPTION 'Already picked'; END IF;
  IF t.settled_at < now() - interval '24 hours' THEN RAISE EXCEPTION 'Too late to pick'; END IF;
  UPDATE throwdowns SET punishment = p_kind, punish_until = now() + interval '24 hours' WHERE id = p_id;
  RETURN CASE WHEN t.challenger = p_user THEN t.opponent ELSE t.challenger END;
END;
$$;

-- Punishments being worn right now by reps in a company, for the leaderboard: { user_id: { kind, by } }
CREATE OR REPLACE FUNCTION public.throwdown_shames(p_company UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(jsonb_object_agg(s.loser::text, jsonb_build_object('kind', s.punishment, 'by', s.by_name)), '{}'::jsonb)
  FROM (
    SELECT DISTINCT ON (loser) loser, punishment, by_name
    FROM (
      SELECT CASE WHEN t.winner = t.challenger THEN t.opponent ELSE t.challenger END AS loser,
             t.punishment, t.punish_until,
             COALESCE(NULLIF(trim(w.display_name), ''), 'Rep') AS by_name
      FROM throwdowns t JOIN user_profiles w ON w.id = t.winner
      WHERE t.company_id = p_company AND t.status = 'finished' AND t.punishment IS NOT NULL AND t.punish_until > now()
    ) x
    ORDER BY loser, punish_until DESC
  ) s
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'throwdown_today()', 'throwdown_is_thursday()', 'throwdown_midnight()',
    'throwdown_xp(uuid, timestamptz, timestamptz)', 'throwdown_settle(uuid)', 'throwdown_json(uuid, uuid)',
    'throwdown_state(uuid)', 'throwdown_candidates(uuid)', 'throwdown_challenge(uuid, uuid)',
    'throwdown_respond(uuid, uuid, boolean)', 'throwdown_punish(uuid, uuid, text)', 'throwdown_shames(uuid)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

COMMIT;
