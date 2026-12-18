-- ============================================================================
-- History Quiz Competition - Digital Buzzer Application
-- Migration 004: Competition Rules Display for Players
-- ============================================================================

ALTER TABLE public.competitions
  ADD COLUMN IF NOT EXISTS rules_text text;

-- Update team_get_state to include competition.rules_text and rounds_summary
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
  v_rounds_summary jsonb := '[]'::jsonb;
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

-- Lightweight server clock endpoint for timer synchronization across presenter & stage clients
CREATE OR REPLACE FUNCTION public.get_server_time()
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT clock_timestamp();
$$;

GRANT EXECUTE ON FUNCTION public.get_server_time() TO anon, authenticated;
