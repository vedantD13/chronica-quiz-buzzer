-- ============================================================================
-- History Quiz Competition - Digital Buzzer Application
-- Migration 006: Unique Competition Join Codes, Low-Latency Buzzing & Network Fairness Telemetry
-- ============================================================================

-- 1. Unambiguous cryptographically random Join Code generator (uses core pg_catalog only)
CREATE OR REPLACE FUNCTION public.generate_unique_join_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code text;
  v_attempt integer;
  i integer;
BEGIN
  FOR v_attempt IN 1..50 LOOP
    v_bytes := decode(md5(gen_random_uuid()::text || clock_timestamp()::text || random()::text), 'hex');
    v_code := '';
    FOR i IN 0..7 LOOP
      v_code := v_code || substr(v_chars, (get_byte(v_bytes, i) % length(v_chars)) + 1, 1);
    END LOOP;

    IF NOT EXISTS (SELECT 1 FROM public.competitions WHERE upper(join_code) = v_code) THEN
      RETURN v_code;
    END IF;
  END LOOP;

  RAISE EXCEPTION 'Unable to allocate unique join code.';
END;
$$;

-- 2. Add unique join_code to competitions + default & backfill
ALTER TABLE public.competitions
  ADD COLUMN IF NOT EXISTS join_code text,
  ADD COLUMN IF NOT EXISTS join_code_rotated_at timestamptz NOT NULL DEFAULT now();

DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN SELECT id FROM public.competitions WHERE join_code IS NULL OR trim(join_code) = '' LOOP
    UPDATE public.competitions
    SET join_code = public.generate_unique_join_code(),
        join_code_rotated_at = now()
    WHERE id = rec.id;
  END LOOP;
END;
$$;

ALTER TABLE public.competitions
  ALTER COLUMN join_code SET DEFAULT public.generate_unique_join_code(),
  ALTER COLUMN join_code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_competitions_join_code
  ON public.competitions (upper(join_code));

-- 3. Add network fairness telemetry columns to team_sessions and buzzer_events
ALTER TABLE public.team_sessions
  ADD COLUMN IF NOT EXISTS last_ping_ms integer;

ALTER TABLE public.buzzer_events
  ADD COLUMN IF NOT EXISTS client_reaction_ms integer,
  ADD COLUMN IF NOT EXISTS ping_ms integer;

-- 4. ADMIN: Rotate / generate a brand-new unique join code (invalidates old QR & links)
CREATE OR REPLACE FUNCTION public.admin_rotate_join_code(p_competition_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_comp public.competitions%ROWTYPE;
  v_new_code text;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_comp FROM public.competitions WHERE id = p_competition_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Competition not found';
  END IF;

  LOOP
    v_new_code := public.generate_unique_join_code();
    EXIT WHEN upper(v_new_code) <> upper(COALESCE(v_comp.join_code, ''));
  END LOOP;

  UPDATE public.competitions
  SET join_code = v_new_code,
      join_code_rotated_at = v_now,
      updated_at = v_now
  WHERE id = p_competition_id;

  INSERT INTO public.activity_logs (competition_id, actor_type, actor_id, action, details)
  VALUES (
    p_competition_id, 'admin', auth.uid(), 'JOIN_CODE_ROTATED',
    jsonb_build_object('join_code', v_new_code)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'join_code', v_new_code,
    'join_code_rotated_at', v_now
  );
END;
$$;

-- 5. PUBLIC: Resolve a competition join code before Team PIN login
CREATE OR REPLACE FUNCTION public.resolve_join_code(p_join_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_comp public.competitions%ROWTYPE;
  v_clean text := upper(trim(COALESCE(p_join_code, '')));
BEGIN
  IF v_clean = '' THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Enter a competition join code.');
  END IF;

  SELECT * INTO v_comp
  FROM public.competitions
  WHERE upper(join_code) = v_clean
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'valid', false,
      'code', 'INVALID_JOIN_CODE',
      'message', 'This join code or QR link is invalid or has been replaced by a newer code.'
    );
  END IF;

  IF v_comp.status = 'completed' THEN
    RETURN jsonb_build_object(
      'valid', false,
      'code', 'COMPETITION_ENDED',
      'message', 'This competition ("' || v_comp.title || '") has already concluded.'
    );
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'competition', jsonb_build_object(
      'id', v_comp.id,
      'title', v_comp.title,
      'status', v_comp.status,
      'join_code', v_comp.join_code,
      'rules_text', v_comp.rules_text
    )
  );
