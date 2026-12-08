-- ============================================================================
-- SLAB Slots: win free spins, and cash spins out for XP (Duncan, 2026-12-08)
--
-- 1. A new prize tier, FREE SPINS: +1 (60%), +2 (30%) or +3 (10%) spins, put
--    straight back on the rep's counter. It takes 8 points of odds from the XP
--    drop, so the live odds become: miss 31, XP 25, free spins 8, boost 20,
--    outfit 10, video 5, merch 1 (wins still 69% of the time).
-- 2. slot_sell(): a rep who doesn't want a spin trades it for XP
--    (slot_settings.spin_sell_xp, 50 XP a spin, no weekly cap). Buying a spin
--    with XP still costs 100, so trading back and forth only loses XP.
--
-- Requires slot-machine-migration.sql. Safe to run more than once.
-- Run this BEFORE the slab-mobile OTA that shows the new tier and SELL button.
-- ============================================================================

ALTER TABLE slot_settings ADD COLUMN IF NOT EXISTS spin_sell_xp INT NOT NULL DEFAULT 50;

ALTER TABLE slot_spins DROP CONSTRAINT IF EXISTS slot_spins_outcome_check;
ALTER TABLE slot_spins ADD CONSTRAINT slot_spins_outcome_check
  CHECK (outcome IN ('miss', 'xp', 'spins', 'boost', 'outfit', 'video', 'merch'));

-- move 8 points from XP to free spins, once
UPDATE slot_settings
SET odds = odds || jsonb_build_object('xp', GREATEST((odds->>'xp')::int - 8, 0), 'spins', 8), updated_at = now()
WHERE id = 1 AND NOT odds ? 'spins';

CREATE OR REPLACE FUNCTION slot_catalog()
RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
  SELECT '{
    "xp":     {"50": 40, "100": 40, "150": 20},
    "spins":  {"1": 60, "2": 30, "3": 10},
    "boost":  {"xp2x": 40, "shield": 25, "charm": 20, "bonus": 15},
    "outfit": {"hawaiian": 1, "suit": 1, "labcoat": 1, "hazmat": 1, "trout": 1, "neon": 1, "visor": 1, "rainbow": 1},
    "merch":  {"snapback": 45, "stickers": 40, "sloodie": 15},
    "names": {
      "xp2x": "Double XP, 30 minutes", "shield": "Streak shield", "charm": "Lucky charm", "bonus": "Bonus spin",
      "hawaiian": "Jackpot Hawaiian Shirt", "suit": "Black Tux", "labcoat": "Lab Coat + Goggles",
      "hazmat": "Hazmat Suit", "trout": "Trout Bucket Hat", "neon": "Neon Beaker Chain", "visor": "777 Visor", "rainbow": "Rainbow Glitter Fit",
      "zach": "Zach Kornfeld full pitch",
      "snapback": "SLAB Snapback", "stickers": "Specimen Sticker Pack + Hat", "sloodie": "The Sloodie"
    }
  }'::jsonb;
$$;

CREATE OR REPLACE FUNCTION slot_state(p_tz TEXT DEFAULT 'America/Denver')
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_company UUID;
  v_tz TEXT := slot_valid_tz(p_tz);
  v_today DATE := (now() AT TIME ZONE slot_valid_tz(p_tz))::date;
  v_set slot_settings;
  v_granted JSONB := '[]'::jsonb;
  v_enabled BOOLEAN;
  v_trades INT;
  v_feed JSONB;
  v_orders JSONB;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT company_id INTO v_company FROM user_profiles WHERE id = v_uid;
  SELECT * INTO v_set FROM slot_settings WHERE id = 1;
  v_enabled := slot_enabled(v_company);
  IF v_enabled THEN v_granted := slot_grant_earned(v_uid, v_company, v_today); END IF;

  SELECT COUNT(*) INTO v_trades FROM slot_spin_ledger
  WHERE user_id = v_uid AND reason = 'trade' AND source_id LIKE to_char(v_today, 'IYYY-IW') || ':%';

  SELECT COALESCE(jsonb_agg(f ORDER BY f->>'at' DESC), '[]'::jsonb) INTO v_feed FROM (
    SELECT jsonb_build_object(
      'name', COALESCE(NULLIF(split_part(COALESCE(p.display_name, ''), ' ', 1), ''), 'A rep'),
      'outcome', s.outcome, 'prize', s.prize_name, 'at', s.created_at) AS f
    FROM slot_spins s LEFT JOIN user_profiles p ON p.id = s.user_id
    WHERE s.outcome IN ('outfit', 'video', 'merch') AND NOT s.dupe
      AND (s.company_id IS NOT DISTINCT FROM v_company)
    ORDER BY s.created_at DESC LIMIT 8
  ) q;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'outcome', outcome, 'prize', prize_name, 'status', status,
    'claimed', claim IS NOT NULL, 'at', created_at) ORDER BY created_at DESC), '[]'::jsonb)
  INTO v_orders FROM slot_spins WHERE user_id = v_uid AND status IS NOT NULL;

  RETURN jsonb_build_object(
    'enabled', v_enabled,
    'spins', slot_balance(v_uid),
    'granted', v_granted,
    'total', (SELECT COALESCE(SUM(amount), 0)::int FROM xp_events WHERE user_id = v_uid),
    'tradeCost', v_set.xp_trade_cost,
    'tradesLeft', GREATEST(v_set.trades_per_week - v_trades, 0),
    'tradesPerWeek', v_set.trades_per_week,
    'sellXp', v_set.spin_sell_xp,
    'odds', v_set.odds,
    'boostEndsAt', (SELECT MAX(ends_at) FROM slot_boosts WHERE user_id = v_uid AND kind = 'xp2x' AND ends_at > now()),
    'charm', EXISTS (SELECT 1 FROM slot_boosts WHERE user_id = v_uid AND kind = 'charm' AND used_at IS NULL),
    'shield', EXISTS (SELECT 1 FROM slot_boosts WHERE user_id = v_uid AND kind = 'shield' AND used_at IS NULL),
    'owned', (SELECT COALESCE(jsonb_agg(DISTINCT prize_key), '[]'::jsonb) FROM slot_spins WHERE user_id = v_uid AND outcome = 'outfit'),
    'saturday', EXTRACT(ISODOW FROM v_today) = 6,
    'feed', v_feed,
    'orders', v_orders
  );
