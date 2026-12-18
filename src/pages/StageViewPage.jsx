import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Trophy, BellRinging, PauseCircle, ArrowsOut, ArrowsIn, QrCode } from '@phosphor-icons/react';
import { BrandMark } from '../components/ui/BrandLogo';
import { CountdownRing } from '../components/ui/CountdownRing';
import { OfflineNotice } from '../components/ui/EmptyState';
import { QrJoinModal } from '../components/ui/QrJoinModal';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  fetchActiveOrLatestCompetition,
  fetchPublicTeams,
  fetchPublicQuestions,
  fetchRounds,
  fetchScores,
  fetchServerClockOffset,
  getRoomBroadcastTopic,
} from '../services/competitionService';
import { buildLeaderboardRows } from '../lib/exportUtils';
import { toRoman } from '../lib/roman';
import { Badge } from '../components/ui/Badge';

export function StageViewPage() {
  const [competition, setCompetition] = useState(null);
  const [teams, setTeams] = useState([]);
  const [rounds, setRounds] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [scores, setScores] = useState([]);
  const [secondsLeft, setSecondsLeft] = useState(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const serverOffsetRef = useRef(0);
  const competitionRef = useRef(null);
  const isOnline = useNetworkStatus();

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement?.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen blocks in restricted embeds
    }
  };

  const loadAll = useCallback(async () => {
    const comp = await fetchActiveOrLatestCompetition();
    competitionRef.current = comp;
    setCompetition(comp);
    if (!comp) return;
    const [tRows, rRows, qRows, sRows] = await Promise.all([
      fetchPublicTeams(comp.id),
      fetchRounds(comp.id),
      fetchPublicQuestions(comp.id),
      fetchScores(comp.id),
    ]);
    setTeams(tRows);
    setRounds(rRows);
    setQuestions(qRows);
    setScores(sRows);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return undefined;
    loadAll();

    const syncClock = () => {
      fetchServerClockOffset()
        .then((offset) => {
          serverOffsetRef.current = offset;
        })
        .catch(() => {});
    };
    syncClock();

    const channel = supabase
      .channel('stage-projector-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'competitions' }, (payload) => {
        const next = payload?.new;
        if (payload?.eventType === 'UPDATE' && next) {
          const prev = competitionRef.current;
          if (!prev || prev.id !== next.id) {
            loadAll();
            return;
          }
          if (next.active_question_id && prev.active_question_id !== next.active_question_id) {
            fetchPublicQuestions(next.id).then(setQuestions).catch(() => {});
            fetchPublicTeams(next.id).then(setTeams).catch(() => {});
          }
          const merged = { ...prev, ...next };
          competitionRef.current = merged;
          setCompetition(merged);
        } else {
          loadAll();
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rounds' }, (payload) => {
        const compId = payload?.new?.competition_id || payload?.old?.competition_id;
        if (compId) {
          fetchRounds(compId).then(setRounds).catch(() => {});
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'scores' }, (payload) => {
        const compId = payload?.new?.competition_id || payload?.old?.competition_id;
        if (compId) {
          fetchScores(compId).then(setScores).catch(() => {});
        } else {
          loadAll();
        }
      })
      .subscribe();

    const clockTimer = setInterval(syncClock, 60000);
    return () => {
      clearInterval(clockTimer);
      supabase.removeChannel(channel);
    };
  }, [loadAll]);

  const activeCompId = competition?.id;
  useEffect(() => {
    if (!activeCompId || !isSupabaseConfigured || !supabase) return undefined;
    const roomChannel = supabase
      .channel(getRoomBroadcastTopic(activeCompId))
      .on('broadcast', { event: 'STATE_SYNC' }, ({ payload }) => {
        if (!payload?.competitionPatch) return;
        const prev = competitionRef.current;
        if (!prev || prev.id !== activeCompId) return;
        const merged = { ...prev, ...payload.competitionPatch };
        competitionRef.current = merged;
        setCompetition(merged);
        if (payload.question?.id) {
          setQuestions((prevQs) =>
            prevQs.some((q) => q.id === payload.question.id)
              ? prevQs
              : [...prevQs, payload.question]
          );
        }
      })
      .on('broadcast', { event: 'BUZZ_CLAIMED' }, ({ payload }) => {
        if (!payload?.winning_team_id) return;
        const prev = competitionRef.current;
        if (!prev || prev.id !== activeCompId) return;
        if (payload.buzz_epoch != null && payload.buzz_epoch < prev.buzz_epoch) return;
        const merged = {
          ...prev,
          buzzer_state: 'locked',
          winning_team_id: payload.winning_team_id,
        };
        competitionRef.current = merged;
        setCompetition(merged);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(roomChannel);
    };
  }, [activeCompId]);

  useEffect(() => {
    if (!competition) {
      setSecondsLeft(null);
      return undefined;
    }
    if (competition.status === 'paused' && competition.remaining_seconds_on_pause != null) {
      setSecondsLeft(competition.remaining_seconds_on_pause);
      return undefined;
    }
    if (
      !competition.question_started_at ||
      !competition.question_timer_seconds ||
      competition.status !== 'active'
    ) {
      setSecondsLeft(null);
      return undefined;
    }
    const tick = () => {
      const nowSynced = Date.now() + serverOffsetRef.current;
      const elapsed = Math.floor(
        (nowSynced - new Date(competition.question_started_at).getTime()) / 1000
      );
      setSecondsLeft(Math.max(0, competition.question_timer_seconds - elapsed));
    };
    tick();
    const t = setInterval(tick, 400);
    return () => clearInterval(t);
  }, [
    competition?.question_started_at,
    competition?.question_timer_seconds,
    competition?.remaining_seconds_on_pause,
    competition?.status,
  ]);

  const activeRound = rounds.find((r) => r.id === competition?.active_round_id) || null;
  const activeQuestion =
    questions.find((q) => q.id === competition?.active_question_id) || null;
  const winningTeam = teams.find((t) => t.id === competition?.winning_team_id) || null;
  const leaderboard = useMemo(
    () => buildLeaderboardRows(teams, rounds, scores),
    [teams, rounds, scores]
  );

  return (
    <div className="min-h-[100dvh] bg-navy text-ivory flex flex-col">
      {!isOnline && <OfflineNotice compact onRetry={loadAll} />}
      <div className="flex-1 flex flex-col p-4 sm:p-8 lg:p-10">
      {/* Top Auditorium Banner */}
      <header className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-gold/30">
        <div className="flex items-center gap-4">
          <BrandMark size={48} />
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-gold font-semibold">
              Chronica Stage Projection
            </p>
            <h1 className="font-heritage text-2xl sm:text-4xl font-bold text-ivory">
              {competition?.title || 'History Quiz Competition'}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {secondsLeft !== null && (
            <CountdownRing
              secondsLeft={secondsLeft}
              totalSeconds={competition?.question_timer_seconds}
              size={68}
              darkSurface
            />
          )}
          {competition?.status === 'paused' && (
            <Badge tone="danger" className="text-sm px-4 py-1.5">
              <PauseCircle size={16} weight="fill" /> PAUSED
            </Badge>
          )}
          <button
            type="button"
            onClick={() => setQrOpen(true)}
            title="Show Team Join QR Code"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 border border-gold/30 text-xs font-semibold text-gold hover:bg-white/15 transition-colors cursor-pointer"
          >
            <QrCode size={16} />
            <span className="hidden sm:inline">Join QR</span>
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            className="p-2 rounded-xl bg-white/10 border border-gold/30 text-parchment hover:text-gold hover:bg-white/15 transition-colors cursor-pointer"
          >
            {isFullscreen ? <ArrowsIn size={17} /> : <ArrowsOut size={17} />}
          </button>
        </div>
      </header>

      {/* Main Projection Grid */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-8 pt-8 items-stretch">
        {/* Question & Winning Team Spotlight */}
        <section className="lg:col-span-2 flex flex-col justify-between gap-6">
          <div className="flex-1 bg-ivory text-navy rounded-3xl border-2 border-gold/60 p-8 sm:p-12 flex flex-col justify-center shadow-xl archival-placard">
            {activeRound && (
              <p className="text-sm font-bold uppercase tracking-[0.2em] text-burgundy mb-3">
                Round {toRoman(activeRound.round_number)}: {activeRound.title}
              </p>
            )}
            {activeQuestion ? (
              <>
                <div className="flex flex-wrap gap-2.5 mb-5">
                  <Badge tone="navy" className="text-sm px-3 py-1">
                    Question #{activeQuestion.question_number}
                  </Badge>
                  {activeQuestion.historical_era && (
                    <Badge tone="burgundy" className="text-sm px-3 py-1">
                      {activeQuestion.historical_era}
                    </Badge>
                  )}
                  <Badge tone="gold" className="text-sm px-3 py-1">
                    +{activeQuestion.points} pts
                  </Badge>
                </div>
                <p className="font-heritage text-3xl sm:text-5xl font-bold leading-tight text-navy">
                  {activeQuestion.prompt}
                </p>
              </>
            ) : (
              <p className="font-heritage text-3xl sm:text-4xl font-semibold text-slate text-center">
                Standby for the next historical question…
              </p>
            )}
          </div>

          {/* Winner Banner */}
          <div
            aria-live="polite"
            className={`rounded-2xl px-8 py-6 border-2 flex items-center justify-between gap-4 ${
              winningTeam
                ? 'bg-success text-ivory border-gold'
                : competition?.buzzer_state === 'open'
                ? 'bg-navy-light text-ivory border-success'
                : 'bg-navy-light/70 text-parchment/80 border-gold/25'
            }`}
          >
            <div>
              <p className="text-xs uppercase tracking-widest font-bold opacity-85">
                {winningTeam
                  ? 'First Buzzer Winner'
                  : competition?.buzzer_state === 'open'
                  ? 'Buzzers Active'
                  : 'Buzzer Status'}
              </p>
              <p className="font-heritage text-3xl sm:text-4xl font-bold mt-1">
                {winningTeam
                  ? winningTeam.name
                  : competition?.buzzer_state === 'open'
                  ? 'Buzzers Open — Waiting for First Press'
                  : 'Standby'}
              </p>
            </div>
            <BellRinging size={42} weight="fill" className="text-gold shrink-0" />
          </div>
        </section>

        {/* Top Standings Sidebar */}
        <aside className="bg-navy-light border border-gold/35 rounded-3xl p-6 flex flex-col">
          <div className="flex items-center gap-2.5 pb-4 border-b border-gold/25">
            <Trophy size={24} weight="duotone" className="text-gold" />
            <h2 className="font-heritage text-2xl font-bold text-gold">Live Standings</h2>
          </div>

          <div className="mt-5 space-y-3 flex-1">
            {leaderboard.slice(0, 6).map((row) => (
              <div
                key={row.teamId}
                className={`flex items-center justify-between px-4 py-3.5 rounded-2xl border ${
                  row.rank === 1
                    ? 'bg-gold text-navy border-ivory font-bold'
                    : 'bg-navy/70 text-ivory border-gold/20'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-heritage text-xl font-bold w-8">#{row.rank}</span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-lg">{row.teamName}</p>
                    <p
                      className={`text-xs truncate ${
                        row.rank === 1 ? 'text-navy/80' : 'text-parchment/70'
                      }`}
                    >
                      {row.institution}
                    </p>
                  </div>
                </div>
                <span className="font-heritage text-2xl font-bold tabular-nums pl-3">
                  {row.grandTotal}
                </span>
              </div>
            ))}
            {leaderboard.length === 0 && (
              <p className="text-parchment/70 text-sm text-center py-8">
                Standings appear once teams are registered.
              </p>
            )}
          </div>
        </aside>
      </main>
      </div>

      <QrJoinModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        competition={competition}
        competitionTitle={competition?.title}
      />
    </div>
  );
}
