import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BellRinging,
  Lock,
  CheckCircle,
  HourglassMedium,
  WifiHigh,
  WifiSlash,
  SignOut,
  SpeakerHigh,
  SpeakerSlash,
  PauseCircle,
  Prohibit,
  Scroll,
  Trophy,
} from '@phosphor-icons/react';
import { BrandLogo } from '../components/ui/BrandLogo';
import { CountdownRing } from '../components/ui/CountdownRing';
import { CompetitionRulesModal } from '../components/ui/CompetitionRulesModal';
import { StandingsModal } from '../components/ui/StandingsModal';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { SkeletonBlock } from '../components/ui/Skeleton';
import { OfflineNotice } from '../components/ui/EmptyState';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  getDeviceFingerprint,
  getDeviceLabel,
  saveTeamSession,
  loadTeamSession,
  clearTeamSession,
} from '../lib/device';
import {
  playBuzzPressSound,
  playWinFanfareSound,
  playLockedOutSound,
  playBuzzerOpenSound,
  unlockAudio,
} from '../lib/audio';
import { toRoman } from '../lib/roman';
import {
  teamLoginWithPin,
  teamGetState,
  teamLogout,
  submitTeamBuzz,
  resolveJoinCode,
  getRoomBroadcastTopic,
  fetchActiveOrLatestCompetition,
  fetchRounds,
} from '../services/competitionService';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ConfigBanner } from '../components/ui/ConfigBanner';

