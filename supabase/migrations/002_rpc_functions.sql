-- ============================================================================
-- History Quiz Competition - Digital Buzzer Application
-- Migration 002: Secure Atomic RPC Functions
-- ============================================================================

-- 1. Bootstrap first admin (only allowed when admins table is empty)
CREATE OR REPLACE FUNCTION public.admin_bootstrap_self(p_full_name text DEFAULT 'Chief Quizmaster')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF EXISTS (SELECT 1 FROM public.admins WHERE id = v_uid) THEN
    RETURN jsonb_build_object('ok', true, 'already_admin', true);
  END IF;

  SELECT count(*) INTO v_count FROM public.admins;
  IF v_count > 0 THEN
    RAISE EXCEPTION 'An administrator already exists. Ask an existing super admin to add your account.';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  INSERT INTO public.admins (id, email, full_name, role)
  VALUES (v_uid, COALESCE(v_email, 'admin@historyquiz.local'), COALESCE(NULLIF(trim(p_full_name), ''), 'Chief Quizmaster'), 'super_admin');

  INSERT INTO public.activity_logs (actor_type, actor_id, actor_name, action, details)
  VALUES ('admin', v_uid, p_full_name, 'ADMIN_BOOTSTRAPPED', jsonb_build_object('email', v_email));

  RETURN jsonb_build_object('ok', true, 'already_admin', false);
END;
$$;

-- 2. Team Login with Name + 6-digit PIN (strict single active device lock)
CREATE OR REPLACE FUNCTION public.team_login_with_pin(
  p_team_name text,
  p_pin_code text,
  p_device_fingerprint text,
  p_device_label text DEFAULT 'Web Browser',
  p_user_agent text DEFAULT ''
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
  v_new_token text;
  v_session_id uuid;
BEGIN
  IF trim(COALESCE(p_team_name, '')) = '' OR trim(COALESCE(p_pin_code, '')) !~ '^[0-9]{6}$' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_INPUT',
      'message', 'Enter a valid team name and 6-digit numeric PIN.'
    );
  END IF;

  -- Prefer active/paused/draft competition matching name & PIN
  SELECT t.* INTO v_team
  FROM public.teams t
  JOIN public.competitions c ON c.id = t.competition_id
  WHERE t.normalized_name = lower(trim(p_team_name))
    AND t.pin_code = trim(p_pin_code)
    AND c.status <> 'completed'
  ORDER BY (c.status = 'active') DESC, c.created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_CREDENTIALS',
      'message', 'Team name or 6-digit PIN is incorrect, or competition has ended.'
    );
  END IF;

  IF NOT v_team.is_active THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'TEAM_DISABLED',
      'message', 'This team is currently disabled by the administrator.'
    );
  END IF;

  -- Serialize concurrent login attempts for the same team
  PERFORM 1 FROM public.teams WHERE id = v_team.id FOR UPDATE;

  SELECT * INTO v_comp FROM public.competitions WHERE id = v_team.competition_id;

  SELECT * INTO v_existing_session
  FROM public.team_sessions
  WHERE team_id = v_team.id AND status = 'active'
  LIMIT 1;

  IF FOUND THEN
    IF v_existing_session.device_fingerprint = p_device_fingerprint THEN
      -- Same device reconnecting: refresh heartbeat and return existing session
      UPDATE public.team_sessions
      SET last_seen_at = now(),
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
      -- Admin explicitly allowed spare-device takeover
      UPDATE public.team_sessions
      SET status = 'revoked', revoked_at = now()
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