END;
$$;

-- 6. Update team_login_with_pin to optionally enforce p_join_code when scanned/entered
DROP FUNCTION IF EXISTS public.team_login_with_pin(text, text, text, text, text);

CREATE OR REPLACE FUNCTION public.team_login_with_pin(
  p_team_name text,
  p_pin_code text,
  p_device_fingerprint text,
  p_device_label text DEFAULT 'Web Browser',
  p_user_agent text DEFAULT '',
  p_join_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_team public.teams%ROWTYPE;
  v_comp public.competitions%ROWTYPE;
  v_existing_session public.team_sessions%ROWTYPE;
  v_attempt public.team_login_attempts%ROWTYPE;
  v_clean_code text := NULLIF(upper(trim(COALESCE(p_join_code, ''))), '');
  v_attempt_key text := COALESCE(NULLIF(trim(p_device_fingerprint), ''), 'unknown') || ':' || lower(trim(COALESCE(p_team_name, '')));
  v_new_token text;
  v_session_id uuid;
BEGIN
  SELECT * INTO v_attempt FROM public.team_login_attempts WHERE attempt_key = v_attempt_key;
  IF FOUND AND v_attempt.locked_until IS NOT NULL AND v_attempt.locked_until > now() THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'RATE_LIMITED',
      'message', 'Too many failed PIN attempts. Please wait a few minutes before trying again.'
    );
  END IF;

  IF trim(COALESCE(p_team_name, '')) = '' OR trim(COALESCE(p_pin_code, '')) !~ '^[0-9]{6}$' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_INPUT',
      'message', 'Enter a valid team name and 6-digit numeric PIN.'
    );
  END IF;

  IF v_clean_code IS NOT NULL THEN
    SELECT * INTO v_comp
    FROM public.competitions
    WHERE upper(join_code) = v_clean_code
      AND status <> 'completed'
    LIMIT 1;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INVALID_JOIN_CODE',
        'message', 'Join code or QR link has expired, been rotated, or competition has ended. Scan the latest QR code.'
      );
    END IF;

    SELECT * INTO v_team
    FROM public.teams
    WHERE competition_id = v_comp.id
      AND normalized_name = lower(trim(p_team_name))
      AND pin_code = trim(p_pin_code)
    LIMIT 1;
  ELSE
    SELECT t.* INTO v_team
    FROM public.teams t
    JOIN public.competitions c ON c.id = t.competition_id
    WHERE t.normalized_name = lower(trim(p_team_name))
      AND t.pin_code = trim(p_pin_code)
      AND c.status <> 'completed'
    ORDER BY (c.status = 'active') DESC, c.created_at DESC
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    INSERT INTO public.team_login_attempts (attempt_key, failed_count, first_failed_at, locked_until)
    VALUES (v_attempt_key, 1, now(), NULL)
    ON CONFLICT (attempt_key) DO UPDATE SET
      failed_count = CASE
        WHEN public.team_login_attempts.first_failed_at < now() - interval '5 minutes' THEN 1
        ELSE public.team_login_attempts.failed_count + 1
      END,
      first_failed_at = CASE
        WHEN public.team_login_attempts.first_failed_at < now() - interval '5 minutes' THEN now()
        ELSE public.team_login_attempts.first_failed_at
      END,
      locked_until = CASE
        WHEN (CASE
          WHEN public.team_login_attempts.first_failed_at < now() - interval '5 minutes' THEN 1
          ELSE public.team_login_attempts.failed_count + 1
        END) >= 8 THEN now() + interval '3 minutes'
        ELSE NULL
      END;

    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_CREDENTIALS',
      'message', 'Team name or 6-digit PIN is incorrect for this competition.'
    );
  END IF;

  DELETE FROM public.team_login_attempts WHERE attempt_key = v_attempt_key;

  IF NOT v_team.is_active THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'TEAM_DISABLED',
      'message', 'This team is currently disabled by the administrator.'
    );
  END IF;

  PERFORM 1 FROM public.teams WHERE id = v_team.id FOR UPDATE;
  SELECT * INTO v_comp FROM public.competitions WHERE id = v_team.competition_id;

  SELECT * INTO v_existing_session
  FROM public.team_sessions
  WHERE team_id = v_team.id AND status = 'active'
  LIMIT 1;

  IF FOUND THEN
    IF v_existing_session.device_fingerprint = p_device_fingerprint THEN
      UPDATE public.team_sessions
      SET last_seen_at = clock_timestamp(),
          device_label = COALESCE(NULLIF(p_device_label, ''), device_label),
          user_agent = COALESCE(NULLIF(p_user_agent, ''), user_agent)
      WHERE id = v_existing_session.id;

      RETURN jsonb_build_object(
        'success', true,
        'reconnected', true,
        'session_token', v_existing_session.session_token,
        'team', jsonb_build_object('id', v_team.id, 'name', v_team.name, 'institution', v_team.institution),
        'competition_id', v_comp.id
      );
    ELSIF v_team.allow_reassignment THEN
      UPDATE public.team_sessions
      SET status = 'revoked', revoked_at = clock_timestamp()
      WHERE id = v_existing_session.id;

      UPDATE public.teams SET allow_reassignment = false WHERE id = v_team.id;

      INSERT INTO public.activity_logs (competition_id, actor_type, actor_id, actor_name, action, details)
      VALUES (v_comp.id, 'team', v_team.id, v_team.name, 'DEVICE_REASSIGNED', jsonb_build_object('device_label', p_device_label));
    ELSE
      RETURN jsonb_build_object(
        'success', false,
        'code', 'DEVICE_ALREADY_ACTIVE',
        'message', 'This team is already connected on another device (' || COALESCE(v_existing_session.device_label, 'Active Device') || '). Ask the Quizmaster/Admin to release the device lock for a spare device.'
      );
    END IF;
  END IF;

  v_new_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  INSERT INTO public.team_sessions (
    team_id, competition_id, session_token, device_fingerprint, device_label, user_agent, status
  )
  VALUES (
    v_team.id, v_comp.id, v_new_token, p_device_fingerprint, p_device_label, p_user_agent, 'active'
  )
  RETURNING id INTO v_session_id;

  INSERT INTO public.activity_logs (competition_id, actor_type, actor_id, actor_name, action, details)
  VALUES (
    v_comp.id, 'team', v_team.id, v_team.name, 'TEAM_CONNECTED',
    jsonb_build_object('session_id', v_session_id, 'device_label', p_device_label)
  );

  RETURN jsonb_build_object(
    'success', true,
    'reconnected', false,
    'session_token', v_new_token,
    'team', jsonb_build_object('id', v_team.id, 'name', v_team.name, 'institution', v_team.institution),
    'competition_id', v_comp.id
  );