END;
$$;

-- One spin. The server rolls it and pays it.
CREATE OR REPLACE FUNCTION slot_spin(p_tz TEXT DEFAULT 'America/Denver')
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_company UUID;
  v_today DATE := (now() AT TIME ZONE slot_valid_tz(p_tz))::date;
  v_set slot_settings;
  v_cat JSONB := slot_catalog();
  v_odds JSONB;
  v_charm UUID;
  v_outcome TEXT;
  v_key TEXT;
  v_name TEXT;
  v_xp INT := 0;
  v_dupe BOOLEAN := false;
  v_status TEXT;
  v_spin UUID := gen_random_uuid();
  v_month_merch INT;
  v_ends TIMESTAMPTZ;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT company_id INTO v_company FROM user_profiles WHERE id = v_uid;
  IF NOT slot_enabled(v_company) THEN RAISE EXCEPTION 'SLAB Slots is off for your company'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('slot:' || v_uid::text));
  PERFORM slot_grant_earned(v_uid, v_company, v_today);
  IF slot_balance(v_uid) < 1 THEN RAISE EXCEPTION 'No spins left'; END IF;
  SELECT * INTO v_set FROM slot_settings WHERE id = 1;

  -- a lucky charm takes miss off the table for this spin
  SELECT id INTO v_charm FROM slot_boosts WHERE user_id = v_uid AND kind = 'charm' AND used_at IS NULL ORDER BY created_at LIMIT 1;
  v_odds := v_set.odds;
  IF v_charm IS NOT NULL THEN
    v_odds := v_odds - 'miss';
    UPDATE slot_boosts SET used_at = now() WHERE id = v_charm;
  END IF;
  v_outcome := slot_pick(v_odds);

  -- real merch: capped across every company each month (Mountain time)
  IF v_outcome = 'merch' THEN
    PERFORM pg_advisory_xact_lock(hashtext('slot:merch'));
    SELECT COUNT(*) INTO v_month_merch FROM slot_spins
    WHERE outcome = 'merch' AND status IS DISTINCT FROM 'cancelled'
      AND created_at >= (date_trunc('month', now() AT TIME ZONE 'America/Denver') AT TIME ZONE 'America/Denver');
    IF v_month_merch >= v_set.merch_monthly_cap THEN v_outcome := 'outfit'; END IF;
  END IF;

  INSERT INTO slot_spin_ledger (user_id, company_id, delta, reason, source_id)
  VALUES (v_uid, v_company, -1, 'spin', v_spin::text);

  CASE v_outcome
    WHEN 'xp' THEN
      v_xp := slot_pick(v_cat->'xp')::int;
      v_key := v_xp::text; v_name := '+' || v_xp || ' XP';
    WHEN 'spins' THEN
      v_key := slot_pick(v_cat->'spins');
      v_name := '+' || v_key || CASE WHEN v_key = '1' THEN ' spin' ELSE ' spins' END;
    WHEN 'boost' THEN
      v_key := slot_pick(v_cat->'boost'); v_name := v_cat->'names'->>v_key;
    WHEN 'outfit' THEN
      v_key := slot_pick(v_cat->'outfit'); v_name := v_cat->'names'->>v_key;
      v_dupe := EXISTS (SELECT 1 FROM slot_spins WHERE user_id = v_uid AND outcome = 'outfit' AND prize_key = v_key);
      IF v_dupe THEN v_xp := v_set.dupe_outfit_xp; END IF;
    WHEN 'video' THEN
      v_key := 'zach'; v_name := v_cat->'names'->>'zach'; v_status := 'requested';
    WHEN 'merch' THEN
      v_key := slot_pick(v_cat->'merch'); v_name := v_cat->'names'->>v_key; v_status := 'requested';
    ELSE
      v_outcome := 'miss';
  END CASE;

  INSERT INTO slot_spins (id, user_id, company_id, outcome, prize_key, prize_name, xp, dupe, charm, status)
  VALUES (v_spin, v_uid, v_company, v_outcome, v_key, v_name, v_xp, v_dupe, v_charm IS NOT NULL, v_status);

  IF v_xp > 0 THEN
    INSERT INTO xp_events (user_id, company_id, reason, source_id, base_amount, multiplier, amount, local_date, power_hour)
    VALUES (v_uid, v_company, CASE WHEN v_dupe THEN 'slot_dupe' ELSE 'slot_xp' END, v_spin::text, v_xp, 1, v_xp, v_today, false);
  END IF;

  -- free spins go straight back on the counter
  IF v_outcome = 'spins' THEN
    INSERT INTO slot_spin_ledger (user_id, company_id, delta, reason, source_id) VALUES (v_uid, v_company, v_key::int, 'won', v_spin::text);
  END IF;

  IF v_outcome = 'boost' THEN
    IF v_key = 'xp2x' THEN
      -- a second 2x while one runs adds its time to the end
      v_ends := GREATEST(now(), COALESCE((SELECT MAX(ends_at) FROM slot_boosts WHERE user_id = v_uid AND kind = 'xp2x'), now()))
                + make_interval(mins => v_set.boost_minutes);
      INSERT INTO slot_boosts (user_id, kind, spin_id, starts_at, ends_at) VALUES (v_uid, 'xp2x', v_spin, now(), v_ends);
    ELSIF v_key IN ('shield', 'charm') THEN
      INSERT INTO slot_boosts (user_id, kind, spin_id) VALUES (v_uid, v_key, v_spin);
    ELSIF v_key = 'bonus' THEN
      INSERT INTO slot_spin_ledger (user_id, company_id, delta, reason, source_id) VALUES (v_uid, v_company, 1, 'bonus', v_spin::text);
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'spinId', v_spin,
    'outcome', v_outcome,
    'prizeKey', v_key,
    'prizeName', v_name,
    'xp', v_xp,
    'dupe', v_dupe,
    'charmUsed', v_charm IS NOT NULL,
    'needsClaim', v_outcome = 'merch',
    'requested', v_status = 'requested',
    'spins', slot_balance(v_uid),
    'total', (SELECT COALESCE(SUM(amount), 0)::int FROM xp_events WHERE user_id = v_uid),
    'boostEndsAt', (SELECT MAX(ends_at) FROM slot_boosts WHERE user_id = v_uid AND kind = 'xp2x' AND ends_at > now()),
    'charm', EXISTS (SELECT 1 FROM slot_boosts WHERE user_id = v_uid AND kind = 'charm' AND used_at IS NULL),
    'shield', EXISTS (SELECT 1 FROM slot_boosts WHERE user_id = v_uid AND kind = 'shield' AND used_at IS NULL)
  );
