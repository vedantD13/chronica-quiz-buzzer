import { assertSupabase } from '../lib/supabase';

// ============================================================================
// COMPETITIONS
// ============================================================================

export async function fetchCompetitions() {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('competitions')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function fetchActiveOrLatestCompetition() {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('competitions')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  if (!data || data.length === 0) return null;
  return (
    data.find((c) => c.status === 'active') ||
    data.find((c) => c.status === 'paused') ||
    data[0]
  );
}

export async function createCompetition({
  title,
  description,
  questionTimerSeconds = 30,
  rulesText = null,
}) {
  const sb = assertSupabase();
  const {
    data: { user },
  } = await sb.auth.getUser();

  const { data, error } = await sb
    .from('competitions')
    .insert({
      title: title.trim(),
      description: description?.trim() || null,
      question_timer_seconds: Number(questionTimerSeconds) || 30,
      ...(rulesText?.trim() ? { rules_text: rulesText.trim() } : {}),
      created_by: user?.id || null,
    })
    .select()
    .single();
  if (error) throw error;

  await logAdminActivity(data.id, 'COMPETITION_CREATED', { title: data.title });
  return data;
}

export async function updateCompetitionRules(competitionId, rulesText) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('competitions')
    .update({
      rules_text: rulesText?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', competitionId)
    .select()
    .single();
  if (error) throw error;

  await logAdminActivity(competitionId, 'COMPETITION_RULES_UPDATED', {});
  return data;
}

export async function rotateJoinCode(competitionId) {
  const sb = assertSupabase();
  const { data, error } = await sb.rpc('admin_rotate_join_code', {
    p_competition_id: competitionId,
  });
  if (error) throw error;
  return data;
}

export async function resolveJoinCode(joinCode) {
  const sb = assertSupabase();
  const { data, error } = await sb.rpc('resolve_join_code', {
    p_join_code: joinCode?.trim() || '',
  });
  if (error) throw error;
  return data;
}

export async function setCompetitionStatus(competitionId, status) {
  const sb = assertSupabase();
  const { data, error } = await sb.rpc('admin_set_competition_status', {
    p_competition_id: competitionId,
    p_status: status,
  });
  if (error) throw error;
  return data;
}

export async function deleteCompetition(competitionId) {
  const sb = assertSupabase();
  const { error } = await sb.from('competitions').delete().eq('id', competitionId);
  if (error) throw error;
}

// ============================================================================
// TEAMS & DEVICE SESSIONS
// ============================================================================

export async function fetchAdminTeams(competitionId) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('teams')
    .select('*')
    .eq('competition_id', competitionId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function fetchPublicTeams(competitionId) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('public_teams')
    .select('*')
    .eq('competition_id', competitionId)
    .order('name', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function fetchTeamSessions(competitionId) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('team_sessions')
    .select('*')
    .eq('competition_id', competitionId)
    .order('connected_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function createTeam({ competitionId, name, institution, pinCode }) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('teams')
    .insert({
      competition_id: competitionId,
      name: name.trim(),
      institution: institution?.trim() || null,
      pin_code: pinCode.trim(),
    })
    .select()
    .single();
  if (error) throw error;

  await logAdminActivity(competitionId, 'TEAM_REGISTERED', {
    team_id: data.id,
    team_name: data.name,
  });
  return data;
}

export async function updateTeam(teamId, updates) {
  const sb = assertSupabase();
  const payload = {};
  if (updates.name !== undefined) payload.name = updates.name.trim();
  if (updates.institution !== undefined)
    payload.institution = updates.institution?.trim() || null;
  if (updates.pin_code !== undefined) payload.pin_code = updates.pin_code.trim();
  if (updates.is_active !== undefined) payload.is_active = Boolean(updates.is_active);

  const { data, error } = await sb
    .from('teams')
    .update(payload)
    .eq('id', teamId)
    .select()
    .single();
  if (error) throw error;

  await logAdminActivity(data.competition_id, 'TEAM_UPDATED', {
    team_id: data.id,
    team_name: data.name,
  });
  return data;
}

export async function deleteTeam(teamId, competitionId, teamName) {
  const sb = assertSupabase();
  const { error } = await sb.from('teams').delete().eq('id', teamId);
  if (error) throw error;
  await logAdminActivity(competitionId, 'TEAM_DELETED', { team_id: teamId, team_name: teamName });
}

export async function revokeTeamSession(teamId, allowReassignment = true) {
  const sb = assertSupabase();
  const { data, error } = await sb.rpc('admin_revoke_team_session', {
    p_team_id: teamId,
    p_allow_reassignment: allowReassignment,
  });
  if (error) throw error;
  return data;
}

// ============================================================================
// ROUNDS & QUESTIONS
// ============================================================================

export async function fetchRounds(competitionId) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('rounds')
    .select('*')
    .eq('competition_id', competitionId)
    .order('round_number', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function createRound(payload) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('rounds')
    .insert({
      competition_id: payload.competitionId,
      round_number: Number(payload.roundNumber),
      title: payload.title.trim(),
      description: payload.description?.trim() || null,
      default_points: Number(payload.defaultPoints ?? 10),
      negative_points: Number(payload.negativePoints ?? 0),
      bonus_points: Number(payload.bonusPoints ?? 5),
      time_limit_seconds: Number(payload.timeLimitSeconds ?? 30),
    })
    .select()
    .single();
  if (error) throw error;
  await logAdminActivity(payload.competitionId, 'ROUND_CREATED', {
    round_id: data.id,
    title: data.title,
  });
  return data;
}

export async function updateRound(roundId, payload) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('rounds')
    .update({
      round_number: Number(payload.roundNumber),
      title: payload.title.trim(),
      description: payload.description?.trim() || null,
      default_points: Number(payload.defaultPoints ?? 10),
      negative_points: Number(payload.negativePoints ?? 0),
      bonus_points: Number(payload.bonusPoints ?? 5),
      time_limit_seconds: Number(payload.timeLimitSeconds ?? 30),
      status: payload.status,
    })
    .eq('id', roundId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteRound(roundId) {
  const sb = assertSupabase();
  const { error } = await sb.from('rounds').delete().eq('id', roundId);
  if (error) throw error;
}

export async function fetchQuestions(competitionId) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('questions')
    .select('*')
    .eq('competition_id', competitionId)
    .order('question_number', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function createQuestion(payload) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('questions')
    .insert({
      competition_id: payload.competitionId,
      round_id: payload.roundId,
      question_number: Number(payload.questionNumber),
      prompt: payload.prompt.trim(),
      answer: payload.answer.trim(),
      historical_era: payload.historicalEra?.trim() || null,
      points: Number(payload.points ?? 10),
      negative_points: Number(payload.negativePoints ?? 0),
      bonus_points: Number(payload.bonusPoints ?? 5),
      time_limit_seconds: Number(payload.timeLimitSeconds ?? 30),
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateQuestion(questionId, payload) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('questions')
    .update({
      question_number: Number(payload.questionNumber),
      prompt: payload.prompt.trim(),
      answer: payload.answer.trim(),
      historical_era: payload.historicalEra?.trim() || null,
      points: Number(payload.points ?? 10),
      negative_points: Number(payload.negativePoints ?? 0),
      bonus_points: Number(payload.bonusPoints ?? 5),
      time_limit_seconds: Number(payload.timeLimitSeconds ?? 30),
      status: payload.status,
    })
    .eq('id', questionId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteQuestion(questionId) {
  const sb = assertSupabase();
  const { error } = await sb.from('questions').delete().eq('id', questionId);
  if (error) throw error;
}

export async function bulkCreateQuestions({ competitionId, roundId, startNumber, items }) {
  const sb = assertSupabase();
  const rows = items.map((item, idx) => ({
    competition_id: competitionId,
    round_id: roundId,
    question_number: startNumber + idx,
    prompt: item.prompt,
    answer: item.answer,
    historical_era: item.historicalEra || null,
    points: Number(item.points ?? 10),
    negative_points: Number(item.negativePoints ?? 0),
    bonus_points: Number(item.bonusPoints ?? 5),
    time_limit_seconds: Number(item.timeLimitSeconds ?? 30),
  }));

  const { data, error } = await sb.from('questions').insert(rows).select();
  if (error) throw error;
  await logAdminActivity(competitionId, 'QUESTIONS_BULK_IMPORTED', {
    round_id: roundId,
    count: rows.length,
  });
  return data || [];
}

export async function swapQuestionNumbers(questionA, questionB) {
  const sb = assertSupabase();
  const tempNumber = 1000000 + Number(questionA.question_number);
  const { error: e1 } = await sb
    .from('questions')
    .update({ question_number: tempNumber })
    .eq('id', questionA.id);
  if (e1) throw e1;

  const { error: e2 } = await sb
    .from('questions')
    .update({ question_number: questionA.question_number })
    .eq('id', questionB.id);
  if (e2) throw e2;

  const { error: e3 } = await sb
    .from('questions')
    .update({ question_number: questionB.question_number })
    .eq('id', questionA.id);
  if (e3) throw e3;
}

export async function fetchPublicQuestions(competitionId) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('public_questions')
    .select('*')
    .eq('competition_id', competitionId)
    .order('question_number', { ascending: true });
  if (error) throw error;
  return data || [];
}

// ============================================================================
// QUIZMASTER BUZZER & SCORING CONTROLS
// ============================================================================

export async function startQuestion({ competitionId, roundId, questionId, openBuzzer = true }) {
  const sb = assertSupabase();
  const { data, error } = await sb.rpc('admin_start_question', {
    p_competition_id: competitionId,
    p_round_id: roundId,
    p_question_id: questionId,
    p_open_buzzer: openBuzzer,
  });
  if (error) throw error;
  return data;
}

export async function controlBuzzer(competitionId, action) {
  const sb = assertSupabase();
  const { data, error } = await sb.rpc('admin_set_buzzer_state', {
    p_competition_id: competitionId,
    p_action: action,
  });
  if (error) throw error;
  return data;
}

export async function setAutoLock(competitionId, autoLock) {
  const sb = assertSupabase();
  const { data, error } = await sb.rpc('admin_set_auto_lock', {
    p_competition_id: competitionId,
    p_auto_lock: Boolean(autoLock),
  });
  if (error) throw error;
  return data;
}

// ============================================================================
// MULTI-ADMIN MANAGEMENT
// ============================================================================

export async function fetchAdmins() {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('admins')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function addCoAdmin({ email, fullName, role }) {
  const sb = assertSupabase();
  const { data, error } = await sb.rpc('admin_add_co_admin', {
    p_email: email,
    p_full_name: fullName,
    p_role: role,
  });
  if (error) throw error;
  return data;
}

export async function removeCoAdmin(adminId) {
  const sb = assertSupabase();
  const { data, error } = await sb.rpc('admin_remove_co_admin', {
    p_admin_id: adminId,
  });
  if (error) throw error;
  return data;
}

export async function recordScore({
  competitionId,
  roundId,
  questionId = null,
  teamId,
  transactionType,
  amount,
  reason = null,
  markQuestionAnswered = false,
}) {
  const sb = assertSupabase();
  const { data, error } = await sb.rpc('admin_record_score', {
    p_competition_id: competitionId,
    p_round_id: roundId,
    p_question_id: questionId,
    p_team_id: teamId,
    p_transaction_type: transactionType,
    p_amount: Number(amount),
    p_reason: reason?.trim() || null,
    p_mark_question_answered: Boolean(markQuestionAnswered),
  });
  if (error) throw error;
  return data;
}

// ============================================================================
// SCORES, BUZZER EVENTS & LOGS
// ============================================================================

export async function fetchScores(competitionId) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('scores')
    .select('*')
    .eq('competition_id', competitionId);
  if (error) throw error;
  return data || [];
}

export async function fetchScoreTransactions(competitionId, limit = 100) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('score_transactions')
    .select('*')
    .eq('competition_id', competitionId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

export async function fetchBuzzerEvents(competitionId, limit = 50) {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('buzzer_events')
    .select('*')
    .eq('competition_id', competitionId)
    .order('server_received_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

export async function fetchActivityLogs(competitionId = null, limit = 150) {
  const sb = assertSupabase();
  let query = sb
    .from('activity_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (competitionId) {
    query = query.eq('competition_id', competitionId);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function logAdminActivity(competitionId, action, details = {}) {
  const sb = assertSupabase();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return;
  await sb.from('activity_logs').insert({
    competition_id: competitionId || null,
    actor_type: 'admin',
    actor_id: user.id,
    actor_name: user.email,
    action,
    details,
  });
}

// ============================================================================
// TEAM BUZZER CLIENT RPCs & LOW-LATENCY BROADCAST
// ============================================================================

export function getRoomBroadcastTopic(competitionId) {
  return `live-room-${competitionId}`;
}

function isTransientNetworkError(err) {
  if (!err) return false;
  const msg = String(err.message || err).toLowerCase();
  const status = Number(err.status || 0);
  if (status >= 500 || status === 429 || status === 408) return true;
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('network request failed') ||
    msg.includes('timeout') ||
    msg.includes('aborted')
  );
}

function isRpcSignatureMismatch(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return code === 'PGRST202' || msg.includes('could not find the function');
}

export async function teamLoginWithPin({
  teamName,
  pinCode,
  deviceFingerprint,
  deviceLabel,
  userAgent,
  joinCode,
}) {
  const sb = assertSupabase();
  const cleanCode = joinCode?.trim();
  const payload = {
    p_team_name: teamName,
    p_pin_code: pinCode,
    p_device_fingerprint: deviceFingerprint,
    p_device_label: deviceLabel,
    p_user_agent: userAgent,
    ...(cleanCode ? { p_join_code: cleanCode } : {}),
  };

  const { data, error } = await sb.rpc('team_login_with_pin', payload);
  if (error && cleanCode && isRpcSignatureMismatch(error)) {
    throw new Error(
      'Database migration 006 is required for Join Code verification. Run 006_latency_fairness_and_unique_join.sql in Supabase.'
    );
  }
  if (error) throw error;
  return data;
}

export async function teamGetState(sessionToken, deviceFingerprint, lastPingMs = null) {
  const sb = assertSupabase();
  const hasPing = Number.isFinite(lastPingMs) && lastPingMs >= 0;
  const payload = {
    p_session_token: sessionToken,
    p_device_fingerprint: deviceFingerprint,
    ...(hasPing ? { p_last_ping_ms: Math.round(lastPingMs) } : {}),
  };

  let { data, error } = await sb.rpc('team_get_state', payload);
  if (error && hasPing && isRpcSignatureMismatch(error)) {
    ({ data, error } = await sb.rpc('team_get_state', {
      p_session_token: sessionToken,
      p_device_fingerprint: deviceFingerprint,
    }));
  }
  if (error) throw error;
  return data;
}

export async function teamLogout(sessionToken) {
  const sb = assertSupabase();
  const { data, error } = await sb.rpc('team_logout', {
    p_session_token: sessionToken,
  });
  if (error) throw error;
  return data;
}

/**
 * Submits a team buzz atomically to Postgres with automatic fast retry
 * on transient network packet loss (idempotent server-side per epoch).
 */
export async function submitTeamBuzz(
  sessionToken,
  questionId,
  { clientReactionMs = null, pingMs = null, canRetry = null } = {}
) {
  const sb = assertSupabase();
  const hasTelemetry = Number.isFinite(clientReactionMs) || Number.isFinite(pingMs);
  let useTelemetry = hasTelemetry;
  const retryDelaysMs = [100, 220];

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    const payload = useTelemetry
      ? {
          p_session_token: sessionToken,
          p_question_id: questionId,
          p_client_reaction_ms: Number.isFinite(clientReactionMs)
            ? Math.max(0, Math.round(clientReactionMs))
            : null,
          p_ping_ms: Number.isFinite(pingMs) ? Math.max(0, Math.round(pingMs)) : null,
        }
      : {
          p_session_token: sessionToken,
          p_question_id: questionId,
        };

    const { data, error } = await sb.rpc('submit_buzz', payload);
    if (!error) return data;

    if (useTelemetry && isRpcSignatureMismatch(error)) {
      useTelemetry = false;
      const fallback = await sb.rpc('submit_buzz', {
        p_session_token: sessionToken,
        p_question_id: questionId,
      });
      if (!fallback.error) return fallback.data;
      throw fallback.error;
    }

    const shouldRetry =
      attempt < retryDelaysMs.length &&
      isTransientNetworkError(error) &&
      (typeof canRetry !== 'function' || canRetry());

    if (!shouldRetry) throw error;

    await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
  }

  throw new Error('Unable to reach buzzer server.');
}

/**
 * Estimates (serverNowMs - localNowMs) using get_server_time RPC,
 * falling back to HTTP Date header if migration 004 hasn't been re-run.
 */
export async function fetchServerClockOffset() {
  const sb = assertSupabase();
  const t0 = Date.now();
  try {
    const { data, error } = await sb.rpc('get_server_time');
    if (!error && data) {
      const rtt = Date.now() - t0;
      const serverMs = Date.parse(data);
      if (Number.isFinite(serverMs)) {
        return serverMs - (Date.now() - Math.round(rtt / 2));
      }
    }
  } catch {
    // Fall back to HTTP Date header below
  }

  try {
    const url = import.meta.env.VITE_SUPABASE_URL?.trim();
    const key = (
      import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
    )?.trim();
    if (!url || !key) return 0;
    const h0 = Date.now();
    const res = await fetch(`${url}/rest/v1/`, { method: 'HEAD', headers: { apikey: key } });
    const dateHdr = res.headers.get('date');
    if (dateHdr) {
      const rtt = Date.now() - h0;
      const serverMs = Date.parse(dateHdr);
      if (Number.isFinite(serverMs)) {
        return serverMs - (Date.now() - Math.round(rtt / 2));
      }
    }
  } catch {
    // Ignore network errors
  }
  return 0;
}
