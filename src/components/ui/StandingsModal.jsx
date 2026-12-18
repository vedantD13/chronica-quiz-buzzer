import React, { useEffect, useState, useMemo } from 'react';
import { Trophy, Crown } from '@phosphor-icons/react';
import { Modal } from './Modal';
import { Badge } from './Badge';
import { SkeletonRows } from './Skeleton';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { fetchPublicTeams, fetchRounds, fetchScores } from '../../services/competitionService';
import { buildLeaderboardRows } from '../../lib/exportUtils';

export function StandingsModal({
  open,
  onClose,
  competitionId,
  competitionTitle,
  highlightTeamId,
}) {
  const [teams, setTeams] = useState([]);
  const [rounds, setRounds] = useState([]);
  const [scores, setScores] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !competitionId || !isSupabaseConfigured) return undefined;
    let active = true;
    setLoading(true);
    setError('');

    const load = () => {
      Promise.all([
        fetchPublicTeams(competitionId),
        fetchRounds(competitionId),
        fetchScores(competitionId),
      ])
        .then(([tRows, rRows, sRows]) => {
          if (!active) return;
          setTeams(tRows);
          setRounds(rRows);
          setScores(sRows);
        })
        .catch((err) => {
          if (active) setError(err.message || 'Unable to load standings.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };

    load();

    if (!supabase) return () => { active = false; };
    const channel = supabase
      .channel(`team-standings-${competitionId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'scores', filter: `competition_id=eq.${competitionId}` },
        () => {
          fetchScores(competitionId).then((rows) => active && setScores(rows)).catch(() => {});
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [open, competitionId]);

  const rows = useMemo(() => buildLeaderboardRows(teams, rounds, scores), [teams, rounds, scores]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Live Standings"
      subtitle={competitionTitle || 'Current competition leaderboard'}
      maxWidth="max-w-lg"
    >
      <div className="space-y-3">
        {error && (
          <div className="p-3 rounded-lg bg-danger/10 border border-danger/30 text-danger text-xs">
            {error}
          </div>
        )}

        {loading ? (
          <SkeletonRows rows={4} />
        ) : rows.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate">
            <Trophy size={28} className="mx-auto text-gold-dark mb-2 opacity-70" />
            Standings will appear once scores are recorded.
          </div>
        ) : (
          <div className="divide-y divide-parchment-dark border border-gold/30 rounded-xl overflow-hidden bg-parchment/30">
            {rows.map((row) => {
              const isMe = row.teamId === highlightTeamId;
              return (
                <div
                  key={row.teamId}
                  className={`flex items-center justify-between gap-3 px-4 py-3 ${
                    isMe ? 'bg-navy text-ivory' : 'bg-ivory text-navy'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        row.rank === 1
                          ? 'bg-gold text-navy'
                          : isMe
                          ? 'bg-white/15 text-gold'
                          : 'bg-parchment text-slate'
                      }`}
                    >
                      {row.rank === 1 ? <Crown size={14} weight="fill" /> : `#${row.rank}`}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold text-sm truncate">{row.teamName}</p>
                        {isMe && <Badge tone="gold">You</Badge>}
                      </div>
                      {row.institution && (
                        <p
                          className={`text-[11px] truncate ${
                            isMe ? 'text-parchment/75' : 'text-slate'
                          }`}
                        >
                          {row.institution}
                        </p>
                      )}
                    </div>
                  </div>
                  <span
                    className={`font-heritage text-lg font-bold tabular-nums shrink-0 ${
                      isMe ? 'text-gold' : 'text-navy'
                    }`}
                  >
                    {row.grandTotal} <span className="text-xs font-sans font-normal">pts</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
