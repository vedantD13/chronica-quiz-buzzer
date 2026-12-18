-- ============================================================================
-- History Quiz Competition - Digital Buzzer Application
-- Migration 001: Core Schema, Indexes, Views, and Row Level Security (RLS)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. ADMINS
CREATE TABLE IF NOT EXISTS public.admins (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  role text NOT NULL DEFAULT 'quizmaster' CHECK (role IN ('super_admin', 'quizmaster', 'scorer')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. COMPETITIONS
CREATE TABLE IF NOT EXISTS public.competitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'completed')),
  active_round_id uuid,
  active_question_id uuid,
  buzzer_state text NOT NULL DEFAULT 'waiting' CHECK (buzzer_state IN ('waiting', 'open', 'locked', 'paused')),
  buzz_epoch integer NOT NULL DEFAULT 1,
  buzzer_opened_at timestamptz,
  question_timer_seconds integer NOT NULL DEFAULT 30 CHECK (question_timer_seconds >= 5 AND question_timer_seconds <= 600),
  question_started_at timestamptz,
  winning_team_id uuid,
  winning_buzz_id uuid,
  created_by uuid REFERENCES public.admins(id) ON DELETE SET NULL,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. ROUNDS
CREATE TABLE IF NOT EXISTS public.rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  round_number integer NOT NULL CHECK (round_number > 0),
  title text NOT NULL,
  description text,
  default_points integer NOT NULL DEFAULT 10,
  negative_points integer NOT NULL DEFAULT 0 CHECK (negative_points >= 0),
  bonus_points integer NOT NULL DEFAULT 5 CHECK (bonus_points >= 0),
  time_limit_seconds integer NOT NULL DEFAULT 30 CHECK (time_limit_seconds >= 5 AND time_limit_seconds <= 600),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (competition_id, round_number)
);

-- 4. QUESTIONS
CREATE TABLE IF NOT EXISTS public.questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  round_id uuid NOT NULL REFERENCES public.rounds(id) ON DELETE CASCADE,
  question_number integer NOT NULL CHECK (question_number > 0),
  prompt text NOT NULL,
  answer text NOT NULL,
  historical_era text,
  points integer NOT NULL DEFAULT 10,
  negative_points integer NOT NULL DEFAULT 0 CHECK (negative_points >= 0),
  bonus_points integer NOT NULL DEFAULT 5 CHECK (bonus_points >= 0),
  time_limit_seconds integer NOT NULL DEFAULT 30 CHECK (time_limit_seconds >= 5 AND time_limit_seconds <= 600),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'answered', 'skipped')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (round_id, question_number)
);

-- 5. TEAMS
CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  name text NOT NULL,
  normalized_name text GENERATED ALWAYS AS (lower(trim(name))) STORED,
  institution text,
  pin_code char(6) NOT NULL CHECK (pin_code ~ '^[0-9]{6}$'),
  is_active boolean NOT NULL DEFAULT true,
  allow_reassignment boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (competition_id, normalized_name),
  UNIQUE (competition_id, pin_code)
);

-- 6. TEAM SESSIONS (Strict single active device per team)
CREATE TABLE IF NOT EXISTS public.team_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  session_token text NOT NULL UNIQUE,
  device_fingerprint text NOT NULL,
  device_label text,
  user_agent text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disconnected', 'revoked')),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  connected_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_session_per_team
  ON public.team_sessions (team_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_team_sessions_competition
  ON public.team_sessions (competition_id, status, last_seen_at DESC);

-- 7. BUZZER EVENTS (Atomic server-ordered log)
CREATE TABLE IF NOT EXISTS public.buzzer_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  round_id uuid REFERENCES public.rounds(id) ON DELETE SET NULL,
  question_id uuid NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.team_sessions(id) ON DELETE SET NULL,
  buzz_epoch integer NOT NULL DEFAULT 1,
  is_winner boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN ('won', 'locked_out', 'duplicate', 'rejected_closed')),
  server_received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  response_ms integer
);

-- Guarantees at most ONE winning buzzer per (question, buzz_epoch)
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_winner_per_question_epoch
  ON public.buzzer_events (question_id, buzz_epoch)
  WHERE is_winner = true;

-- Guarantees at most ONE recorded valid press per team per (question, buzz_epoch)
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_valid_press_per_team_epoch
  ON public.buzzer_events (question_id, buzz_epoch, team_id)
  WHERE status IN ('won', 'locked_out');

CREATE INDEX IF NOT EXISTS idx_buzzer_events_comp_time
  ON public.buzzer_events (competition_id, server_received_at DESC);

-- 8. SCORES (Round-wise aggregated team totals)
CREATE TABLE IF NOT EXISTS public.scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  round_id uuid NOT NULL REFERENCES public.rounds(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  points integer NOT NULL DEFAULT 0,
  bonus_points integer NOT NULL DEFAULT 0,
  penalty_points integer NOT NULL DEFAULT 0,
  total_points integer GENERATED ALWAYS AS (points + bonus_points - penalty_points) STORED,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (competition_id, round_id, team_id)
);

CREATE INDEX IF NOT EXISTS idx_scores_competition
  ON public.scores (competition_id, round_id);