-- 3. Team Resume & Heartbeat & State Fetch
CREATE OR REPLACE FUNCTION public.team_get_state(
  p_session_token text,
  p_device_fingerprint text DEFAULT NULL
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
  v_winning_team_name text := NULL;
  v_team_total integer := 0;
  v_has_buzzed boolean := false;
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

  UPDATE public.team_sessions SET last_seen_at = now() WHERE id = v_session.id;

  SELECT * INTO v_comp FROM public.competitions WHERE id = v_session.competition_id;

  IF v_comp.active_round_id IS NOT NULL THEN
    SELECT * INTO v_round FROM public.rounds WHERE id = v_comp.active_round_id;
  END IF;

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
    'team', jsonb_build_object(
      'id', v_team.id,
      'name', v_team.name,
      'institution', v_team.institution,
      'total_score', v_team_total
    ),
    'competition', jsonb_build_object(
      'id', v_comp.id,
      'title', v_comp.title,
      'status', v_comp.status,
      'buzzer_state', v_comp.buzzer_state,
      'buzz_epoch', v_comp.buzz_epoch,
      'buzzer_opened_at', v_comp.buzzer_opened_at,
      'question_timer_seconds', v_comp.question_timer_seconds,
      'question_started_at', v_comp.question_started_at,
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
    'question', v_question,
    'has_buzzed_this_epoch', v_has_buzzed
  );
END;
$$;

-- 4. Clean Team Logout
CREATE OR REPLACE FUNCTION public.team_logout(p_session_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session public.team_sessions%ROWTYPE;
BEGIN
  SELECT * INTO v_session FROM public.team_sessions WHERE session_token = p_session_token;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true);
  END IF;

  UPDATE public.team_sessions
  SET status = 'disconnected', revoked_at = now()
  WHERE id = v_session.id AND status = 'active';

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 5. ATOMIC SERVER-SIDE FIRST-BUZZER DETECTION
CREATE OR REPLACE FUNCTION public.submit_buzz(
  p_session_token text,
  p_question_id uuid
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

  -- Update heartbeat
  UPDATE public.team_sessions SET last_seen_at = clock_timestamp() WHERE id = v_session.id;

  -- CRITICAL: Exclusive row lock serializes all simultaneous buzzes for this competition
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

  -- Check duplicate press from same team in same (question_id, buzz_epoch)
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

  -- FIRST VALID BUZZER CHECK
  IF v_comp.buzzer_state = 'open' AND v_comp.winning_team_id IS NULL THEN
    INSERT INTO public.buzzer_events (
      competition_id, round_id, question_id, team_id, session_id,
      buzz_epoch, is_winner, status, server_received_at, response_ms
    )
    VALUES (
      v_comp.id, v_comp.active_round_id, p_question_id, v_team.id, v_session.id,
      v_comp.buzz_epoch, true, 'won', v_now, v_response_ms
    )
    RETURNING id INTO v_buzz_id;

    UPDATE public.competitions
    SET buzzer_state = 'locked',
        winning_team_id = v_team.id,
        winning_buzz_id = v_buzz_id,
        updated_at = v_now
    WHERE id = v_comp.id;

    INSERT INTO public.activity_logs (competition_id, actor_type, actor_id, actor_name, action, details)
    VALUES (
      v_comp.id, 'team', v_team.id, v_team.name, 'BUZZER_WON',
      jsonb_build_object('question_id', p_question_id, 'buzz_epoch', v_comp.buzz_epoch, 'response_ms', v_response_ms)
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

  -- Otherwise buzzer is already locked or closed
  INSERT INTO public.buzzer_events (
    competition_id, round_id, question_id, team_id, session_id,
    buzz_epoch, is_winner, status, server_received_at, response_ms
  )
  VALUES (
    v_comp.id, v_comp.active_round_id, p_question_id, v_team.id, v_session.id,
    v_comp.buzz_epoch, false,
    CASE WHEN v_comp.winning_team_id IS NOT NULL THEN 'locked_out' ELSE 'rejected_closed' END,
    v_now, v_response_ms
  )
  ON CONFLICT DO NOTHING;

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

-- 6. ADMIN: Start Question & Optionally Open Buzzer
CREATE OR REPLACE FUNCTION public.admin_start_question(
  p_competition_id uuid,
  p_round_id uuid,
  p_question_id uuid,
  p_open_buzzer boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_question public.questions%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_question
  FROM public.questions
  WHERE id = p_question_id AND competition_id = p_competition_id AND round_id = p_round_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Question not found for this competition and round';
  END IF;

  UPDATE public.rounds
  SET status = 'active'
  WHERE id = p_round_id AND status = 'pending';

  UPDATE public.questions
  SET status = 'active'
  WHERE id = p_question_id;

  UPDATE public.competitions
  SET status = 'active',
      started_at = COALESCE(started_at, v_now),
      active_round_id = p_round_id,
      active_question_id = p_question_id,
      buzzer_state = CASE WHEN p_open_buzzer THEN 'open' ELSE 'waiting' END,
      buzz_epoch = buzz_epoch + 1,
      buzzer_opened_at = CASE WHEN p_open_buzzer THEN v_now ELSE NULL END,
      question_timer_seconds = v_question.time_limit_seconds,
      question_started_at = v_now,
      winning_team_id = NULL,
      winning_buzz_id = NULL,
      updated_at = v_now
  WHERE id = p_competition_id;

  INSERT INTO public.activity_logs (competition_id, actor_type, actor_id, action, details)
  VALUES (
    p_competition_id, 'admin', auth.uid(), 'QUESTION_STARTED',
    jsonb_build_object('round_id', p_round_id, 'question_id', p_question_id, 'open_buzzer', p_open_buzzer)
  );

  RETURN jsonb_build_object('ok', true, 'question_id', p_question_id);
END;
$$;

-- 7. ADMIN: Control Buzzer State (open | lock | reset | pause | resume)
CREATE OR REPLACE FUNCTION public.admin_set_buzzer_state(
  p_competition_id uuid,
  p_action text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_comp public.competitions%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_comp FROM public.competitions WHERE id = p_competition_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Competition not found';
  END IF;

  IF p_action = 'open' THEN
    UPDATE public.competitions
    SET status = 'active',
        buzzer_state = 'open',
        buzz_epoch = buzz_epoch + 1,
        buzzer_opened_at = v_now,
        winning_team_id = NULL,
        winning_buzz_id = NULL,
        updated_at = v_now
    WHERE id = p_competition_id;
  ELSIF p_action = 'lock' THEN
    UPDATE public.competitions
    SET buzzer_state = 'locked', updated_at = v_now
    WHERE id = p_competition_id;
  ELSIF p_action = 'reset' THEN
    UPDATE public.competitions
    SET status = 'active',
        buzzer_state = 'open',
        buzz_epoch = buzz_epoch + 1,
        buzzer_opened_at = v_now,
        winning_team_id = NULL,
        winning_buzz_id = NULL,
        updated_at = v_now
    WHERE id = p_competition_id;
  ELSIF p_action = 'pause' THEN
    UPDATE public.competitions
    SET status = 'paused', buzzer_state = 'paused', updated_at = v_now
    WHERE id = p_competition_id;
  ELSIF p_action = 'resume' THEN
    UPDATE public.competitions
    SET status = 'active',
        buzzer_state = CASE WHEN winning_team_id IS NOT NULL THEN 'locked' ELSE 'waiting' END,
        updated_at = v_now
    WHERE id = p_competition_id;
  ELSE
    RAISE EXCEPTION 'Invalid buzzer action: %', p_action;
  END IF;

  INSERT INTO public.activity_logs (competition_id, actor_type, actor_id, action, details)
  VALUES (
    p_competition_id, 'admin', auth.uid(), 'BUZZER_' || upper(p_action),
    jsonb_build_object('active_question_id', v_comp.active_question_id)
  );

  RETURN jsonb_build_object('ok', true, 'action', p_action);
END;
$$;

-- 8. ADMIN: Set Competition Lifecycle Status
CREATE OR REPLACE FUNCTION public.admin_set_competition_status(
  p_competition_id uuid,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('draft', 'active', 'paused', 'completed') THEN
    RAISE EXCEPTION 'Invalid competition status: %', p_status;
  END IF;

  UPDATE public.competitions
  SET status = p_status,
      started_at = CASE WHEN p_status = 'active' AND started_at IS NULL THEN v_now ELSE started_at END,
      ended_at = CASE WHEN p_status = 'completed' THEN v_now ELSE ended_at END,
      buzzer_state = CASE
        WHEN p_status = 'paused' THEN 'paused'
        WHEN p_status = 'completed' THEN 'locked'
        WHEN p_status = 'active' AND buzzer_state = 'paused' THEN 'waiting'
        ELSE buzzer_state
      END,
      updated_at = v_now
  WHERE id = p_competition_id;

  INSERT INTO public.activity_logs (competition_id, actor_type, actor_id, action, details)
  VALUES (
    p_competition_id, 'admin', auth.uid(), 'COMPETITION_STATUS_' || upper(p_status),
    jsonb_build_object('status', p_status)
  );

  RETURN jsonb_build_object('ok', true, 'status', p_status);
END;
$$;

-- 9. ADMIN: Record Score Atomically (Positive, Negative, Bonus, Manual Adjustment)
CREATE OR REPLACE FUNCTION public.admin_record_score(
  p_competition_id uuid,
  p_round_id uuid,
  p_question_id uuid,
  p_team_id uuid,
  p_transaction_type text,
  p_amount integer,
  p_reason text DEFAULT NULL,
  p_mark_question_answered boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_points_delta integer := 0;
  v_bonus_delta integer := 0;
  v_penalty_delta integer := 0;
  v_signed_amount integer := p_amount;
  v_team_name text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  IF p_transaction_type NOT IN ('positive', 'negative', 'bonus', 'manual_adjustment') THEN
    RAISE EXCEPTION 'Invalid transaction type: %', p_transaction_type;
  END IF;

  SELECT name INTO v_team_name FROM public.teams WHERE id = p_team_id AND competition_id = p_competition_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team not found in competition';
  END IF;

  IF p_transaction_type = 'positive' THEN
    v_points_delta := ABS(p_amount);
    v_signed_amount := ABS(p_amount);
  ELSIF p_transaction_type = 'bonus' THEN
    v_bonus_delta := ABS(p_amount);
    v_signed_amount := ABS(p_amount);
  ELSIF p_transaction_type = 'negative' THEN
    v_penalty_delta := ABS(p_amount);
    v_signed_amount := -ABS(p_amount);
  ELSE
    -- manual_adjustment can be positive or negative
    v_points_delta := p_amount;
    v_signed_amount := p_amount;
  END IF;

  INSERT INTO public.score_transactions (
    competition_id, round_id, question_id, team_id, transaction_type, amount, reason, created_by
  )
  VALUES (
    p_competition_id, p_round_id, p_question_id, p_team_id, p_transaction_type, v_signed_amount, p_reason, auth.uid()
  );

  INSERT INTO public.scores (
    competition_id, round_id, team_id, points, bonus_points, penalty_points, updated_at
  )
  VALUES (
    p_competition_id, p_round_id, p_team_id, v_points_delta, v_bonus_delta, v_penalty_delta, now()
  )
  ON CONFLICT (competition_id, round_id, team_id)
  DO UPDATE SET
    points = public.scores.points + EXCLUDED.points,
    bonus_points = public.scores.bonus_points + EXCLUDED.bonus_points,
    penalty_points = public.scores.penalty_points + EXCLUDED.penalty_points,
    updated_at = now();

  IF p_mark_question_answered AND p_question_id IS NOT NULL THEN
    UPDATE public.questions SET status = 'answered' WHERE id = p_question_id;
  END IF;

  INSERT INTO public.activity_logs (competition_id, actor_type, actor_id, actor_name, action, details)
  VALUES (
    p_competition_id, 'admin', auth.uid(), v_team_name, 'SCORE_' || upper(p_transaction_type),
    jsonb_build_object('team_id', p_team_id, 'round_id', p_round_id, 'amount', v_signed_amount, 'reason', p_reason)
  );

  RETURN jsonb_build_object('ok', true, 'signed_amount', v_signed_amount);
END;
$$;

-- 10. ADMIN: Release / Revoke Team Device Session (Spare device reassignment)
CREATE OR REPLACE FUNCTION public.admin_revoke_team_session(
  p_team_id uuid,
  p_allow_reassignment boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_team public.teams%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_team FROM public.teams WHERE id = p_team_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team not found';
  END IF;

  UPDATE public.team_sessions
  SET status = 'revoked', revoked_at = now()
  WHERE team_id = p_team_id AND status = 'active';

  UPDATE public.teams
  SET allow_reassignment = p_allow_reassignment
  WHERE id = p_team_id;

  INSERT INTO public.activity_logs (competition_id, actor_type, actor_id, actor_name, action, details)
  VALUES (
    v_team.competition_id, 'admin', auth.uid(), v_team.name, 'DEVICE_LOCK_RELEASED',
    jsonb_build_object('team_id', p_team_id, 'allow_reassignment', p_allow_reassignment)
  );

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- Permissions for anonymous & authenticated RPC calls
GRANT EXECUTE ON FUNCTION public.admin_bootstrap_self(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.team_login_with_pin(text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_get_state(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_logout(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_buzz(text, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_start_question(uuid, uuid, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_buzzer_state(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_competition_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_record_score(uuid, uuid, uuid, uuid, text, integer, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_team_session(uuid, boolean) TO authenticated;