END;
$$;

-- Cash a spin out for XP. The spin comes off the counter and the XP goes on the rep's total.
CREATE OR REPLACE FUNCTION slot_sell(p_tz TEXT DEFAULT 'America/Denver')
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_company UUID;
  v_today DATE := (now() AT TIME ZONE slot_valid_tz(p_tz))::date;
  v_set slot_settings;
  v_id TEXT := gen_random_uuid()::text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT company_id INTO v_company FROM user_profiles WHERE id = v_uid;
  IF NOT slot_enabled(v_company) THEN RAISE EXCEPTION 'SLAB Slots is off for your company'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('slot:' || v_uid::text));
  PERFORM slot_grant_earned(v_uid, v_company, v_today);
  IF slot_balance(v_uid) < 1 THEN RAISE EXCEPTION 'No spins to cash out'; END IF;
  SELECT * INTO v_set FROM slot_settings WHERE id = 1;

  INSERT INTO slot_spin_ledger (user_id, company_id, delta, reason, source_id) VALUES (v_uid, v_company, -1, 'sell', v_id);
  INSERT INTO xp_events (user_id, company_id, reason, source_id, base_amount, multiplier, amount, local_date, power_hour)
  VALUES (v_uid, v_company, 'slot_sell', v_id, v_set.spin_sell_xp, 1, v_set.spin_sell_xp, v_today, false);

  RETURN jsonb_build_object(
    'spins', slot_balance(v_uid),
    'total', (SELECT COALESCE(SUM(amount), 0)::int FROM xp_events WHERE user_id = v_uid),
    'xp', v_set.spin_sell_xp
  );
END;
$$;

REVOKE ALL ON FUNCTION slot_catalog() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION slot_sell(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION slot_sell(TEXT) TO authenticated;