-- 9. SCORE TRANSACTIONS (Immutable scoring ledger)
CREATE TABLE IF NOT EXISTS public.score_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  round_id uuid NOT NULL REFERENCES public.rounds(id) ON DELETE CASCADE,
  question_id uuid REFERENCES public.questions(id) ON DELETE SET NULL,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  transaction_type text NOT NULL CHECK (transaction_type IN ('positive', 'negative', 'bonus', 'manual_adjustment')),
  amount integer NOT NULL,
  reason text,
  created_by uuid REFERENCES public.admins(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_score_transactions_comp
  ON public.score_transactions (competition_id, created_at DESC);

-- 10. ACTIVITY LOGS
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid REFERENCES public.competitions(id) ON DELETE CASCADE,
  actor_type text NOT NULL CHECK (actor_type IN ('admin', 'team', 'system')),
  actor_id uuid,
  actor_name text,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_comp_time
  ON public.activity_logs (competition_id, created_at DESC);

-- Deferred FKs on competitions for active references
ALTER TABLE public.competitions
  DROP CONSTRAINT IF EXISTS fk_comp_active_round,
  DROP CONSTRAINT IF EXISTS fk_comp_active_question,
  DROP CONSTRAINT IF EXISTS fk_comp_winning_team,
  DROP CONSTRAINT IF EXISTS fk_comp_winning_buzz;

ALTER TABLE public.competitions
  ADD CONSTRAINT fk_comp_active_round FOREIGN KEY (active_round_id) REFERENCES public.rounds(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_comp_active_question FOREIGN KEY (active_question_id) REFERENCES public.questions(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_comp_winning_team FOREIGN KEY (winning_team_id) REFERENCES public.teams(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_comp_winning_buzz FOREIGN KEY (winning_buzz_id) REFERENCES public.buzzer_events(id) ON DELETE SET NULL;

-- ============================================================================
-- SAFE PUBLIC VIEWS (Never expose team PINs or unrevealed question answers)
-- ============================================================================

CREATE OR REPLACE VIEW public.public_teams AS
SELECT
  id,
  competition_id,
  name,
  institution,
  is_active,
  allow_reassignment,
  created_at
FROM public.teams;

CREATE OR REPLACE VIEW public.public_questions AS
SELECT
  id,
  competition_id,
  round_id,
  question_number,
  prompt,
  historical_era,
  points,
  negative_points,
  bonus_points,
  time_limit_seconds,
  status,
  created_at
FROM public.questions;

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Least-privilege table grants (RLS policies further restrict row access)
GRANT SELECT ON public.competitions, public.rounds, public.buzzer_events, public.scores TO anon, authenticated;
GRANT SELECT ON public.public_teams, public.public_questions TO anon, authenticated;

GRANT SELECT ON public.admins TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.competitions,
  public.rounds,
  public.questions,
  public.teams,
  public.team_sessions,
  public.buzzer_events,
  public.scores,
  public.score_transactions,
  public.activity_logs
TO authenticated;

-- ============================================================================
-- ADMIN HELPER & ROW LEVEL SECURITY (RLS)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admins WHERE id = auth.uid()
  );
$$;

ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.competitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buzzer_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- Admins table
DROP POLICY IF EXISTS "Admins read own or all admins" ON public.admins;
CREATE POLICY "Admins read own or all admins"
  ON public.admins FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());

-- Competitions: public read for live scoreboard/buzzer, admin full control
DROP POLICY IF EXISTS "Public read competitions" ON public.competitions;
CREATE POLICY "Public read competitions"
  ON public.competitions FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins manage competitions" ON public.competitions;
CREATE POLICY "Admins manage competitions"
  ON public.competitions FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Rounds: public read, admin write
DROP POLICY IF EXISTS "Public read rounds" ON public.rounds;
CREATE POLICY "Public read rounds"
  ON public.rounds FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins manage rounds" ON public.rounds;
CREATE POLICY "Admins manage rounds"
  ON public.rounds FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Questions: ONLY admins can read/write raw questions (contains answers)
DROP POLICY IF EXISTS "Admins manage questions" ON public.questions;
CREATE POLICY "Admins manage questions"
  ON public.questions FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Teams: ONLY admins can read/write raw teams (contains 6-digit PINs)
DROP POLICY IF EXISTS "Admins manage teams" ON public.teams;
CREATE POLICY "Admins manage teams"
  ON public.teams FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Team sessions: ONLY admins can inspect directly (teams use SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS "Admins manage team sessions" ON public.team_sessions;
CREATE POLICY "Admins manage team sessions"
  ON public.team_sessions FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Buzzer events: public read for live feed, admin manage
DROP POLICY IF EXISTS "Public read buzzer events" ON public.buzzer_events;
CREATE POLICY "Public read buzzer events"
  ON public.buzzer_events FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins manage buzzer events" ON public.buzzer_events;
CREATE POLICY "Admins manage buzzer events"
  ON public.buzzer_events FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Scores: public read for live leaderboard, admin manage
DROP POLICY IF EXISTS "Public read scores" ON public.scores;
CREATE POLICY "Public read scores"
  ON public.scores FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins manage scores" ON public.scores;
CREATE POLICY "Admins manage scores"
  ON public.scores FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Score transactions: admin only audit ledger
DROP POLICY IF EXISTS "Admins read and write score transactions" ON public.score_transactions;
CREATE POLICY "Admins read and write score transactions"
  ON public.score_transactions FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Activity logs: admin only
DROP POLICY IF EXISTS "Admins read and write activity logs" ON public.activity_logs;
CREATE POLICY "Admins read and write activity logs"
  ON public.activity_logs FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ============================================================================
-- SUPABASE REALTIME PUBLICATION
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE
      public.competitions,
      public.rounds,
      public.scores,
      public.buzzer_events,
      public.team_sessions;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
