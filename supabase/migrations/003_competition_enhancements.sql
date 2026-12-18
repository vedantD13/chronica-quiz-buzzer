-- ============================================================================
-- History Quiz Competition - Digital Buzzer Application
-- Migration 003: Rebound Lockout, Timer Freeze, Auto-Lock, PIN Rate Limiting,
--                and Multi-Admin Management RPCs
-- ============================================================================

-- 1. Competition enhancements
ALTER TABLE public.competitions
  ADD COLUMN IF NOT EXISTS excluded_team_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS remaining_seconds_on_pause integer,
  ADD COLUMN IF NOT EXISTS auto_lock_on_timeout boolean NOT NULL DEFAULT false;

-- 2. Rate-limiting table for failed Team PIN logins
CREATE TABLE IF NOT EXISTS public.team_login_attempts (
  attempt_key text PRIMARY KEY,
  failed_count integer NOT NULL DEFAULT 0,
  first_failed_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz
);

ALTER TABLE public.team_login_attempts ENABLE ROW LEVEL SECURITY;
-- Only accessed via SECURITY DEFINER RPCs; no public/anon policies needed.

-- 3. Update team_login_with_pin with brute-force rate limiting & built-in token gen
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
  v_attempt public.team_login_attempts%ROWTYPE;
  v_attempt_key text := COALESCE(NULLIF(trim(p_device_fingerprint), ''), 'unknown') || ':' || lower(trim(COALESCE(p_team_name, '')));
  v_new_token text;
  v_session_id uuid;
BEGIN
  -- Check rate limit (max 8 failed attempts per 5 minutes)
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

  SELECT t.* INTO v_team
  FROM public.teams t
  JOIN public.competitions c ON c.id = t.competition_id
  WHERE t.normalized_name = lower(trim(p_team_name))
    AND t.pin_code = trim(p_pin_code)
    AND c.status <> 'completed'
  ORDER BY (c.status = 'active') DESC, c.created_at DESC
  LIMIT 1;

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
      'message', 'Team name or 6-digit PIN is incorrect, or competition has ended.'
    );
  END IF;

  -- Clear rate limit record on valid credentials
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

-- 4. Update team_get_state to return rebound exclusions, paused remaining seconds, and server_time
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
      'status', v_comp.status,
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
    'question', v_question,
    'has_buzzed_this_epoch', v_has_buzzed
  );
END;
$$;

-- 5. Update submit_buzz to enforce rebound lockout (`excluded_team_ids`)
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

  UPDATE public.team_sessions SET last_seen_at = clock_timestamp() WHERE id = v_session.id;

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

-- 6. Update admin_start_question to clear excluded_team_ids and paused timer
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
      remaining_seconds_on_pause = NULL,
      excluded_team_ids = '{}'::uuid[],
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

-- 7. Update admin_set_buzzer_state with reset_exclude_winner, timeout_lock, and timer freeze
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
  v_remaining integer;
  v_next_excluded uuid[];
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
  ELSIF p_action = 'lock' OR p_action = 'timeout_lock' THEN
    UPDATE public.competitions
    SET buzzer_state = 'locked', updated_at = v_now
    WHERE id = p_competition_id;
  ELSIF p_action = 'reset' THEN
    UPDATE public.competitions
    SET status = 'active',
        buzzer_state = 'open',
        buzz_epoch = buzz_epoch + 1,
        buzzer_opened_at = v_now,
        excluded_team_ids = '{}'::uuid[],
        winning_team_id = NULL,
        winning_buzz_id = NULL,
        updated_at = v_now
    WHERE id = p_competition_id;
  ELSIF p_action = 'reset_exclude_winner' THEN
    v_next_excluded := COALESCE(v_comp.excluded_team_ids, '{}'::uuid[]);
    IF v_comp.winning_team_id IS NOT NULL AND NOT (v_comp.winning_team_id = ANY(v_next_excluded)) THEN
      v_next_excluded := array_append(v_next_excluded, v_comp.winning_team_id);
    END IF;

    UPDATE public.competitions
    SET status = 'active',
        buzzer_state = 'open',
        buzz_epoch = buzz_epoch + 1,
        buzzer_opened_at = v_now,
        excluded_team_ids = v_next_excluded,
        winning_team_id = NULL,
        winning_buzz_id = NULL,
        updated_at = v_now
    WHERE id = p_competition_id;
  ELSIF p_action = 'pause' THEN
    v_remaining := CASE
      WHEN v_comp.question_started_at IS NOT NULL THEN
        GREATEST(0, v_comp.question_timer_seconds - floor(EXTRACT(EPOCH FROM (v_now - v_comp.question_started_at)))::integer)
      ELSE v_comp.question_timer_seconds
    END;

    UPDATE public.competitions
    SET status = 'paused',
        buzzer_state = 'paused',
        remaining_seconds_on_pause = v_remaining,
        updated_at = v_now
    WHERE id = p_competition_id;
  ELSIF p_action = 'resume' THEN
    UPDATE public.competitions
    SET status = 'active',
        buzzer_state = CASE WHEN winning_team_id IS NOT NULL THEN 'locked' ELSE 'open' END,
        question_timer_seconds = COALESCE(remaining_seconds_on_pause, question_timer_seconds),
        question_started_at = CASE WHEN active_question_id IS NOT NULL THEN v_now ELSE question_started_at END,
        remaining_seconds_on_pause = NULL,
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