END;
$$;

-- 7. Update team_get_state to record live ping RTT and return join_code
DROP FUNCTION IF EXISTS public.team_get_state(text, text);

CREATE OR REPLACE FUNCTION public.team_get_state(
  p_session_token text,
  p_device_fingerprint text DEFAULT NULL,
  p_last_ping_ms integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session public.team_sessions%ROWTYPE;
  v_team public.teams%ROWTYPE;
  v_comp public.competitions%ROWTYPE;
  v_round public.rounds%ROWTYPE;
  v_question jsonb := NULL;
  v_rounds_summary jsonb := '[]'::jsonb;
  v_winning_team_name text := NULL;
  v_team_total integer := 0;
  v_has_buzzed boolean := false;
  v_sanitized_ping integer := CASE
    WHEN p_last_ping_ms IS NOT NULL AND p_last_ping_ms >= 0 AND p_last_ping_ms <= 60000 THEN p_last_ping_ms
    ELSE NULL
  END;
BEGIN
  SELECT * INTO v_session
  FROM public.team_sessions
  WHERE session_token = p_session_token
  LIMIT 1;

  IF NOT FOUND OR v_session.status <> 'active' THEN
    RETURN jsonb_build_object(
      'valid', false,
      'code', COALESCE(v_session.status, 'NOT_FOUND'),
      'message', 'Your device session was ended or reassigned by the administrator.'
    );
  END IF;

  IF p_device_fingerprint IS NOT NULL AND v_session.device_fingerprint <> p_device_fingerprint THEN
    RETURN jsonb_build_object(
      'valid', false,
      'code', 'FINGERPRINT_MISMATCH',
      'message', 'Device verification mismatch. Please log in again.'
    );
  END IF;

  SELECT * INTO v_team FROM public.teams WHERE id = v_session.team_id;
  IF NOT FOUND OR NOT v_team.is_active THEN
    RETURN jsonb_build_object('valid', false, 'code', 'TEAM_DISABLED', 'message', 'Team is inactive.');
  END IF;

  UPDATE public.team_sessions
  SET last_seen_at = clock_timestamp(),
      last_ping_ms = COALESCE(v_sanitized_ping, last_ping_ms)
  WHERE id = v_session.id;

  SELECT * INTO v_comp FROM public.competitions WHERE id = v_session.competition_id;

  IF v_comp.active_round_id IS NOT NULL THEN
    SELECT * INTO v_round FROM public.rounds WHERE id = v_comp.active_round_id;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'round_number', r.round_number,
        'title', r.title,
        'default_points', r.default_points,
        'negative_points', r.negative_points,
        'bonus_points', r.bonus_points,
        'time_limit_seconds', r.time_limit_seconds
      )
      ORDER BY r.round_number ASC
    ),
    '[]'::jsonb
  ) INTO v_rounds_summary
  FROM public.rounds r
  WHERE r.competition_id = v_comp.id;

  IF v_comp.active_question_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', q.id,
      'question_number', q.question_number,
      'prompt', q.prompt,
      'historical_era', q.historical_era,
      'points', q.points,
      'negative_points', q.negative_points,
      'bonus_points', q.bonus_points,
      'time_limit_seconds', q.time_limit_seconds,
      'status', q.status
    ) INTO v_question
    FROM public.questions q
    WHERE q.id = v_comp.active_question_id;

    SELECT EXISTS (
      SELECT 1 FROM public.buzzer_events be
      WHERE be.question_id = v_comp.active_question_id
        AND be.buzz_epoch = v_comp.buzz_epoch
        AND be.team_id = v_team.id
        AND be.status IN ('won', 'locked_out')
    ) INTO v_has_buzzed;
  END IF;

  IF v_comp.winning_team_id IS NOT NULL THEN
    SELECT name INTO v_winning_team_name FROM public.teams WHERE id = v_comp.winning_team_id;
  END IF;

  SELECT COALESCE(SUM(total_points), 0) INTO v_team_total
  FROM public.scores
  WHERE competition_id = v_comp.id AND team_id = v_team.id;

  RETURN jsonb_build_object(
    'valid', true,
    'server_time', clock_timestamp(),
    'team', jsonb_build_object(
      'id', v_team.id,
      'name', v_team.name,
      'institution', v_team.institution,
      'total_score', v_team_total,
      'is_excluded', (v_team.id = ANY(COALESCE(v_comp.excluded_team_ids, '{}'::uuid[])))
    ),
    'competition', jsonb_build_object(
      'id', v_comp.id,
      'title', v_comp.title,
      'join_code', v_comp.join_code,
      'status', v_comp.status,
      'rules_text', v_comp.rules_text,
      'buzzer_state', v_comp.buzzer_state,
      'buzz_epoch', v_comp.buzz_epoch,
      'buzzer_opened_at', v_comp.buzzer_opened_at,
      'question_timer_seconds', v_comp.question_timer_seconds,
      'question_started_at', v_comp.question_started_at,
      'remaining_seconds_on_pause', v_comp.remaining_seconds_on_pause,
      'excluded_team_ids', COALESCE(v_comp.excluded_team_ids, '{}'::uuid[]),
      'winning_team_id', v_comp.winning_team_id,
      'winning_team_name', v_winning_team_name,
      'active_round_id', v_comp.active_round_id,
      'active_question_id', v_comp.active_question_id
    ),
    'round', CASE WHEN v_round.id IS NOT NULL THEN jsonb_build_object(
      'id', v_round.id,
      'round_number', v_round.round_number,
      'title', v_round.title
    ) ELSE NULL END,
    'rounds_summary', v_rounds_summary,
    'question', v_question,
    'has_buzzed_this_epoch', v_has_buzzed
  );
