import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Play,
  Lock,
  ArrowsClockwise,
  Pause,
  SkipForward,
  CheckCircle,
  XCircle,
  Sparkle,
  Eye,
  EyeSlash,
  WifiHigh,
  BellRinging,
  Prohibit,
  Warning,
  LinkBreak,
  X,
} from '@phosphor-icons/react';
import { supabase } from '../lib/supabase';
import { useCompetition } from '../contexts/CompetitionContext';
import { toRoman } from '../lib/roman';
import {
  fetchRounds,
  fetchQuestions,
  fetchAdminTeams,
  fetchTeamSessions,
  fetchBuzzerEvents,
  fetchServerClockOffset,
  startQuestion,
  controlBuzzer,
  setAutoLock,
  recordScore,
  revokeTeamSession,
  getRoomBroadcastTopic,
} from '../services/competitionService';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { CountdownRing } from '../components/ui/CountdownRing';
import { EmptyState } from '../components/ui/EmptyState';

export function QuizControlPage() {
  const { competitionId, activeCompetition: activeComp, refreshCompetitions } = useCompetition();
  const [rounds, setRounds] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [teams, setTeams] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [buzzEvents, setBuzzEvents] = useState([]);

  const [selectedRoundId, setSelectedRoundId] = useState('');
  const [selectedQuestionId, setSelectedQuestionId] = useState('');
  const [showAnswer, setShowAnswer] = useState(false);
  const [customPoints, setCustomPoints] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const serverOffsetRef = useRef(0);
  const timeoutLockedEpochRef = useRef(null);
  const lastSyncedActiveQRef = useRef(null);
  const roomChannelRef = useRef(null);

  const showToast = useCallback((type, text) => {
    setToast({ id: Date.now(), type, text });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadCompetitionBundle = useCallback(
    async (compId) => {
      if (!compId) return;
      try {
        const [rRows, qRows, tRows, sRows, bRows] = await Promise.all([
          fetchRounds(compId),
          fetchQuestions(compId),
          fetchAdminTeams(compId),
          fetchTeamSessions(compId),
          fetchBuzzerEvents(compId, 20),
        ]);
        setRounds(rRows);
        setQuestions(qRows);
        setTeams(tRows);
        setSessions(sRows);
        setBuzzEvents(bRows);

        setSelectedRoundId((prev) =>
          prev && rRows.some((r) => r.id === prev) ? prev : rRows[0]?.id || ''
        );
      } catch (err) {
        showToast('error', err.message);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!competitionId) {
      setRounds([]);
      setQuestions([]);
      setTeams([]);
      setSessions([]);
      setBuzzEvents([]);
      setSelectedRoundId('');
      setSelectedQuestionId('');
      lastSyncedActiveQRef.current = null;
      return undefined;
    }
    loadCompetitionBundle(competitionId);

    const channel = supabase
      .channel(`quiz-control-${competitionId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'competitions', filter: `id=eq.${competitionId}` },
        () => refreshCompetitions()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'buzzer_events', filter: `competition_id=eq.${competitionId}` },
        () => fetchBuzzerEvents(competitionId, 20).then(setBuzzEvents).catch(() => {})
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'team_sessions', filter: `competition_id=eq.${competitionId}` },
        () => fetchTeamSessions(competitionId).then(setSessions).catch(() => {})
      )
      .subscribe();

    const roomChannel = supabase
      .channel(getRoomBroadcastTopic(competitionId))
      .on('broadcast', { event: 'BUZZ_CLAIMED' }, () => {
        refreshCompetitions();
        fetchBuzzerEvents(competitionId, 20).then(setBuzzEvents).catch(() => {});
      })
      .subscribe();
    roomChannelRef.current = roomChannel;

    const syncClock = () => {
      fetchServerClockOffset()
        .then((offset) => {
          serverOffsetRef.current = offset;
        })
        .catch(() => {});
    };
    syncClock();

    const interval = setInterval(() => loadCompetitionBundle(competitionId), 15000);
    const tickTimer = setInterval(() => setNowTick(Date.now()), 5000);
    const clockTimer = setInterval(syncClock, 60000);
    return () => {
      clearInterval(interval);
      clearInterval(tickTimer);
      clearInterval(clockTimer);
      roomChannelRef.current = null;
      supabase.removeChannel(channel);
      supabase.removeChannel(roomChannel);
    };
  }, [competitionId, loadCompetitionBundle, refreshCompetitions]);

  useEffect(() => {
    setShowAnswer(false);
  }, [activeComp?.active_question_id]);

  const roundQuestions = questions
    .filter((q) => q.round_id === selectedRoundId)
    .sort((a, b) => a.question_number - b.question_number);

  useEffect(() => {
    const activeQId = activeComp?.active_question_id || null;
    if (!activeQId) {
      lastSyncedActiveQRef.current = null;
    } else if (activeQId !== lastSyncedActiveQRef.current) {
      const activeQ = questions.find((q) => q.id === activeQId);
      if (activeQ) {
        lastSyncedActiveQRef.current = activeQId;
        setSelectedRoundId(activeQ.round_id);
        setSelectedQuestionId(activeQ.id);
        return;
      }
    }
    if (roundQuestions.length > 0 && !roundQuestions.some((q) => q.id === selectedQuestionId)) {
      setSelectedQuestionId(roundQuestions[0].id);
    }
  }, [activeComp?.active_question_id, questions, roundQuestions, selectedQuestionId]);

  useEffect(() => {
    if (!activeComp) {
      setSecondsLeft(null);
      return undefined;
    }
    if (activeComp.status === 'paused' && activeComp.remaining_seconds_on_pause != null) {
      setSecondsLeft(activeComp.remaining_seconds_on_pause);
      return undefined;
    }
    if (!activeComp.question_started_at || activeComp.status !== 'active') {
      setSecondsLeft(null);
      return undefined;
    }
    const tick = () => {
      const nowSynced = Date.now() + serverOffsetRef.current;
      const elapsed = Math.floor(
        (nowSynced - new Date(activeComp.question_started_at).getTime()) / 1000
      );
      const remaining = Math.max(0, activeComp.question_timer_seconds - elapsed);
      setSecondsLeft(remaining);

      if (
        remaining === 0 &&
        activeComp.auto_lock_on_timeout &&
        activeComp.buzzer_state === 'open' &&
        timeoutLockedEpochRef.current !== activeComp.buzz_epoch
      ) {
        timeoutLockedEpochRef.current = activeComp.buzz_epoch;
        controlBuzzer(activeComp.id, 'timeout_lock')
          .then(() => {
            refreshCompetitions();
            showToast('error', 'Time expired — buzzer automatically locked.');
          })
          .catch(() => {});
      }
    };
    tick();
    const t = setInterval(tick, 400);
    return () => clearInterval(t);
  }, [
    activeComp?.id,
    activeComp?.question_started_at,
    activeComp?.question_timer_seconds,
    activeComp?.remaining_seconds_on_pause,
    activeComp?.status,
    activeComp?.auto_lock_on_timeout,
    activeComp?.buzzer_state,
    activeComp?.buzz_epoch,
    refreshCompetitions,
    showToast,
  ]);

  const orderedAllQuestions = [...questions].sort((a, b) => {
    const ra = rounds.find((r) => r.id === a.round_id)?.round_number ?? 0;
    const rb = rounds.find((r) => r.id === b.round_id)?.round_number ?? 0;
    if (ra !== rb) return ra - rb;
    return a.question_number - b.question_number;
  });

  const currentQuestion =
    questions.find((q) => q.id === (activeComp?.active_question_id || selectedQuestionId)) ||
    roundQuestions[0] ||
    null;

  const overallIdx = orderedAllQuestions.findIndex((q) => q.id === currentQuestion?.id);
  const currentRound = rounds.find((r) => r.id === currentQuestion?.round_id) || null;
  const winningTeam = teams.find((t) => t.id === activeComp?.winning_team_id) || null;
  const winningBuzz = buzzEvents.find((b) => b.id === activeComp?.winning_buzz_id) || null;
  const excludedIds = activeComp?.excluded_team_ids || [];

  const activeSessionsByTeam = new Map();
  for (const s of sessions) {
    if (s.status === 'active') activeSessionsByTeam.set(s.team_id, s);
  }

  const laggingTeams = teams.filter((t) => {
    const s = activeSessionsByTeam.get(t.id);
    if (!s) return false;
    const stale = nowTick - new Date(s.last_seen_at).getTime() > 25000;
    const highPing = s.last_ping_ms != null && s.last_ping_ms > 350;
    return stale || highPing;
  });

  const currentEpochEvents = buzzEvents.filter(
    (ev) =>
      activeComp?.active_question_id &&
      ev.question_id === activeComp.active_question_id &&
      ev.buzz_epoch === activeComp.buzz_epoch
  );

  const contestedCloseCall = (() => {
    if (!winningBuzz || winningBuzz.response_ms == null) return null;
    return currentEpochEvents.find(
      (ev) =>
        !ev.is_winner &&
        ev.status === 'locked_out' &&
        ev.response_ms != null &&
        (ev.response_ms - winningBuzz.response_ms <= 250 ||
          (ev.ping_ms != null &&
            ev.ping_ms > 250 &&
            ev.client_reaction_ms != null &&
            winningBuzz.client_reaction_ms != null &&
            ev.client_reaction_ms <= winningBuzz.client_reaction_ms + 50))
    );
  })();

  const pushStateBroadcast = (questionObj, patch) => {
    if (typeof roomChannelRef.current?.send !== 'function') return;
    const safeQuestion = questionObj
      ? {
          id: questionObj.id,
          question_number: questionObj.question_number,
          prompt: questionObj.prompt,
          historical_era: questionObj.historical_era,
          points: questionObj.points,
          negative_points: questionObj.negative_points,
          bonus_points: questionObj.bonus_points,
          time_limit_seconds: questionObj.time_limit_seconds,
          status: questionObj.status,
        }
      : undefined;
    const roundObj = questionObj ? rounds.find((r) => r.id === questionObj.round_id) : undefined;
    roomChannelRef.current
      .send({
        type: 'broadcast',
        event: 'STATE_SYNC',
        payload: {
          competitionPatch: patch,
          ...(safeQuestion ? { question: safeQuestion } : {}),
          ...(roundObj
            ? {
                round: {
                  id: roundObj.id,
                  round_number: roundObj.round_number,
                  title: roundObj.title,
                },
              }
            : {}),
        },
      })
      .catch(() => {});
  };

  const runAction = async (fn, successMsg, broadcastBuilder = null) => {
    setBusy(true);
    try {
      await fn();
      const updatedList = await refreshCompetitions();
      await loadCompetitionBundle(competitionId);
      if (broadcastBuilder) {
        const freshComp = updatedList?.find((c) => c.id === competitionId);
        broadcastBuilder(freshComp);
      }
      if (successMsg) showToast('success', successMsg);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleStartSelectedQuestion = (openBuzzer = true) => {
    if (!selectedQuestionId || !selectedRoundId) return;
    const targetQ = questions.find((q) => q.id === selectedQuestionId);
    setShowAnswer(false);
    runAction(
      () =>
        startQuestion({
          competitionId,
          roundId: selectedRoundId,
          questionId: selectedQuestionId,
          openBuzzer,
        }),
      openBuzzer
        ? 'Question started and buzzer opened.'
        : 'Question presented in reading mode (buzzer on hold).',
      (freshComp) => {
        if (freshComp) {
          pushStateBroadcast(targetQ, {
            status: freshComp.status,
            buzzer_state: freshComp.buzzer_state,
            buzz_epoch: freshComp.buzz_epoch,
            buzzer_opened_at: freshComp.buzzer_opened_at,
            question_timer_seconds: freshComp.question_timer_seconds,
            question_started_at: freshComp.question_started_at,
            remaining_seconds_on_pause: freshComp.remaining_seconds_on_pause,
            excluded_team_ids: freshComp.excluded_team_ids || [],
            winning_team_id: null,
            winning_team_name: null,
            active_round_id: freshComp.active_round_id,
            active_question_id: freshComp.active_question_id,
          });
        }
      }
    );
  };

  const handleControlBuzzer = (action, msg) => {
    runAction(
      () => controlBuzzer(competitionId, action),
      msg,
      (freshComp) => {
        if (freshComp) {
          pushStateBroadcast(currentQuestion, {
            status: freshComp.status,
            buzzer_state: freshComp.buzzer_state,
            buzz_epoch: freshComp.buzz_epoch,
            buzzer_opened_at: freshComp.buzzer_opened_at,
            question_timer_seconds: freshComp.question_timer_seconds,
            question_started_at: freshComp.question_started_at,
            remaining_seconds_on_pause: freshComp.remaining_seconds_on_pause,
            excluded_team_ids: freshComp.excluded_team_ids || [],
            winning_team_id: freshComp.winning_team_id,
            winning_team_name:
              teams.find((t) => t.id === freshComp.winning_team_id)?.name || null,
            active_round_id: freshComp.active_round_id,
            active_question_id: freshComp.active_question_id,
          });
        }
      }
    );
  };

  const handleNextQuestion = () => {
    const nextQ =
      overallIdx >= 0
        ? orderedAllQuestions[overallIdx + 1]
        : orderedAllQuestions.find((q) => q.status === 'pending');
    if (!nextQ) {
      showToast('error', 'No further questions remaining.');
      return;
    }
    setSelectedRoundId(nextQ.round_id);
    setSelectedQuestionId(nextQ.id);
    setShowAnswer(false);
    runAction(
      () =>
        startQuestion({
          competitionId,
          roundId: nextQ.round_id,
          questionId: nextQ.id,
          openBuzzer: true,
        }),
      `Advanced to Question #${nextQ.question_number}.`,
      (freshComp) => {
        if (freshComp) {
          pushStateBroadcast(nextQ, {
            status: freshComp.status,
            buzzer_state: freshComp.buzzer_state,
            buzz_epoch: freshComp.buzz_epoch,
            buzzer_opened_at: freshComp.buzzer_opened_at,
            question_timer_seconds: freshComp.question_timer_seconds,
            question_started_at: freshComp.question_started_at,
            remaining_seconds_on_pause: freshComp.remaining_seconds_on_pause,
            excluded_team_ids: freshComp.excluded_team_ids || [],
            winning_team_id: null,
            winning_team_name: null,
            active_round_id: freshComp.active_round_id,
            active_question_id: freshComp.active_question_id,
          });
        }
      }
    );
  };

  const handleAwardWinner = (type, amount, markAnswered = true) => {
    if (!winningTeam || !currentQuestion) return;
    runAction(
      () =>
        recordScore({
          competitionId,
          roundId: currentQuestion.round_id,
          questionId: currentQuestion.id,
          teamId: winningTeam.id,
          transactionType: type,
          amount,
          reason: `Question #${currentQuestion.question_number}`,
          markQuestionAnswered: markAnswered,
        }),
      `Recorded ${type === 'negative' ? '-' : '+'}${Math.abs(amount)} pts for ${winningTeam.name}.`
    );
  };

  const handleReleaseDevice = (team) => {
    runAction(
      () => revokeTeamSession(team.id, true),
      `Device slot released for ${team.name}.`
    );
  };

  const shortcutHandlersRef = useRef({});
  shortcutHandlersRef.current = {
    busy,
    hasActiveComp: Boolean(activeComp),
    selectedQuestionId,
    activeQuestionId: activeComp?.active_question_id,
    buzzerState: activeComp?.buzzer_state,
    questionsLength: questions.length,
    openOrStart: () => {
      if (activeComp?.buzzer_state === 'waiting' && activeComp?.active_question_id === selectedQuestionId) {
        handleControlBuzzer('open', 'Buzzers opened simultaneously!');
      } else if (selectedQuestionId) {
        handleStartSelectedQuestion(true);
      }
    },
    lock: () => handleControlBuzzer('lock', 'Buzzer locked across all devices.'),
    next: () => handleNextQuestion(),
    reset: () => handleControlBuzzer('reset', 'Full reset—buzzer reopened for all teams.'),
    toggleAnswer: () => setShowAnswer((s) => !s),
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const h = shortcutHandlersRef.current;
      if (!h.hasActiveComp || h.busy) return;
      const key = e.key.toLowerCase();
      if (key === 'o') {
        e.preventDefault();
        h.openOrStart();
      } else if (key === 'l') {
        e.preventDefault();
        h.lock();
      } else if (key === 'n' && h.questionsLength > 0) {
        e.preventDefault();
        h.next();
      } else if (key === 'r' && h.activeQuestionId) {
        e.preventDefault();
        h.reset();
      } else if (key === 'a') {
        e.preventDefault();
        h.toggleAnswer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="space-y-6">
      {!activeComp ? (
        <Card>
          <EmptyState
            variant="crest"
            title="No Competition Selected"
            description="Create a competition and add rounds and questions on the Dashboard before running the Quizmaster Control Panel."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 space-y-6">
            {/* Winning Team / Live Status Banner */}
            <div
              className={`rounded-2xl border-2 p-6 archival-placard transition-colors ${
                winningTeam
                  ? 'bg-success text-ivory border-gold shadow-md'
                  : activeComp.buzzer_state === 'open'
                  ? 'bg-navy text-ivory border-success'
                  : activeComp.status === 'paused'
                  ? 'bg-danger/10 text-danger border-danger'
                  : 'bg-ivory text-navy border-gold/40'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] opacity-85">
                    {winningTeam
                      ? 'First Valid Buzzer Confirmed'
                      : activeComp.buzzer_state === 'open'
                      ? 'Buzzer Live — Listening for Teams'
                      : activeComp.status === 'paused'
                      ? 'Emergency Pause Active (Timer Frozen)'
                      : 'Buzzer Standby / Locked'}
                  </p>
                  <h2 className="font-heritage text-2xl sm:text-4xl font-bold mt-1">
                    {winningTeam ? winningTeam.name : 'No Winner Yet'}
                  </h2>
                  {winningTeam && (
                    <p className="text-sm opacity-90 mt-1">
                      {winningTeam.institution || 'Registered Team'}
                      {winningBuzz?.response_ms != null &&
                        ` • Server response: ${winningBuzz.response_ms} ms`}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  {secondsLeft !== null && (
                    <CountdownRing
                      secondsLeft={secondsLeft}
                      totalSeconds={activeComp.question_timer_seconds}
                      size={58}
                      darkSurface={Boolean(winningTeam) || activeComp.buzzer_state === 'open'}
                    />
                  )}
                  <Badge
                    tone={
                      activeComp.buzzer_state === 'open'
                        ? 'success'
                        : activeComp.buzzer_state === 'locked'
                        ? 'danger'
                        : 'gold'
                    }
                    className="text-sm px-3 py-1"
                  >
                    {activeComp.buzzer_state.toUpperCase()}
                  </Badge>
                </div>
              </div>

              {winningTeam && currentQuestion && (
                <div className="mt-5 pt-4 border-t border-white/25 flex flex-wrap items-center gap-2.5">
                  <span className="text-xs font-semibold uppercase tracking-wider mr-2">
                    Score Winner:
                  </span>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy}
                    onClick={() => handleAwardWinner('positive', currentQuestion.points, true)}
                  >
                    <CheckCircle size={16} weight="fill" />+{currentQuestion.points} Correct
                  </Button>
                  <Button
                    size="sm"
                    variant="navy"
                    disabled={busy}
                    onClick={() => handleAwardWinner('bonus', currentQuestion.bonus_points, false)}
                  >
                    <Sparkle size={16} weight="fill" />+{currentQuestion.bonus_points} Bonus
                  </Button>
                  {currentQuestion.negative_points > 0 && (
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busy}
                      onClick={() =>
                        handleAwardWinner('negative', currentQuestion.negative_points, false)
                      }
                    >
                      <XCircle size={16} weight="fill" />-{currentQuestion.negative_points} Wrong
                    </Button>
                  )}
                  <div className="flex items-center gap-1.5 ml-auto">
                    <input
                      type="number"
                      placeholder="Custom ±"
                      value={customPoints}
                      onChange={(e) => setCustomPoints(e.target.value)}
                      className="w-24 px-2.5 py-1.5 rounded-lg bg-ivory text-navy text-xs font-semibold"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={
                        busy ||
                        !Number.isFinite(Number(customPoints)) ||
                        Number(customPoints) === 0
                      }
                      onClick={() => {
                        const parsed = Number(customPoints);
                        if (!Number.isFinite(parsed) || parsed === 0) return;
                        handleAwardWinner('manual_adjustment', parsed, false);
                        setCustomPoints('');
                      }}
                    >
                      Apply
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Structured Primary vs Recovery Buzzer Controls */}
            <Card>
              <CardHeader
                title="Buzzer & Round Controls"
                subtitle={
                  orderedAllQuestions.length > 0 && overallIdx >= 0
                    ? `Question ${overallIdx + 1} of ${orderedAllQuestions.length}${
                        currentRound ? ` • Round ${toRoman(currentRound.round_number)}` : ''
                      }`
                    : 'Server-synchronized controls'
                }
                action={
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-navy cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(activeComp.auto_lock_on_timeout)}
                      onChange={(e) =>
                        runAction(
                          () => setAutoLock(competitionId, e.target.checked),
                          e.target.checked
                            ? 'Auto-lock on timer expiry enabled.'
                            : 'Auto-lock on timer expiry disabled.'
                        )
                      }
                      className="w-4 h-4 accent-navy"
                    />
                    Auto-lock at 0s
                  </label>
                }
              />
              <CardBody className="space-y-4">
                {laggingTeams.length > 0 && (
                  <div className="p-3 rounded-xl bg-gold/15 border border-gold/50 text-xs text-navy flex items-start gap-2.5">
                    <Warning size={17} weight="fill" className="text-gold-dark shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Network Fairness Alert: </span>
                      <span>
                        {laggingTeams.map((t) => t.name).join(', ')}{' '}
                        {laggingTeams.length === 1 ? 'shows' : 'show'} high latency or stale
                        heartbeat. Use <strong>Present (Hold)</strong> so all screens receive the
                        question before opening buzzers.
                      </span>
                    </div>
                  </div>
                )}

                {contestedCloseCall && (
                  <div className="p-3 rounded-xl bg-burgundy/10 border border-burgundy/35 text-xs text-navy flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-burgundy">Close Call Detected: </span>
                      <span>
                        {teams.find((t) => t.id === contestedCloseCall.team_id)?.name || 'Runner-up'}{' '}
                        was{' '}
                        {contestedCloseCall.response_ms != null && winningBuzz?.response_ms != null
                          ? `+${contestedCloseCall.response_ms - winningBuzz.response_ms}ms behind`
                          : 'close behind'}
                        {contestedCloseCall.ping_ms != null
                          ? ` (${contestedCloseCall.ping_ms}ms RTT`
                          : ''}
                        {contestedCloseCall.client_reaction_ms != null
                          ? `${contestedCloseCall.ping_ms != null ? ', ' : ' ('}${contestedCloseCall.client_reaction_ms}ms client reaction`
                          : ''}
                        {contestedCloseCall.ping_ms != null || contestedCloseCall.client_reaction_ms != null
                          ? ')'
                          : ''}
                        .
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        handleControlBuzzer(
                          'reset',
                          'Fair replay issued—buzzer reopened for all teams.'
                        )
                      }
                    >
                      <ArrowsClockwise size={14} weight="bold" /> Fair Replay
                    </Button>
                  </div>
                )}

                {/* Primary Live Row */}
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate mb-2.5">
                    Primary Live Controls
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <Button
                      size="lg"
                      variant="outline"
                      disabled={busy || !selectedQuestionId}
                      onClick={() => handleStartSelectedQuestion(false)}
                      title="Display question to all screens first without opening buzzers yet"
                    >
                      <Eye size={18} weight="bold" />
                      Present (Hold)
                    </Button>

                    {activeComp.buzzer_state === 'waiting' &&
                    activeComp.active_question_id === selectedQuestionId ? (
                      <Button
                        size="lg"
                        variant="success"
                        disabled={busy}
                        onClick={() =>
                          handleControlBuzzer('open', 'Buzzers opened simultaneously!')
                        }
                      >
                        <BellRinging size={19} weight="fill" />
                        Open Buzzer
                      </Button>
                    ) : (
                      <Button
                        size="lg"
                        variant="success"
                        disabled={busy || !selectedQuestionId}
                        onClick={() => handleStartSelectedQuestion(true)}
                      >
                        <Play size={19} weight="fill" />
                        Start & Open
                      </Button>
                    )}

                    <Button
                      size="lg"
                      variant="danger"
                      disabled={busy}
                      onClick={() =>
                        handleControlBuzzer('lock', 'Buzzer locked across all devices.')
                      }
                    >
                      <Lock size={19} weight="fill" />
                      Lock Buzzer
                    </Button>

                    <Button
                      size="lg"
                      variant="navy"
                      disabled={busy || questions.length === 0}
                      onClick={handleNextQuestion}
                    >
                      <SkipForward size={19} weight="fill" />
                      Next Question
                    </Button>
                  </div>
                </div>

                <div className="archival-rule" />

                {/* Secondary Recovery & Safety Row */}
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate mb-2.5">
                    Recovery & Safety Controls
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <Button
                      size="md"
                      variant="outline"
                      disabled={busy || !activeComp.active_question_id}
                      onClick={() =>
                        handleControlBuzzer(
                          'reset',
                          'Full reset—buzzer reopened for all teams.'
                        )
                      }
                    >
                      <ArrowsClockwise size={17} weight="bold" />
                      Reset All Teams
                    </Button>

                    <Button
                      size="md"
                      variant="burgundy"
                      disabled={busy || !activeComp.active_question_id || !winningTeam}
                      onClick={() =>
                        handleControlBuzzer(
                          'reset_exclude_winner',
                          `Rebound open! ${winningTeam?.name} locked out.`
                        )
                      }
                    >
                      <Prohibit size={17} weight="bold" />
                      Rebound (Exclude)
                    </Button>

                    {activeComp.status === 'paused' ? (
                      <Button
                        size="md"
                        variant="success"
                        disabled={busy}
                        onClick={() =>
                          handleControlBuzzer('resume', 'Competition and timer resumed.')
                        }
                      >
                        <Play size={17} weight="fill" />
                        Resume Event
                      </Button>
                    ) : (
                      <Button
                        size="md"
                        variant="outline"
                        className="border-danger/40! text-danger! hover:bg-danger/10!"
                        disabled={busy}
                        onClick={() =>
                          handleControlBuzzer(
                            'pause',
                            'Emergency Pause enabled—timer frozen.'
                          )
                        }
                      >
                        <Pause size={17} weight="fill" />
                        Emergency Pause
                      </Button>
                    )}
                  </div>
                  <p className="mt-2.5 text-[11px] text-slate hidden md:block">
                    Keyboard shortcuts: <kbd className="px-1.5 py-0.5 rounded bg-parchment border border-gold/40 font-mono text-navy">O</kbd> Open/Start •{' '}
                    <kbd className="px-1.5 py-0.5 rounded bg-parchment border border-gold/40 font-mono text-navy">L</kbd> Lock •{' '}
                    <kbd className="px-1.5 py-0.5 rounded bg-parchment border border-gold/40 font-mono text-navy">N</kbd> Next •{' '}
                    <kbd className="px-1.5 py-0.5 rounded bg-parchment border border-gold/40 font-mono text-navy">R</kbd> Reset •{' '}
                    <kbd className="px-1.5 py-0.5 rounded bg-parchment border border-gold/40 font-mono text-navy">A</kbd> Answer
                  </p>
                </div>
              </CardBody>
            </Card>

            {/* Question Stage & Quick Pills */}
            <Card>
              <CardHeader
                title="Question Stage"
                subtitle="Preview and select the question to present"
                action={
                  currentQuestion && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setShowAnswer((s) => !s)}
                    >
                      {showAnswer ? <EyeSlash size={15} /> : <Eye size={15} />}
                      {showAnswer ? 'Hide Answer' : 'Reveal Answer'}
                    </Button>
                  )
                }
              />
              <CardBody className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1">
                      Round
                    </label>
                    <select
                      value={selectedRoundId}
                      onChange={(e) => setSelectedRoundId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-parchment/50 border border-navy/20 text-navy text-sm"
                    >
                      {rounds.map((r) => (
                        <option key={r.id} value={r.id}>
                          Round {toRoman(r.round_number)}: {r.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1">
                      Question
                    </label>
                    <select
                      value={selectedQuestionId}
                      onChange={(e) => setSelectedQuestionId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-parchment/50 border border-navy/20 text-navy text-sm"
                    >
                      {roundQuestions.map((q) => (
                        <option key={q.id} value={q.id}>
                          Q{q.question_number} ({q.status}) — {q.prompt.slice(0, 48)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Quick Question Sequence Pills */}
                {roundQuestions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {roundQuestions.map((q) => {
                      const isSelected = q.id === (selectedQuestionId || currentQuestion?.id);
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => {
                            setSelectedQuestionId(q.id);
                            setShowAnswer(false);
                          }}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-navy text-gold border-gold'
                              : q.status === 'answered'
                              ? 'bg-success/10 text-success border-success/30'
                              : q.status === 'active'
                              ? 'bg-gold/20 text-navy border-gold/50'
                              : 'bg-parchment/60 text-slate border-parchment-dark hover:text-navy'
                          }`}
                        >
                          Q{q.question_number}
                        </button>
                      );
                    })}
                  </div>
                )}

                {currentQuestion ? (
                  <div className="p-4 rounded-xl bg-parchment/60 border border-gold/35 archival-placard">
                    <div className="flex flex-wrap gap-2 mb-2">
                      <Badge tone="navy">Q#{currentQuestion.question_number}</Badge>
                      <Badge tone="gold">+{currentQuestion.points} pts</Badge>
                      {currentQuestion.negative_points > 0 && (
                        <Badge tone="danger">-{currentQuestion.negative_points} penalty</Badge>
                      )}
                      {currentQuestion.historical_era && (
                        <Badge tone="burgundy">{currentQuestion.historical_era}</Badge>
                      )}
                    </div>
                    <p className="font-heritage text-lg font-bold text-navy">
                      {currentQuestion.prompt}
                    </p>
                    {showAnswer && (
                      <div className="mt-3 pt-3 border-t border-gold/30 text-sm">
                        <span className="font-semibold text-burgundy">Official Answer: </span>
                        <span className="text-navy font-medium">{currentQuestion.answer}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-slate">
                    No questions found in this round. Add questions under Rounds & Questions.
                  </p>
                )}
              </CardBody>
            </Card>
          </div>

          <div className="space-y-6">
            <Card>
              <CardHeader
                title={`Team Devices (${activeSessionsByTeam.size}/${teams.length})`}
                subtitle="Live connection & rebound lockout status"
              />
              <CardBody className="space-y-2 max-h-80 overflow-y-auto">
                {teams.map((t) => {
                  const s = activeSessionsByTeam.get(t.id);
                  const isLive =
                    s && nowTick - new Date(s.last_seen_at).getTime() < 45000;
                  const isWinner = activeComp.winning_team_id === t.id;
                  const isExcluded = excludedIds.includes(t.id);
                  return (
                    <div
                      key={t.id}
                      className={`flex items-center justify-between px-3 py-2.5 rounded-xl border ${
                        isWinner
                          ? 'bg-success/15 border-success'
                          : isExcluded
                          ? 'bg-burgundy/10 border-burgundy/40'
                          : 'bg-parchment/40 border-parchment-dark'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-navy truncate">{t.name}</p>
                        <p className="text-[11px] text-slate truncate">
                          {s
                            ? `${s.device_label || 'Browser'}${
                                s.last_ping_ms != null ? ` • ${s.last_ping_ms}ms` : ''
                              }`
                            : 'Offline'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isWinner ? (
                          <Badge tone="success">
                            <BellRinging size={12} weight="fill" /> WINNER
                          </Badge>
                        ) : isExcluded ? (
                          <Badge tone="burgundy">
                            <Prohibit size={12} /> LOCKED OUT
                          </Badge>
                        ) : isLive && s?.last_ping_ms != null && s.last_ping_ms > 350 ? (
                          <Badge tone="gold">
                            <Warning size={12} weight="fill" /> High Ping
                          </Badge>
                        ) : isLive ? (
                          <Badge tone="success">
                            <WifiHigh size={12} /> Online
                          </Badge>
                        ) : (
                          <Badge tone="neutral">Standby</Badge>
                        )}
                        {s && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleReleaseDevice(t)}
                            title={`Release device lock for ${t.name} (spare-device takeover)`}
                            aria-label={`Release device for ${t.name}`}
                            className="p-1.5 rounded-lg border border-navy/15 bg-ivory text-slate hover:text-burgundy hover:border-burgundy/40 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <LinkBreak size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {teams.length === 0 && (
                  <p className="text-sm text-slate text-center py-4">No teams registered.</p>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Server Buzzer Log"
                subtitle="Chronological server-arbitrated presses"
              />
              <CardBody className="space-y-2 max-h-80 overflow-y-auto">
                {buzzEvents.map((ev) => {
                  const t = teams.find((team) => team.id === ev.team_id);
                  return (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-parchment/50 border border-parchment-dark"
                    >
                      <div>
                        <span className="font-semibold text-navy">{t?.name || 'Team'}</span>
                        <span className="text-slate block">
                          Epoch #{ev.buzz_epoch}
                          {ev.response_ms != null ? ` • ${ev.response_ms} ms` : ''}
                          {ev.ping_ms != null ? ` • RTT ${ev.ping_ms}ms` : ''}
                          {ev.client_reaction_ms != null ? ` • React ${ev.client_reaction_ms}ms` : ''}
                        </span>
                      </div>
                      <Badge tone={ev.is_winner ? 'success' : 'danger'}>
                        {ev.is_winner ? 'WON' : ev.status.toUpperCase()}
                      </Badge>
                    </div>
                  );
                })}
                {buzzEvents.length === 0 && (
                  <p className="text-sm text-slate text-center py-4">No buzzer events yet.</p>
                )}
              </CardBody>
            </Card>
          </div>
        </div>
      )}

      {/* Non-layout-shifting Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-40 max-w-sm flex items-center gap-3 px-4 py-3 rounded-xl border shadow-lg text-sm font-medium ${
            toast.type === 'error'
              ? 'bg-navy text-ivory border-danger'
              : 'bg-navy text-gold border-gold/60'
          }`}
        >
          <span className="flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss message"
            className="p-1 rounded hover:bg-white/10 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
