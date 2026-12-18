import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Trophy, FileXls, FilePdf, Medal, Crown } from '@phosphor-icons/react';
import { PublicHeader } from '../components/layout/PublicHeader';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { CompetitionSelector } from '../components/ui/CompetitionSelector';
import { SkeletonRows, SkeletonBlock } from '../components/ui/Skeleton';
import { EmptyState, OfflineNotice } from '../components/ui/EmptyState';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { toRoman } from '../lib/roman';
import {
  fetchCompetitions,
  fetchPublicTeams,
  fetchRounds,
  fetchScores,
} from '../services/competitionService';
import {
  buildLeaderboardRows,
  exportScoreboardToExcel,
  exportScoreboardToPdf,
} from '../lib/exportUtils';

export function ScoreboardPage() {
  const [competitions, setCompetitions] = useState([]);
  const [competitionId, setCompetitionId] = useState('');
  const [teams, setTeams] = useState([]);
  const [rounds, setRounds] = useState([]);
  const [scores, setScores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(null);
  const [exportError, setExportError] = useState('');
  const isOnline = useNetworkStatus();

  const loadScoreboard = useCallback(async (compId) => {
    if (!compId) return;
    const [tRows, rRows, sRows] = await Promise.all([
      fetchPublicTeams(compId),
      fetchRounds(compId),
      fetchScores(compId),
    ]);
    setTeams(tRows);
    setRounds(rRows);
    setScores(sRows);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return undefined;
    }
    fetchCompetitions()
      .then((list) => {
        setCompetitions(list);
        const init = list.find((c) => c.status === 'active')?.id || list[0]?.id || '';
        setCompetitionId(init);
      })
      .catch((err) => {
        setExportError(err.message || 'Failed to load competitions.');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!competitionId) {
      setTeams([]);
      setRounds([]);
      setScores([]);
      return undefined;
    }
    if (!supabase) return undefined;
    loadScoreboard(competitionId).catch((err) => {
      setExportError(err.message || 'Failed to load scoreboard.');
    });

    const channel = supabase
      .channel(`public-scoreboard-${competitionId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'scores', filter: `competition_id=eq.${competitionId}` },
        () => {
          fetchScores(competitionId).then(setScores).catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rounds', filter: `competition_id=eq.${competitionId}` },
        () => {
          fetchRounds(competitionId).then(setRounds).catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'competitions', filter: `id=eq.${competitionId}` },
        (payload) => {
          if (payload?.eventType === 'UPDATE' && payload?.new) {
            setCompetitions((prev) =>
              prev.map((c) => (c.id === payload.new.id ? { ...c, ...payload.new } : c))
            );
          } else {
            fetchCompetitions().then(setCompetitions).catch(() => {});
          }
          fetchPublicTeams(competitionId).then(setTeams).catch(() => {});
        }
      )
      .subscribe();

    const teamRefreshTimer = setInterval(() => {
      fetchPublicTeams(competitionId).then(setTeams).catch(() => {});
    }, 20000);

    return () => {
      clearInterval(teamRefreshTimer);
      supabase.removeChannel(channel);
    };
  }, [competitionId, loadScoreboard]);

  const handleExport = async (kind) => {
    setExportError('');
    setExporting(kind);
    try {
      if (kind === 'excel') {
        await exportScoreboardToExcel({
          competitionTitle: activeComp?.title,
          rounds,
          leaderboardRows: leaderboard,
        });
      } else {
        await exportScoreboardToPdf({
          competitionTitle: activeComp?.title,
          rounds,
          leaderboardRows: leaderboard,
        });
      }
    } catch (err) {
      setExportError(err.message || 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  const activeComp = competitions.find((c) => c.id === competitionId) || null;
  const leaderboard = useMemo(
    () => buildLeaderboardRows(teams, rounds, scores),
    [teams, rounds, scores]
  );

  const getPodiumStyle = (idx) => {
    if (idx === 0) {
      return {
        card: 'bg-navy text-ivory border-2 border-gold shadow-md archival-placard',
        badge: 'gold',
        score: 'text-gold',
        sub: 'text-parchment/75',
        label: 'First Place',
      };
    }
    if (idx === 1) {
      return {
        card: 'bg-ivory text-navy border-2 border-slate/40 archival-placard',
        badge: 'navy',
        score: 'text-navy',
        sub: 'text-slate',
        label: 'Second Place',
      };
    }
    return {
      card: 'bg-ivory text-navy border-2 border-burgundy/40 archival-placard',
      badge: 'burgundy',
      score: 'text-burgundy',
      sub: 'text-slate',
      label: 'Third Place',
    };
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-parchment">
      <PublicHeader />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-burgundy text-xs font-semibold uppercase tracking-[0.18em]">
              <Trophy size={15} weight="fill" />
              <span>
                {activeComp?.status === 'completed'
                  ? 'Certified Final Standings'
                  : 'Live Official Standings'}
              </span>
            </div>
            <h1 className="font-heritage text-3xl sm:text-4xl font-bold text-navy mt-1">
              {activeComp ? activeComp.title : 'Competition Scoreboard'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <CompetitionSelector
              competitions={competitions}
              selectedId={competitionId}
              onChange={setCompetitionId}
            />
            {leaderboard.length > 0 && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={Boolean(exporting)}
                  onClick={() => handleExport('excel')}
                >
                  <FileXls size={16} className="text-success" />
                  {exporting === 'excel' ? 'Exporting…' : 'Excel'}
                </Button>
                <Button
                  size="sm"
                  variant="navy"
                  disabled={Boolean(exporting)}
                  onClick={() => handleExport('pdf')}
                >
                  <FilePdf size={16} className="text-gold" />
                  {exporting === 'pdf' ? 'Exporting…' : 'PDF'}
                </Button>
              </>
            )}
          </div>
        </div>

        {exportError && (
          <div className="p-3 rounded-xl bg-danger/10 border border-danger/30 text-danger text-sm">
            {exportError}
          </div>
        )}

        {/* Final Certified Banner when Completed */}
        {activeComp?.status === 'completed' && leaderboard[0] && (
          <div className="rounded-2xl bg-navy text-ivory border-2 border-gold p-5 flex flex-wrap items-center justify-between gap-4 archival-placard">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-gold/15 border border-gold/50 text-gold flex items-center justify-center shrink-0">
                <Crown size={24} weight="duotone" />
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-[0.2em] text-gold font-semibold">
                  Competition Concluded — Official Champion
                </p>
                <p className="font-heritage text-2xl font-bold text-ivory">
                  {leaderboard[0].teamName} ({leaderboard[0].grandTotal} pts)
                </p>
              </div>
            </div>
            <Badge tone="gold">FINAL RESULTS</Badge>
          </div>
        )}

        {/* Top 3 Podium Hierarchy */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="bg-ivory border border-gold/30 rounded-2xl p-5 space-y-3">
                <SkeletonBlock className="h-5 w-28" />
                <SkeletonBlock className="h-7 w-40" />
                <SkeletonBlock className="h-3 w-24" />
              </div>
            ))}
          </div>
        ) : (
          leaderboard.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {leaderboard.slice(0, 3).map((row, idx) => {
                const style = getPodiumStyle(idx);
                return (
                  <div key={row.teamId} className={`rounded-2xl p-5 ${style.card}`}>
                    <div className="flex items-center justify-between">
                      <Badge tone={style.badge}>
                        <Medal size={13} weight="fill" /> #{row.rank} • {style.label}
                      </Badge>
                      <span
                        className={`font-heritage text-3xl font-bold tabular-nums ${style.score}`}
                      >
                        {row.grandTotal}
                      </span>
                    </div>
                    <div className="archival-rule my-3" />
                    <h2 className="font-heritage text-xl font-bold truncate">{row.teamName}</h2>
                    <p className={`text-xs mt-0.5 ${style.sub}`}>{row.institution}</p>
                  </div>
                );
              })}
            </div>
          )
        )}

        {/* Full Round-Wise Leaderboard Table */}
        <Card>
          <CardHeader
            title={
              activeComp?.status === 'completed'
                ? 'Final Competition Rankings'
                : 'Round-by-Round Leaderboard'
            }
            subtitle="Scores update live as the Quizmaster records answers and bonuses"
          />
          <CardBody className="p-0">
            {!isOnline && leaderboard.length === 0 ? (
              <OfflineNotice onRetry={() => loadScoreboard(competitionId)} />
            ) : loading ? (
              <SkeletonRows rows={4} />
            ) : leaderboard.length === 0 ? (
              <EmptyState
                variant="trophy"
                title="No Standings Recorded Yet"
                description="Standings and round-by-round totals will appear live once teams are registered and questions are scored."
              />
            ) : (
              <>
                {/* Mobile Leaderboard Cards */}
                <div className="md:hidden divide-y divide-parchment-dark">
                  {leaderboard.map((row) => (
                    <div
                      key={row.teamId}
                      className={`p-4 space-y-2 ${row.rank === 1 ? 'bg-gold/10' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-heritage text-lg font-bold text-navy shrink-0">
                            #{row.rank}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-navy truncate">{row.teamName}</p>
                            <p className="text-xs text-slate truncate">{row.institution}</p>
                          </div>
                        </div>
                        <span className="font-heritage text-2xl font-bold text-navy tabular-nums shrink-0">
                          {row.grandTotal}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2 text-xs">
                        {rounds.map((r) => (
                          <span
                            key={r.id}
                            className="px-2 py-0.5 rounded bg-parchment border border-parchment-dark text-navy tabular-nums"
                          >
                            R{toRoman(r.round_number)}: {row.roundScores[r.id] ?? 0}
                          </span>
                        ))}
                        <span className="px-2 py-0.5 rounded bg-success/10 text-success tabular-nums">
                          +{row.bonusPoints} bonus
                        </span>
                        {row.penaltyPoints > 0 && (
                          <span className="px-2 py-0.5 rounded bg-danger/10 text-danger tabular-nums">
                            -{row.penaltyPoints} pen
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                <thead className="bg-navy text-gold text-xs uppercase tracking-wider">
                  <tr>
                    <th className="px-5 py-3.5">Rank</th>
                    <th className="px-5 py-3.5">Team</th>
                    {rounds.map((r) => (
                      <th key={r.id} className="px-4 py-3.5 text-center whitespace-nowrap">
                        Round {toRoman(r.round_number)}
                      </th>
                    ))}
                    <th className="px-4 py-3.5 text-center">Bonus</th>
                    <th className="px-4 py-3.5 text-center">Penalty</th>
                    <th className="px-5 py-3.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-parchment-dark">
                  {leaderboard.map((row) => (
                    <tr
                      key={row.teamId}
                      className={row.rank === 1 ? 'bg-gold/12 font-medium' : 'hover:bg-parchment/40'}
                    >
                      <td className="px-5 py-4 font-heritage font-bold text-navy">#{row.rank}</td>
                      <td className="px-5 py-4">
                        <p className="font-semibold text-navy">{row.teamName}</p>
                        <p className="text-xs text-slate">{row.institution}</p>
                      </td>
                      {rounds.map((r) => (
                        <td key={r.id} className="px-4 py-4 text-center tabular-nums text-navy">
                          {row.roundScores[r.id] ?? 0}
                        </td>
                      ))}
                      <td className="px-4 py-4 text-center tabular-nums text-success">
                        +{row.bonusPoints}
                      </td>
                      <td className="px-4 py-4 text-center tabular-nums text-danger">
                        -{row.penaltyPoints}
                      </td>
                      <td className="px-5 py-4 text-right font-heritage text-xl font-bold text-navy tabular-nums">
                        {row.grandTotal}
                      </td>
                    </tr>
                  ))}
                </tbody>
                  </table>
                </div>
              </>
            )}
          </CardBody>
        </Card>
      </main>
    </div>
  );
}