END;
$$;

-- 8. Optimize submit_buzz critical section latency & store advisory network/reaction telemetry
DROP FUNCTION IF EXISTS public.submit_buzz(text, uuid);

CREATE OR REPLACE FUNCTION public.submit_buzz(
  p_session_token text,
  p_question_id uuid,
  p_client_reaction_ms integer DEFAULT NULL,
  p_ping_ms integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session public.team_sessions%ROWTYPE;
  v_team public.teams%ROWTYPE;
  v_comp public.competitions%ROWTYPE;
  v_winner_name text;
  v_buzz_id uuid;
  v_now timestamptz;
  v_response_ms integer;
  v_clean_reaction_ms integer := CASE
    WHEN p_client_reaction_ms IS NOT NULL AND p_client_reaction_ms >= 0 AND p_client_reaction_ms <= 600000
    THEN p_client_reaction_ms ELSE NULL
  END;
  v_clean_ping_ms integer := CASE
    WHEN p_ping_ms IS NOT NULL AND p_ping_ms >= 0 AND p_ping_ms <= 60000
    THEN p_ping_ms ELSE NULL
  END;
BEGIN
  SELECT * INTO v_session
  FROM public.team_sessions
  WHERE session_token = p_session_token AND status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'unauthorized', 'message', 'Session is no longer active.');
  END IF;

  SELECT * INTO v_team FROM public.teams WHERE id = v_session.team_id AND is_active = true;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'unauthorized', 'message', 'Team is inactive.');
  END IF;

  -- Acquire competition row lock immediately to minimize critical-section delay
  SELECT * INTO v_comp
  FROM public.competitions
  WHERE id = v_session.competition_id
  FOR UPDATE;

  IF v_comp.status <> 'active' THEN
    RETURN jsonb_build_object(
      'outcome', 'rejected',
      'reason', 'competition_not_active',
      'message', 'Competition is paused or inactive.'
    );
  END IF;

  IF v_comp.active_question_id IS NULL OR v_comp.active_question_id <> p_question_id THEN
    RETURN jsonb_build_object(
      'outcome', 'rejected',
      'reason', 'question_mismatch',
      'message', 'This question is no longer active.'
    );
  END IF;

  IF v_team.id = ANY(COALESCE(v_comp.excluded_team_ids, '{}'::uuid[])) THEN
    RETURN jsonb_build_object(
      'outcome', 'excluded',
      'reason', 'rebound_locked',
      'message', 'Your team is locked out for this rebound attempt.',
      'buzz_epoch', v_comp.buzz_epoch
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.buzzer_events
    WHERE question_id = p_question_id
      AND buzz_epoch = v_comp.buzz_epoch
      AND team_id = v_team.id
      AND status IN ('won', 'locked_out')
  ) THEN
    IF v_comp.winning_team_id IS NOT NULL THEN
      SELECT name INTO v_winner_name FROM public.teams WHERE id = v_comp.winning_team_id;
    END IF;
    RETURN jsonb_build_object(
      'outcome', CASE WHEN v_comp.winning_team_id = v_team.id THEN 'won' ELSE 'duplicate' END,
      'winning_team_id', v_comp.winning_team_id,
      'winning_team_name', v_winner_name,
      'buzz_epoch', v_comp.buzz_epoch
    );
  END IF;

  v_now := clock_timestamp();
  v_response_ms := CASE
    WHEN v_comp.buzzer_opened_at IS NOT NULL
    THEN GREATEST(0, floor(EXTRACT(EPOCH FROM (v_now - v_comp.buzzer_opened_at)) * 1000)::integer)
    ELSE NULL
  END;

  IF v_comp.buzzer_state = 'open' AND v_comp.winning_team_id IS NULL THEN
    INSERT INTO public.buzzer_events (
      competition_id, round_id, question_id, team_id, session_id,
      buzz_epoch, is_winner, status, server_received_at, response_ms,
      client_reaction_ms, ping_ms
    )
    VALUES (
      v_comp.id, v_comp.active_round_id, p_question_id, v_team.id, v_session.id,
      v_comp.buzz_epoch, true, 'won', v_now, v_response_ms,
      v_clean_reaction_ms, v_clean_ping_ms
    )
    RETURNING id INTO v_buzz_id;

    UPDATE public.competitions
    SET buzzer_state = 'locked',
        winning_team_id = v_team.id,
        winning_buzz_id = v_buzz_id,
        updated_at = v_now
    WHERE id = v_comp.id;

    UPDATE public.team_sessions
    SET last_seen_at = v_now,
        last_ping_ms = COALESCE(v_clean_ping_ms, last_ping_ms)
    WHERE id = v_session.id;

    INSERT INTO public.activity_logs (competition_id, actor_type, actor_id, actor_name, action, details)
    VALUES (
      v_comp.id, 'team', v_team.id, v_team.name, 'BUZZER_WON',
      jsonb_build_object(
        'question_id', p_question_id,
        'buzz_epoch', v_comp.buzz_epoch,
        'response_ms', v_response_ms,
        'ping_ms', v_clean_ping_ms
      )
    );

    RETURN jsonb_build_object(
      'outcome', 'won',
      'winning_team_id', v_team.id,
      'winning_team_name', v_team.name,
      'response_ms', v_response_ms,
      'buzz_epoch', v_comp.buzz_epoch,
      'server_received_at', v_now
    );
  END IF;

  INSERT INTO public.buzzer_events (
    competition_id, round_id, question_id, team_id, session_id,
    buzz_epoch, is_winner, status, server_received_at, response_ms,
    client_reaction_ms, ping_ms
  )
  VALUES (
    v_comp.id, v_comp.active_round_id, p_question_id, v_team.id, v_session.id,
    v_comp.buzz_epoch, false,
    CASE WHEN v_comp.winning_team_id IS NOT NULL THEN 'locked_out' ELSE 'rejected_closed' END,
    v_now, v_response_ms,
    v_clean_reaction_ms, v_clean_ping_ms
  )
  ON CONFLICT DO NOTHING;

  UPDATE public.team_sessions
  SET last_seen_at = v_now,
      last_ping_ms = COALESCE(v_clean_ping_ms, last_ping_ms)
  WHERE id = v_session.id;

  IF v_comp.winning_team_id IS NOT NULL THEN
    SELECT name INTO v_winner_name FROM public.teams WHERE id = v_comp.winning_team_id;
  END IF;

  RETURN jsonb_build_object(
    'outcome', 'locked_out',
    'winning_team_id', v_comp.winning_team_id,
    'winning_team_name', v_winner_name,
    'response_ms', v_response_ms,
    'buzz_epoch', v_comp.buzz_epoch
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_unique_join_code() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rotate_join_code(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_join_code(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_login_with_pin(text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_get_state(text, text, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_buzz(text, uuid, integer, integer) TO anon, authenticated;
