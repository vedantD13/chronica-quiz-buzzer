import React, { useEffect, useState, useCallback } from 'react';
import { ArrowsClockwise } from '@phosphor-icons/react';
import { useCompetition } from '../../contexts/CompetitionContext';
import { fetchActivityLogs } from '../../services/competitionService';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { EmptyState } from '../../components/ui/EmptyState';

export function AdminLogsPage() {
  const { competitionId } = useCompetition();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadLogs = useCallback(async (compId) => {
    setLoading(true);
    setError('');
    try {
      const rows = await fetchActivityLogs(compId || null, 200);
      setLogs(rows);
    } catch (err) {
      setError(err.message || 'Failed to load activity logs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLogs(competitionId);
  }, [competitionId, loadLogs]);

  const toneForAction = (action) => {
    if (action.includes('WON') || action.includes('CONNECTED') || action.includes('POSITIVE'))
      return 'success';
    if (action.includes('PAUSE') || action.includes('REVOKED') || action.includes('NEGATIVE'))
      return 'danger';
    if (action.includes('BUZZER') || action.includes('QUESTION')) return 'gold';
    return 'navy';
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Activity & Connection Audit Trail"
          subtitle={`${logs.length} most recent server-recorded events`}
          action={
            <Button variant="outline" size="sm" onClick={() => loadLogs(competitionId)}>
              <ArrowsClockwise size={15} /> Refresh
            </Button>
          }
        />
        <CardBody className="p-0 overflow-x-auto">
          {error ? (
            <div className="m-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          ) : null}
          {loading ? (
            <SkeletonRows rows={5} />
          ) : logs.length === 0 ? (
            <EmptyState
              variant="scroll"
              title="No Activity Recorded Yet"
              description="Team logins, device lock releases, buzzer wins, and score adjustments will appear here automatically."
            />
          ) : (
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-parchment/70 text-xs uppercase text-slate border-b border-parchment-dark">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-parchment-dark">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-parchment/40">
                    <td className="px-4 py-3 text-slate whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-navy capitalize">{log.actor_type}</span>
                      {log.actor_name && (
                        <span className="text-slate block text-xs">{log.actor_name}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={toneForAction(log.action)}>{log.action}</Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate max-w-md truncate">
                      {JSON.stringify(log.details)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
