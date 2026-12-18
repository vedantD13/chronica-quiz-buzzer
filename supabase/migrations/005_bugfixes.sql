-- ============================================================================
-- History Quiz Competition - Digital Buzzer Application
-- Migration 005: Fix pause/resume timer preservation in admin_set_competition_status
-- ============================================================================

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
  v_comp public.competitions%ROWTYPE;
  v_now timestamptz := clock_timestamp();
  v_remaining integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('draft', 'active', 'paused', 'completed') THEN
    RAISE EXCEPTION 'Invalid competition status: %', p_status;
  END IF;

  SELECT * INTO v_comp FROM public.competitions WHERE id = p_competition_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Competition not found';
  END IF;

  IF p_status = 'paused' THEN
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
  ELSIF p_status = 'active' AND v_comp.status = 'paused' THEN
    UPDATE public.competitions
    SET status = 'active',
        buzzer_state = CASE
          WHEN v_comp.winning_team_id IS NOT NULL THEN 'locked'
          WHEN v_comp.active_question_id IS NOT NULL THEN 'open'
          ELSE 'waiting'
        END,
        question_timer_seconds = COALESCE(v_comp.remaining_seconds_on_pause, v_comp.question_timer_seconds),
        question_started_at = CASE WHEN v_comp.active_question_id IS NOT NULL THEN v_now ELSE v_comp.question_started_at END,
        remaining_seconds_on_pause = NULL,
        updated_at = v_now
    WHERE id = p_competition_id;
  ELSE
    UPDATE public.competitions
    SET status = p_status,
        started_at = CASE WHEN p_status = 'active' AND started_at IS NULL THEN v_now ELSE started_at END,
        ended_at = CASE WHEN p_status = 'completed' THEN v_now ELSE ended_at END,
        buzzer_state = CASE
          WHEN p_status = 'completed' THEN 'locked'
          ELSE buzzer_state
        END,
        updated_at = v_now
    WHERE id = p_competition_id;
  END IF;

  INSERT INTO public.activity_logs (competition_id, actor_type, actor_id, action, details)
  VALUES (
    p_competition_id, 'admin', auth.uid(), 'COMPETITION_STATUS_' || upper(p_status),
    jsonb_build_object('status', p_status)
  );

  RETURN jsonb_build_object('ok', true, 'status', p_status);
END;
$$;