-- 8. Toggle auto_lock_on_timeout setting
CREATE OR REPLACE FUNCTION public.admin_set_auto_lock(
  p_competition_id uuid,
  p_auto_lock boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.competitions
  SET auto_lock_on_timeout = COALESCE(p_auto_lock, false),
      updated_at = clock_timestamp()
  WHERE id = p_competition_id;

  RETURN jsonb_build_object('ok', true, 'auto_lock_on_timeout', COALESCE(p_auto_lock, false));
END;
$$;

-- 9. Multi-Admin Management (Super Admin only)
CREATE OR REPLACE FUNCTION public.admin_add_co_admin(
  p_email text,
  p_full_name text,
  p_role text DEFAULT 'quizmaster'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_role text;
  v_target_uid uuid;
BEGIN
  SELECT role INTO v_caller_role FROM public.admins WHERE id = auth.uid();
  IF v_caller_role IS NULL OR v_caller_role <> 'super_admin' THEN
    RAISE EXCEPTION 'Only a super_admin can add or update administrators.' USING ERRCODE = '42501';
  END IF;

  IF p_role NOT IN ('super_admin', 'quizmaster', 'scorer') THEN
    RAISE EXCEPTION 'Invalid admin role: %', p_role;
  END IF;

  SELECT id INTO v_target_uid
  FROM auth.users
  WHERE lower(email) = lower(trim(p_email))
  LIMIT 1;

  IF v_target_uid IS NULL THEN
    RAISE EXCEPTION 'No Supabase Auth user found for %. Create or sign up that user in Supabase Auth first.', trim(p_email);
  END IF;

  INSERT INTO public.admins (id, email, full_name, role)
  VALUES (v_target_uid, lower(trim(p_email)), COALESCE(NULLIF(trim(p_full_name), ''), 'Quizmaster'), p_role)
  ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    role = EXCLUDED.role;

  INSERT INTO public.activity_logs (actor_type, actor_id, actor_name, action, details)
  VALUES ('admin', auth.uid(), p_email, 'ADMIN_ADDED_OR_UPDATED', jsonb_build_object('role', p_role));

  RETURN jsonb_build_object('ok', true, 'id', v_target_uid);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_remove_co_admin(p_admin_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_role text;
BEGIN
  SELECT role INTO v_caller_role FROM public.admins WHERE id = auth.uid();
  IF v_caller_role IS NULL OR v_caller_role <> 'super_admin' THEN
    RAISE EXCEPTION 'Only a super_admin can remove administrators.' USING ERRCODE = '42501';
  END IF;

  IF p_admin_id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot remove your own administrator account.';
  END IF;

  DELETE FROM public.admins WHERE id = p_admin_id;

  INSERT INTO public.activity_logs (actor_type, actor_id, action, details)
  VALUES ('admin', auth.uid(), 'ADMIN_REMOVED', jsonb_build_object('removed_admin_id', p_admin_id));

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_set_auto_lock(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_add_co_admin(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_co_admin(uuid) TO authenticated;
