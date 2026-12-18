import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { FileXls, FilePdf, SlidersHorizontal } from '@phosphor-icons/react';
import { supabase } from '../../lib/supabase';
import { useCompetition } from '../../contexts/CompetitionContext';
import { toRoman } from '../../lib/roman';
import {
  fetchAdminTeams,
  fetchRounds,
  fetchScores,
  fetchScoreTransactions,
  recordScore,
} from '../../services/competitionService';
import {
  buildLeaderboardRows,
  exportScoreboardToExcel,
  exportScoreboardToPdf,
} from '../../lib/exportUtils';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { SkeletonRows } from '../../components/ui/Skeleton';

export function AdminScoreboardPage() {
  const { competitionId, activeCompetition: activeComp } = useCompetition();
  const [teams, setTeams] = useState([]);
  const [rounds, setRounds] = useState([]);
  const [scores, setScores] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [form, setForm] = useState({
    teamId: '',
    roundId: '',
    transactionType: 'manual_adjustment',
    amount: 10,
    reason: '',
  });

  const loadAll = useCallback(async (compId) => {
    if (!compId) {
      setTeams([]);
      setRounds([]);
      setScores([]);
      setTransactions([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [tRows, rRows, sRows, txRows] = await Promise.all([
        fetchAdminTeams(compId),
        fetchRounds(compId),
        fetchScores(compId),
        fetchScoreTransactions(compId, 80),
      ]);
      setTeams(tRows);
      setRounds(rRows);
      setScores(sRows);
      setTransactions(txRows);
      setForm((prev) => ({
        ...prev,
        teamId: prev.teamId && tRows.some((t) => t.id === prev.teamId) ? prev.teamId : tRows[0]?.id || '',
        roundId: prev.roundId && rRows.some((r) => r.id === prev.roundId) ? prev.roundId : rRows[0]?.id || '',
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setSuccess('');
    setError('');
    if (!competitionId) {
      setTeams([]);
      setRounds([]);
      setScores([]);
      setTransactions([]);
      setLoading(false);
      return undefined;
    }
    loadAll(competitionId);

    const channel = supabase
      .channel(`admin-scores-${competitionId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'scores', filter: `competition_id=eq.${competitionId}` },
        () => {
          Promise.all([fetchScores(competitionId), fetchScoreTransactions(competitionId, 80)])
            .then(([sRows, txRows]) => {
              setScores(sRows);
              setTransactions(txRows);
            })
            .catch(() => {});
        }
      )
      .subscribe();

    return () => supabase.removeChannel(channel);
  }, [competitionId, loadAll]);

  const handleExport = async (kind) => {
    setError('');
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
      setError(err.message || 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  const handleAdjustScore = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await recordScore({
        competitionId,
        roundId: form.roundId,
        teamId: form.teamId,
        transactionType: form.transactionType,
        amount: Number(form.amount),
        reason: form.reason,
      });
      setSuccess('Score ledger updated successfully.');
      setForm((prev) => ({ ...prev, reason: '' }));
      await loadAll(competitionId);
    } catch (err) {
      setError(err.message);
    }
  };

  const leaderboard = useMemo(
    () => buildLeaderboardRows(teams, rounds, scores),
    [teams, rounds, scores]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate">
          Award bonuses, apply negative marks, perform audited corrections, and export results.
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            size="sm"
            variant="outline"
            disabled={leaderboard.length === 0 || Boolean(exporting)}
            onClick={() => handleExport('excel')}
          >
            <FileXls size={16} className="text-success" />
            {exporting === 'excel' ? 'Exporting…' : 'Export Excel'}
          </Button>
          <Button
            size="sm"
            variant="navy"
            disabled={leaderboard.length === 0 || Boolean(exporting)}
            onClick={() => handleExport('pdf')}
          >
            <FilePdf size={16} className="text-gold" />
            {exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-danger/10 border border-danger/30 text-danger text-sm">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3 rounded-xl bg-success/10 border border-success/30 text-success text-sm">
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-1">
          <CardHeader
            title="Manual Score Entry"
            subtitle="All adjustments are recorded in the immutable ledger"
          />
          <CardBody>
            <form onSubmit={handleAdjustScore} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate mb-1">
                  Team
                </label>
                <select
                  required
                  value={form.teamId}
                  onChange={(e) => setForm({ ...form, teamId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
                >
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate mb-1">
                  Round
                </label>
                <select
                  required
                  value={form.roundId}
                  onChange={(e) => setForm({ ...form, roundId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
                >
                  {rounds.map((r) => (
                    <option key={r.id} value={r.id}>
                      Round {toRoman(r.round_number)}: {r.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate mb-1">
                    Type
                  </label>
                  <select
                    value={form.transactionType}
                    onChange={(e) => setForm({ ...form, transactionType: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
                  >
                    <option value="positive">Positive (+)</option>
                    <option value="bonus">Bonus (+)</option>
                    <option value="negative">Negative (-)</option>
                    <option value="manual_adjustment">Correction (±)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate mb-1">
                    Points
                  </label>
                  <input
                    type="number"
                    required
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate mb-1">
                  Reason / Audit Note *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Judge appeal accepted"
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={!form.teamId || !form.roundId}
              >
                <SlidersHorizontal size={16} /> Record Score Transaction
              </Button>
            </form>
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Round-Wise Standings" subtitle="Current rankings" />
          <CardBody className="p-0 overflow-x-auto">
            {loading ? (
              <SkeletonRows rows={4} />
            ) : leaderboard.length === 0 ? (
              <EmptyState
                variant="trophy"
                title="No Standings Yet"
                description="Register teams and record scores in rounds to populate the leaderboard."
              />
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-navy text-gold text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3">Rank</th>
                    <th className="px-4 py-3">Team</th>
                    {rounds.map((r) => (
                      <th key={r.id} className="px-3 py-3 text-center">
                        R{toRoman(r.round_number)}
                      </th>
                    ))}
                    <th className="px-4 py-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-parchment-dark">
                  {leaderboard.map((row) => (
                    <tr key={row.teamId}>
                      <td className="px-4 py-3 font-heritage font-bold">#{row.rank}</td>
                      <td className="px-4 py-3 font-semibold text-navy">{row.teamName}</td>
                      {rounds.map((r) => (
                        <td key={r.id} className="px-3 py-3 text-center tabular-nums">
                          {row.roundScores[r.id] ?? 0}
                        </td>
                      ))}
                      <td className="px-4 py-3 text-right font-heritage font-bold text-lg text-navy tabular-nums">
                        {row.grandTotal}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Score Audit Ledger"
          subtitle="Chronological log of every point award, penalty, and manual correction"
        />
        <CardBody className="p-0 overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-parchment/70 text-xs uppercase text-slate border-b border-parchment-dark">
              <tr>
                <th className="px-4 py-2.5">Time</th>
                <th className="px-4 py-2.5">Team</th>
                <th className="px-4 py-2.5">Round</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Delta</th>
                <th className="px-4 py-2.5">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-parchment-dark">
              {transactions.map((tx) => {
                const t = teams.find((x) => x.id === tx.team_id);
                const r = rounds.find((x) => x.id === tx.round_id);
                return (
                  <tr key={tx.id}>
                    <td className="px-4 py-2.5 text-slate whitespace-nowrap">
                      {new Date(tx.created_at).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-navy">{t?.name || 'Team'}</td>
                    <td className="px-4 py-2.5 text-slate">
                      {r ? `R${toRoman(r.round_number)}` : '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge
                        tone={
                          tx.amount > 0 ? 'success' : tx.amount < 0 ? 'danger' : 'neutral'
                        }
                      >
                        {tx.transaction_type}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono font-bold">
                      {tx.amount > 0 ? `+${tx.amount}` : tx.amount}
                    </td>
                    <td className="px-4 py-2.5 text-slate">{tx.reason || '—'}</td>
                  </tr>
                );
              })}
              {transactions.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate">
                    No score transactions yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardBody>
      </Card>
    </div>
  );
}