export function TeamBuzzerPage() {
  const [searchParams] = useSearchParams();
  const initialJoinCode = (searchParams.get('code') || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);

  const [sessionToken, setSessionToken] = useState(() => loadTeamSession()?.sessionToken || '');
  const [joinCodeInput, setJoinCodeInput] = useState(initialJoinCode);
  const [joinCodeStatus, setJoinCodeStatus] = useState({
    checking: false,
    valid: null,
    competition: null,
    message: '',
  });
  const [teamNameInput, setTeamNameInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [state, setState] = useState(null);
  const [syncError, setSyncError] = useState('');
  const [pingMs, setPingMs] = useState(null);
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [buzzSubmitting, setBuzzSubmitting] = useState(false);
  const [lastBuzzResult, setLastBuzzResult] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [standingsOpen, setStandingsOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [publicPreview, setPublicPreview] = useState({ competition: null, rounds: [] });

  const stateRef = useRef(null);
  stateRef.current = state;
  const prevBuzzerStateRef = useRef(null);
  const prevWinnerIdRef = useRef(null);
  const serverOffsetRef = useRef(0);
  const lastPingMsRef = useRef(null);
  const buzzerOpenedLocalPerfRef = useRef(null);
  const lastOpenedEpochKeyRef = useRef('');
  const buzzInFlightRef = useRef(false);
  const lastPointerBuzzAtRef = useRef(0);
  const roomChannelRef = useRef(null);
  const syncSeqRef = useRef(0);
  const latestAppliedSeqRef = useRef(0);
  const localWinnerLockRef = useRef(null);
  const fingerprint = useRef(getDeviceFingerprint()).current;

  const syncState = useCallback(
    async (tokenOverride) => {
      const token = tokenOverride ?? sessionToken;
      if (!token || !isSupabaseConfigured) return;

      const reqSeq = ++syncSeqRef.current;
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      try {
        const res = await teamGetState(token, fingerprint, lastPingMsRef.current);
        if (reqSeq < latestAppliedSeqRef.current) return;
        latestAppliedSeqRef.current = reqSeq;

        const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const rtt = Math.max(1, Math.round(t1 - t0));
        lastPingMsRef.current = rtt;
        setPingMs(rtt);

        if (res?.server_time) {
          const serverMs = Date.parse(res.server_time);
          if (Number.isFinite(serverMs)) {
            serverOffsetRef.current = serverMs - (Date.now() - Math.round(rtt / 2));
          }
        }

        if (!res?.valid) {
          localWinnerLockRef.current = null;
          clearTeamSession();
          setSessionToken('');
          setState(null);
          setLoginError(res?.message || 'Session expired. Please sign in again.');
          return;
        }

        const lock = localWinnerLockRef.current;
        if (lock && res.competition) {
          const sameQuestion =
            !lock.questionId ||
            !res.competition.active_question_id ||
            res.competition.active_question_id === lock.questionId;
          const sameEpoch = res.competition.buzz_epoch === lock.epoch;
          if (sameQuestion && sameEpoch && !res.competition.winning_team_id && lock.winnerId) {
            setState({
              ...res,
              competition: {
                ...res.competition,
                buzzer_state: 'locked',
                winning_team_id: lock.winnerId,
                winning_team_name: lock.winnerName || res.competition.winning_team_name,
              },
            });
            setSyncError('');
            return;
          }
          if (!sameQuestion || res.competition.buzz_epoch > lock.epoch) {
            localWinnerLockRef.current = null;
          }
        }

        setState(res);
        setSyncError('');
      } catch (err) {
        setSyncError(err.message || 'Connection issue. Retrying…');
      }
    },
    [sessionToken, fingerprint]
  );

  // Sync joinCode if query parameter changes
  useEffect(() => {
    const codeParam = (searchParams.get('code') || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 12);
    if (codeParam) setJoinCodeInput(codeParam);
  }, [searchParams]);

  // Resolve competition metadata for scanned/entered join code
  useEffect(() => {
    if (sessionToken || !isSupabaseConfigured || !supabase) return undefined;
    const clean = joinCodeInput.trim();
    if (!clean) {
      setJoinCodeStatus({ checking: false, valid: null, competition: null, message: '' });
      return undefined;
    }
    if (clean.length < 4) {
      setJoinCodeStatus({ checking: false, valid: null, competition: null, message: '' });
      return undefined;
    }

    let cancelled = false;
    setJoinCodeStatus((prev) => ({ ...prev, checking: true, message: '' }));
    const timer = setTimeout(() => {
      resolveJoinCode(clean)
        .then((res) => {
          if (cancelled) return;
          if (res?.valid && res?.competition) {
            setJoinCodeStatus({
              checking: false,
              valid: true,
              competition: res.competition,
              message: '',
            });
            fetchRounds(res.competition.id)
              .then((r) => {
                if (!cancelled) setPublicPreview({ competition: res.competition, rounds: r });
              })
              .catch(() => {});
          } else {
            setJoinCodeStatus({
              checking: false,
              valid: false,
              competition: null,
              message: res?.message || 'Invalid or expired join code.',
            });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setJoinCodeStatus({ checking: false, valid: null, competition: null, message: '' });
          }
        });
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [joinCodeInput, sessionToken]);

  useEffect(() => {
    if (sessionToken || joinCodeInput.trim() || !isSupabaseConfigured || !supabase) return undefined;
    let mounted = true;
    fetchActiveOrLatestCompetition()
      .then(async (comp) => {
        if (!mounted || !comp) return;
        const r = await fetchRounds(comp.id);
        if (mounted) setPublicPreview({ competition: comp, rounds: r });
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [sessionToken, joinCodeInput]);

  // Primary session lifecycle: initial load, heartbeat, reconnect on visibility & online events
  useEffect(() => {
    if (!sessionToken || !isSupabaseConfigured || !supabase) return undefined;

    syncState(sessionToken);

    const heartbeat = setInterval(() => syncState(sessionToken), 10000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncState(sessionToken);
    };
    const handleOnline = () => {
      setOnline(true);
      syncState(sessionToken);
    };
    const handleOffline = () => setOnline(false);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [sessionToken, syncState]);

  // Dedicated competition Realtime + Broadcast listener (no double syncState on mount)
  const compId = state?.competition?.id;
  useEffect(() => {
    if (!sessionToken || !compId || !isSupabaseConfigured || !supabase) return undefined;

    let bgSyncTimer = null;
    const scheduleBgSync = (minDelay = 120, maxDelay = 420) => {
      if (bgSyncTimer) clearTimeout(bgSyncTimer);
      const jitter = minDelay + Math.round(Math.random() * Math.max(0, maxDelay - minDelay));
      bgSyncTimer = setTimeout(() => syncState(sessionToken), jitter);
    };

    const channel = supabase
      .channel(getRoomBroadcastTopic(compId))
      .on('broadcast', { event: 'STATE_SYNC' }, ({ payload }) => {
        if (!payload?.competitionPatch) return;
        const patch = payload.competitionPatch;
        setState((prev) => {
          if (!prev?.competition) return prev;
          const excludedIds = Array.isArray(patch.excluded_team_ids)
            ? patch.excluded_team_ids
            : prev.competition.excluded_team_ids || [];
          return {
            ...prev,
            team: {
              ...prev.team,
              is_excluded: excludedIds.includes(prev.team?.id),
            },
            competition: {
              ...prev.competition,
              ...patch,
              excluded_team_ids: excludedIds,
            },
            ...(payload.question !== undefined ? { question: payload.question } : {}),
            ...(payload.round !== undefined ? { round: payload.round } : {}),
          };
        });
        // Light jittered verification if question metadata wasn't attached
        if (payload.question === undefined) {
          scheduleBgSync(180, 480);
        }
      })
      .on('broadcast', { event: 'BUZZ_CLAIMED' }, ({ payload }) => {
        if (!payload?.winning_team_id) return;
        setState((prev) => {
          if (!prev?.competition) return prev;
          if (payload.buzz_epoch != null && payload.buzz_epoch < prev.competition.buzz_epoch) {
            return prev;
          }
          if (prev.competition.winning_team_id === payload.winning_team_id) {
            return prev;
          }
          return {
            ...prev,
            competition: {
              ...prev.competition,
              buzzer_state: 'locked',
              winning_team_id: payload.winning_team_id,
              winning_team_name: payload.winning_team_name || prev.competition.winning_team_name,
            },
          };
        });
      })
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'competitions',
          filter: `id=eq.${compId}`,
        },
        (payload) => {
          const next = payload?.new;
          let questionChanged = false;
          if (next) {
            setState((prev) => {
              if (!prev?.competition) return prev;
              const excludedIds = Array.isArray(next.excluded_team_ids)
                ? next.excluded_team_ids
                : prev.competition.excluded_team_ids || [];
              questionChanged =
                Boolean(next.active_question_id) &&
                next.active_question_id !== prev.competition.active_question_id;
              return {
                ...prev,
                team: {
                  ...prev.team,
                  is_excluded: excludedIds.includes(prev.team?.id),
                },
                competition: {
                  ...prev.competition,
                  status: next.status ?? prev.competition.status,
                  buzzer_state: next.buzzer_state ?? prev.competition.buzzer_state,
                  buzz_epoch: next.buzz_epoch ?? prev.competition.buzz_epoch,
                  buzzer_opened_at: next.buzzer_opened_at ?? prev.competition.buzzer_opened_at,
                  question_timer_seconds:
                    next.question_timer_seconds ?? prev.competition.question_timer_seconds,
                  question_started_at:
                    next.question_started_at ?? prev.competition.question_started_at,
                  remaining_seconds_on_pause: next.remaining_seconds_on_pause,
                  excluded_team_ids: excludedIds,
                  winning_team_id: next.winning_team_id,
                  winning_team_name:
                    next.winning_team_id === prev.competition.winning_team_id
                      ? prev.competition.winning_team_name
                      : null,
                  active_round_id: next.active_round_id,
                  active_question_id: next.active_question_id,
                },
              };
            });
          }
          if (questionChanged) {
            syncState(sessionToken);
          } else {
            scheduleBgSync(160, 460);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'scores',
          filter: `competition_id=eq.${compId}`,
        },
        () => {
          scheduleBgSync(120, 350);
        }
      )
      .subscribe();

    roomChannelRef.current = channel;

    return () => {
      if (bgSyncTimer) clearTimeout(bgSyncTimer);
      roomChannelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [sessionToken, compId, syncState]);

  // Keep mobile screen awake while team is actively connected
  useEffect(() => {
    if (!sessionToken || !state || typeof navigator === 'undefined' || !navigator.wakeLock) {
      return undefined;
    }
    let sentinel = null;
    let active = true;

    const acquire = async () => {
      if (!active || document.visibilityState !== 'visible') return;
      try {
        sentinel = await navigator.wakeLock.request('screen');
      } catch {
        // Ignore when battery saver or browser policy blocks wake lock
      }
    };

    acquire();
    const onVis = () => {
      if (document.visibilityState === 'visible') acquire();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      if (sentinel) {
        sentinel.release().catch(() => {});
      }
    };
  }, [sessionToken, Boolean(state)]);

  useEffect(() => {
    if (!state?.competition) return;
    const {
      buzzer_state: bState,
      winning_team_id: winnerId,
      buzz_epoch: epoch,
      active_question_id: activeQId,
    } = state.competition;
    const myTeamId = state.team?.id;

    const epochKey = `${activeQId || 'none'}:${epoch}:${bState}`;
    if (bState === 'open' && !winnerId && lastOpenedEpochKeyRef.current !== epochKey) {
      lastOpenedEpochKeyRef.current = epochKey;
      buzzerOpenedLocalPerfRef.current =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
    } else if (bState !== 'open') {
      buzzerOpenedLocalPerfRef.current = null;
    }

    if (prevBuzzerStateRef.current !== 'open' && bState === 'open') {
      setLastBuzzResult(null);
      if (soundEnabled) playBuzzerOpenSound();
    }

    if (winnerId && winnerId !== prevWinnerIdRef.current) {
      if (winnerId === myTeamId) {
        if (soundEnabled) playWinFanfareSound();
      } else if (prevBuzzerStateRef.current === 'open') {
        if (soundEnabled) playLockedOutSound();
      }
    }

    prevBuzzerStateRef.current = bState;
    prevWinnerIdRef.current = winnerId;

    if (lastBuzzResult && lastBuzzResult.buzz_epoch !== epoch) {
      setLastBuzzResult(null);
    }
  }, [state, soundEnabled, lastBuzzResult]);

  // Countdown timer supporting paused freeze
  useEffect(() => {
    const comp = state?.competition;
    if (!comp) {
      setSecondsLeft(null);
      return undefined;
    }
    if (comp.status === 'paused' && comp.remaining_seconds_on_pause != null) {
      setSecondsLeft(comp.remaining_seconds_on_pause);
      return undefined;
    }
    if (!comp.question_started_at || !comp.question_timer_seconds || comp.status !== 'active') {
      setSecondsLeft(null);
      return undefined;
    }

    const compute = () => {
      const nowSynced = Date.now() + serverOffsetRef.current;
      const elapsed = Math.floor(
        (nowSynced - new Date(comp.question_started_at).getTime()) / 1000
      );
      setSecondsLeft(Math.max(0, comp.question_timer_seconds - elapsed));
    };
    compute();
    const timer = setInterval(compute, 500);
    return () => clearInterval(timer);
  }, [
    state?.competition?.question_started_at,
    state?.competition?.question_timer_seconds,
    state?.competition?.remaining_seconds_on_pause,
    state?.competition?.status,
  ]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    if (soundEnabled) unlockAudio();
    try {
      const res = await teamLoginWithPin({
        teamName: teamNameInput.trim(),
        pinCode: pinInput,
        deviceFingerprint: fingerprint,
        deviceLabel: getDeviceLabel(),
        userAgent: navigator.userAgent,
        joinCode: joinCodeInput.trim() || undefined,
      });

      if (!res?.success) {
        setLoginError(res?.message || 'Unable to log in.');
        return;
      }

      saveTeamSession({
        sessionToken: res.session_token,
        teamId: res.team.id,
        teamName: res.team.name,
      });
      setSessionToken(res.session_token);
      await syncState(res.session_token);
    } catch (err) {
      setLoginError(err.message || 'Login failed.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    setSignOutConfirmOpen(false);
    localWinnerLockRef.current = null;
    try {
      if (sessionToken) await teamLogout(sessionToken);
    } catch {
      // Ignore
    }
    clearTeamSession();
    setSessionToken('');
    setState(null);
    setPinInput('');
  };

  const handleBuzz = useCallback(async () => {
    if (buzzInFlightRef.current) return;
    const current = stateRef.current;
    const comp = current?.competition;
    const question = current?.question;
    const targetQuestionId = comp?.active_question_id || question?.id;
    if (
      !comp ||
      !targetQuestionId ||
      comp.status !== 'active' ||
      comp.buzzer_state !== 'open' ||
      comp.winning_team_id
    ) {
      return;
    }

    buzzInFlightRef.current = true;
    setBuzzSubmitting(true);
    if (soundEnabled) playBuzzPressSound();

    const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const clientReactionMs =
      buzzerOpenedLocalPerfRef.current != null
        ? Math.max(0, Math.round(nowPerf - buzzerOpenedLocalPerfRef.current))
        : null;

    try {
      const res = await submitTeamBuzz(sessionToken, targetQuestionId, {
        clientReactionMs,
        pingMs: lastPingMsRef.current,
        canRetry: () => {
          const latest = stateRef.current?.competition;
          return (
            Boolean(latest) &&
            latest.status === 'active' &&
            latest.buzzer_state === 'open' &&
            !latest.winning_team_id &&
            latest.active_question_id === targetQuestionId
          );
        },
      });
      setLastBuzzResult(res);

      if (res?.outcome === 'won') {
        localWinnerLockRef.current = {
          questionId: targetQuestionId,
          epoch: res.buzz_epoch ?? comp.buzz_epoch,
          winnerId: res.winning_team_id,
          winnerName: res.winning_team_name || current?.team?.name,
        };
        if (soundEnabled) playWinFanfareSound();
        setState((prev) =>
          prev?.competition
            ? {
                ...prev,
                competition: {
                  ...prev.competition,
                  buzzer_state: 'locked',
                  winning_team_id: res.winning_team_id,
                  winning_team_name: res.winning_team_name || prev.team?.name,
                },
              }
            : prev
        );
        if (typeof roomChannelRef.current?.send === 'function') {
          roomChannelRef.current
            .send({
              type: 'broadcast',
              event: 'BUZZ_CLAIMED',
              payload: {
                buzz_epoch: res.buzz_epoch,
                active_question_id: targetQuestionId,
                winning_team_id: res.winning_team_id,
                winning_team_name: res.winning_team_name,
              },
            })
            .catch(() => {});
        }
      } else if (res?.outcome === 'locked_out' || res?.outcome === 'excluded') {
        if (soundEnabled) playLockedOutSound();
        if (res?.winning_team_id) {
          setState((prev) =>
            prev?.competition
              ? {
                  ...prev,
                  competition: {
                    ...prev.competition,
                    buzzer_state: 'locked',
                    winning_team_id: res.winning_team_id,
                    winning_team_name: res.winning_team_name || prev.competition.winning_team_name,
                  },
                }
              : prev
          );
        }
      }

      // Sync authoritative snapshot in background without delaying UI winner feedback
      syncState(sessionToken);
    } catch (err) {
      setSyncError(err.message || 'Buzz failed to reach server.');
    } finally {
      buzzInFlightRef.current = false;
      setBuzzSubmitting(false);
    }
  }, [sessionToken, soundEnabled, syncState]);

  const canSpaceBuzz = Boolean(
    state?.competition?.status === 'active' &&
      state?.competition?.buzzer_state === 'open' &&
      (state?.competition?.active_question_id || state?.question) &&
      !state?.competition?.winning_team_id &&
      !state?.team?.is_excluded &&
      !state?.competition?.excluded_team_ids?.includes(state?.team?.id) &&
      !rulesOpen
  );

  // Support Spacebar buzzing on desktop/laptop devices when buzzer is live
  useEffect(() => {
    if (!canSpaceBuzz) return undefined;
    const onKeyDown = (e) => {
      if (e.code === 'Space' && !e.repeat) {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        e.preventDefault();
        handleBuzz();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canSpaceBuzz, handleBuzz]);

  if (sessionToken && !state) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-parchment">
        <ConfigBanner />
        {!online && <OfflineNotice compact onRetry={() => syncState(sessionToken)} />}
        <header className="bg-navy text-ivory px-4 py-3 border-b border-gold/40 flex items-center justify-between">
          <BrandLogo size={32} subtitle="Team Buzzer" />
          <SkeletonBlock className="h-6 w-16 bg-white/10!" />
        </header>
        <main className="flex-1 max-w-xl w-full mx-auto px-4 py-6 flex flex-col justify-between gap-6">
          {!online ? (
            <div className="flex-1 flex items-center justify-center">
              <OfflineNotice onRetry={() => syncState(sessionToken)} />
            </div>
          ) : (
            <>
              <div className="bg-ivory border border-gold/35 rounded-2xl p-5 space-y-3">
                <SkeletonBlock className="h-3.5 w-36" />
                <SkeletonBlock className="h-6 w-full" />
                <SkeletonBlock className="h-6 w-3/4" />
              </div>
              <div className="flex-1 flex items-center justify-center">
                <SkeletonBlock className="w-[clamp(11.5rem,min(66vw,38dvh),19rem)] h-[clamp(11.5rem,min(66vw,38dvh),19rem)] rounded-full" />
              </div>
              <SkeletonBlock className="h-3 w-56 mx-auto" />
            </>
          )}
        </main>
      </div>
    );
  }

  if (!sessionToken || !state) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-parchment">
        <ConfigBanner />
        {!online && <OfflineNotice compact />}
        <header className="bg-navy text-ivory px-4 py-3 border-b border-gold/40 flex items-center justify-between">
          <Link to="/">
            <BrandLogo size={32} subtitle="Team Buzzer" />
          </Link>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className="inline-flex items-center gap-1 text-xs font-medium text-parchment hover:text-gold cursor-pointer"
            >
              <Scroll size={15} /> Rules
            </button>
            <Link to="/scoreboard" className="text-xs font-medium text-gold hover:underline">
              Scoreboard
            </Link>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-ivory border border-gold/40 rounded-2xl shadow-md overflow-hidden">
            <div className="bg-navy text-ivory px-6 py-6 text-center border-b border-gold/30">
              <div className="w-12 h-12 rounded-2xl bg-gold/15 border border-gold/50 text-gold flex items-center justify-center mx-auto mb-3">
                <BellRinging size={26} weight="duotone" />
              </div>
              <h1 className="font-heritage text-2xl font-bold text-ivory">Team Buzzer Login</h1>
              <p className="text-xs text-parchment/80 mt-1">
                One active device is permitted per team
              </p>
            </div>

            <form onSubmit={handleLogin} className="p-6 space-y-4">
              {loginError && (
                <div className="p-3.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-sm">
                  {loginError}
                </div>
              )}

              {joinCodeInput && joinCodeStatus.valid === true && joinCodeStatus.competition && (
                <div className="p-3 rounded-xl bg-success/10 border border-success/35 text-xs text-success flex items-center justify-between gap-2">
                  <span>
                    QR Verified: <strong>{joinCodeStatus.competition.title}</strong>
                  </span>
                  <code className="font-mono font-bold px-2 py-0.5 rounded bg-success/15">
                    {joinCodeStatus.competition.join_code}
                  </code>
                </div>
              )}

              {joinCodeInput && joinCodeStatus.valid === false && (
                <div className="p-3 rounded-xl bg-danger/10 border border-danger/30 text-danger text-xs">
                  {joinCodeStatus.message}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate">
                    Competition Join Code
                  </label>
                  <span className="text-[11px] text-slate">From QR / optional</span>
                </div>
                <input
                  type="text"
                  autoComplete="off"
                  value={joinCodeInput}
                  onChange={(e) =>
                    setJoinCodeInput(
                      e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9]/g, '')
                        .slice(0, 12)
                    )
                  }
                  placeholder="Auto-filled from QR or leave blank"
                  className="w-full px-4 py-2.5 rounded-xl bg-parchment/50 border border-navy/20 text-navy font-mono font-semibold tracking-widest uppercase text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
                  Team Name
                </label>
                <input
                  type="text"
                  required
                  autoComplete="off"
                  value={teamNameInput}
                  onChange={(e) => setTeamNameInput(e.target.value)}
                  placeholder="Enter exact registered team name"
                  className="w-full px-4 py-3 rounded-xl bg-parchment/50 border border-navy/20 text-navy text-base focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
                  6-Digit Team PIN
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  className="w-full px-4 py-3.5 rounded-xl bg-navy text-gold font-mono font-bold tracking-[0.45em] text-center text-2xl border border-gold/40 focus:outline-none focus:ring-2 focus:ring-gold/40"
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                size="xl"
                className="w-full"
                disabled={loggingIn || !isSupabaseConfigured || !online}
              >
                {!online
                  ? 'Offline — Waiting for Network'
                  : loggingIn
                  ? 'Connecting Device…'
                  : 'Connect Team Buzzer'}
              </Button>
            </form>
          </div>
        </main>
        <CompetitionRulesModal
          open={rulesOpen}
          onClose={() => setRulesOpen(false)}
          competitionTitle={publicPreview.competition?.title}
          rulesText={publicPreview.competition?.rules_text}
          rounds={publicPreview.rounds}
        />
      </div>
    );
  }

  const { team, competition, round, question } = state;
  const isPaused = competition.status === 'paused' || competition.buzzer_state === 'paused';
  const isCompleted = competition.status === 'completed';
  const isExcluded = Boolean(
    team.is_excluded || competition.excluded_team_ids?.includes(team.id)
  );
  const iWon = competition.winning_team_id === team.id;
  const someoneElseWon =
    Boolean(competition.winning_team_id) && competition.winning_team_id !== team.id;
  const isOpen =
    competition.status === 'active' &&
    competition.buzzer_state === 'open' &&
    Boolean(competition.active_question_id || question) &&
    !competition.winning_team_id &&
    !isExcluded;

  let uiMode = 'waiting';
  if (isCompleted) uiMode = 'locked';
  else if (iWon) uiMode = 'won';
  else if (isExcluded) uiMode = 'excluded';
  else if (isPaused || someoneElseWon || competition.buzzer_state === 'locked') uiMode = 'locked';
  else if (isOpen) uiMode = 'active';

  const buttonConfig = {
    waiting: {
      bg: 'bg-[radial-gradient(circle_at_35%_28%,#9E9588,#72695D)] text-ivory border-2 border-gold/45 shadow-[inset_0_2px_8px_rgba(255,255,255,0.2),0_4px_12px_rgba(23,36,58,0.25)]',
      bezel: 'bg-navy border-gold/50',
      domeWord: isPaused ? 'PAUSED' : 'WAIT',
      title: isPaused ? 'COMPETITION PAUSED' : 'WAITING',
      subtitle: question ? 'Stand by for the Quizmaster to open buzzers' : 'Waiting for the next question',
      readoutColor: 'text-navy',
      Icon: isPaused ? PauseCircle : HourglassMedium,
      disabled: true,
    },
    active: {
      bg: 'bg-[radial-gradient(circle_at_35%_25%,#22B07B,#126B49)] text-ivory border-2 border-gold shadow-[0_7px_0_#0A4630,inset_0_2px_10px_rgba(255,255,255,0.28)] active:translate-y-1.5 active:shadow-[0_1px_0_#0A4630] buzzer-pulse',
      bezel: 'bg-navy border-gold',
      domeWord: buzzSubmitting ? 'SENDING' : 'BUZZ',
      title: buzzSubmitting ? 'SENDING…' : 'BUZZ IN!',
      subtitle: 'Tap the dome or press Spacebar',
      readoutColor: 'text-success',
      Icon: BellRinging,
      disabled: buzzSubmitting,
    },
    won: {
      bg: 'bg-[radial-gradient(circle_at_35%_25%,#1FA170,#0F5C3F)] text-ivory border-3 border-gold shadow-[inset_0_2px_12px_rgba(255,255,255,0.25),0_0_20px_rgba(198,161,91,0.35)]',
      bezel: 'bg-navy border-gold shadow-[0_0_24px_rgba(198,161,91,0.35)]',
      domeWord: 'FIRST',
      title: 'YOU BUZZED FIRST!',
      subtitle:
        lastBuzzResult?.response_ms != null
          ? `Server confirmed in ${lastBuzzResult.response_ms} ms — answer aloud`
          : 'Server confirmed — answer the Quizmaster now',
      readoutColor: 'text-success',
      Icon: CheckCircle,
      disabled: true,
    },
    excluded: {
      bg: 'bg-[radial-gradient(circle_at_35%_28%,#8A3C4C,#59212E)] text-ivory border-2 border-gold/45 shadow-[inset_0_3px_10px_rgba(0,0,0,0.28)] translate-y-0.5',
      bezel: 'bg-navy border-burgundy/70',
      domeWord: 'LOCKED',
      title: 'REBOUND LOCKED',
      subtitle: 'Excluded for this rebound attempt',
      readoutColor: 'text-burgundy',
      Icon: Prohibit,
      disabled: true,
    },
    locked: {
      bg: 'bg-[radial-gradient(circle_at_35%_28%,#E05454,#B22E2E)] text-ivory border-2 border-ivory/30 shadow-[inset_0_3px_10px_rgba(0,0,0,0.28)] translate-y-0.5',
      bezel: 'bg-navy border-danger/65',
      domeWord: isCompleted ? 'ENDED' : 'LOCKED',
      title: isCompleted ? 'QUIZ ENDED' : 'BUZZER LOCKED',
      subtitle: someoneElseWon
        ? `${competition.winning_team_name || 'Another team'} buzzed first`
        : isPaused
        ? 'Quizmaster paused the round'
        : 'Locked by Quizmaster',
      readoutColor: 'text-danger',
      Icon: Lock,
      disabled: true,
    },
  };

  const currentBtn = buttonConfig[uiMode];
  const BtnIcon = currentBtn.Icon;

  const statusMeta = {
    waiting: { label: 'Standby', dot: 'bg-neutral', badge: 'neutral' },
    active: { label: 'Buzzer Live', dot: 'bg-success', badge: 'success' },
    won: { label: 'Winner Confirmed', dot: 'bg-gold', badge: 'gold' },
    excluded: { label: 'Rebound Locked', dot: 'bg-burgundy', badge: 'burgundy' },
    locked: { label: 'Locked', dot: 'bg-danger', badge: 'danger' },
  }[uiMode];

  return (
    <div className="min-h-[100dvh] flex flex-col bg-parchment">
      <header className="bg-navy text-ivory px-4 py-3 border-b border-gold/45 shadow-xs">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <span className="font-heritage font-bold text-lg sm:text-xl text-ivory truncate">
                {team.name}
              </span>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-gold text-navy tabular-nums shrink-0 shadow-xs">
                {team.total_score} pts
              </span>
            </div>
            <p className="text-[11px] text-parchment/75 truncate mt-0.5">{competition.title}</p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              title={
                !online || syncError
                  ? 'Connection interrupted'
                  : pingMs > 350
                  ? `High latency (${pingMs}ms) — weak network may delay buzzes`
                  : `Connected (${pingMs ?? '—'}ms)`
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-mono border ${
                !online || syncError
                  ? 'bg-danger/25 text-[#FCA5A5] border-danger/45'
                  : pingMs > 350
                  ? 'bg-gold/25 text-gold border-gold/55'
                  : 'bg-success/25 text-[#86EFAC] border-success/45'
              }`}
            >
              {online && !syncError ? <WifiHigh size={15} /> : <WifiSlash size={15} />}
              {online && !syncError && pingMs != null && (
                <span>
                  {pingMs}ms{pingMs > 350 ? ' !' : ''}
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setStandingsOpen(true)}
              aria-label="View live standings"
              title="Live Standings"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-white/10 text-parchment hover:text-gold hover:bg-white/15 text-xs font-medium cursor-pointer transition-colors"
            >
              <Trophy size={16} />
              <span className="hidden sm:inline">Standings</span>
            </button>
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              aria-label="View competition rules"
              title="Competition Rules"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-white/10 text-parchment hover:text-gold hover:bg-white/15 text-xs font-medium cursor-pointer transition-colors"
            >
              <Scroll size={16} />
              <span className="hidden sm:inline">Rules</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setSoundEnabled((s) => {
                  const next = !s;
                  if (next) unlockAudio();
                  return next;
                })
              }
              aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
              title={soundEnabled ? 'Sound On' : 'Sound Muted'}
              className="p-2 rounded-lg bg-white/10 text-gold hover:bg-white/15 cursor-pointer transition-colors"
            >
              {soundEnabled ? <SpeakerHigh size={18} /> : <SpeakerSlash size={18} />}
            </button>
            <button
              type="button"
              onClick={() => setSignOutConfirmOpen(true)}
              aria-label="Disconnect team device"
              title="Disconnect device"
              className="p-2 rounded-lg bg-white/10 text-parchment hover:text-danger cursor-pointer transition-colors"
            >
              <SignOut size={18} />
            </button>
          </div>
        </div>
      </header>

      {!online && <OfflineNotice compact onRetry={() => syncState(sessionToken)} />}
      {syncError && online && (
        <div className="bg-danger text-ivory text-xs text-center py-1.5 px-4">{syncError}</div>
      )}

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-5 sm:py-7 flex flex-col justify-between gap-5">
        {/* Archival Question & Round Placard */}
        <div className="bg-ivory border border-gold/45 border-t-4 border-t-gold rounded-2xl p-4 sm:p-6 shadow-[0_6px_22px_rgba(23,36,58,0.06)] archival-placard">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${statusMeta.dot}`} />
              <span className="text-xs font-semibold uppercase tracking-[0.15em] text-slate truncate">
                {round ? `Round ${toRoman(round.round_number)}: ${round.title}` : 'Standby'}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Badge tone={statusMeta.badge}>{statusMeta.label}</Badge>
              {secondsLeft !== null && (
                <div className="flex items-center gap-1.5">
                  {isPaused && <Badge tone="danger">Paused</Badge>}
                  <CountdownRing
                    secondsLeft={secondsLeft}
                    totalSeconds={competition.question_timer_seconds}
                    size={44}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="archival-rule my-3" />

          {question ? (
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-2.5">
                <Badge tone="navy">Question #{question.question_number}</Badge>
                {question.historical_era && (
                  <Badge tone="burgundy">{question.historical_era}</Badge>
                )}
                <Badge tone="gold">+{question.points} pts</Badge>
              </div>
              <p className="font-heritage text-lg sm:text-2xl font-semibold text-navy leading-snug">
                {question.prompt}
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 py-1">
              <p className="font-heritage text-lg sm:text-xl text-slate leading-snug">
                Waiting for the Quizmaster to present the next historical question…
              </p>
              <button
                type="button"
                onClick={() => setRulesOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-burgundy/10 border border-burgundy/25 text-xs font-semibold text-burgundy hover:bg-burgundy/15 transition-colors cursor-pointer"
              >
                <Scroll size={14} /> Read Rules
              </button>
            </div>
          )}
        </div>

        {/* Podium Buzzer Console Card */}
        <div className="flex-1 flex flex-col items-center justify-center bg-ivory border border-gold/40 rounded-2xl p-6 sm:p-8 shadow-[0_6px_22px_rgba(23,36,58,0.05)] archival-placard">
          <div
            className={`p-3 sm:p-3.5 rounded-full border-2 shadow-[0_12px_28px_rgba(23,36,58,0.2)] transition-colors duration-200 ${currentBtn.bezel}`}
          >
            <button
              type="button"
              aria-label={currentBtn.title}
              disabled={currentBtn.disabled}
              onPointerDown={(e) => {
                if (currentBtn.disabled) return;
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                e.preventDefault();
                lastPointerBuzzAtRef.current = Date.now();
                handleBuzz();
              }}
              onClick={() => {
                if (currentBtn.disabled) return;
                if (Date.now() - lastPointerBuzzAtRef.current < 600) return;
                handleBuzz();
              }}
              className={`touch-buzzer w-[clamp(10.5rem,min(56vw,32dvh),15.5rem)] h-[clamp(10.5rem,min(56vw,32dvh),15.5rem)] rounded-full flex flex-col items-center justify-center gap-2 text-center px-4 transition-all duration-100 cursor-pointer disabled:cursor-not-allowed ${currentBtn.bg}`}
            >
              <BtnIcon size={36} weight="duotone" className="opacity-95 shrink-0 sm:w-11 sm:h-11" />
              <span className="font-heritage text-2xl sm:text-3xl font-bold tracking-[0.14em] leading-none">
                {currentBtn.domeWord}
              </span>
            </button>
          </div>

          <div className="archival-rule w-48 my-5" />

          {/* Clean Console Status Readout */}
          <div aria-live="polite" className="text-center space-y-1 max-w-md">
            <p className={`font-heritage text-xl sm:text-2xl font-bold tracking-tight ${currentBtn.readoutColor}`}>
              {currentBtn.title}
            </p>
            <p className="text-xs sm:text-sm text-slate">{currentBtn.subtitle}</p>
          </div>
        </div>
      </main>

      <CompetitionRulesModal
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        competitionTitle={competition?.title}
        rulesText={competition?.rules_text}
        rounds={state?.rounds_summary || publicPreview.rounds}
      />

      <StandingsModal
        open={standingsOpen}
        onClose={() => setStandingsOpen(false)}
        competitionId={competition?.id}
        competitionTitle={competition?.title}
        highlightTeamId={team?.id}
      />

      <ConfirmModal
        open={signOutConfirmOpen}
        onClose={() => setSignOutConfirmOpen(false)}
        title="Disconnect Team Device"
        message={`Disconnect "${team?.name}" from this browser? You will need your Team Name and 6-digit PIN to reconnect.`}
        confirmLabel="Disconnect"
        onConfirm={handleSignOut}
      />
    </div>
  );
}
