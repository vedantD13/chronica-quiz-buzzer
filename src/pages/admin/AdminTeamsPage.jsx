import React, { useEffect, useState, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Plus,
  ArrowsClockwise,
  PencilSimple,
  Trash,
  DeviceMobile,
  LinkBreak,
  CheckCircle,
  Warning,
  Printer,
  QrCode,
} from '@phosphor-icons/react';
import { BrandMark } from '../../components/ui/BrandLogo';
import { useCompetition } from '../../contexts/CompetitionContext';
import {
  fetchAdminTeams,
  fetchTeamSessions,
  createTeam,
  updateTeam,
  deleteTeam,
  revokeTeamSession,
} from '../../services/competitionService';
import { supabase } from '../../lib/supabase';
import { generateUniqueSixDigitPin } from '../../lib/pin';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { EmptyState, OfflineNotice } from '../../components/ui/EmptyState';
import { QrJoinModal } from '../../components/ui/QrJoinModal';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';

export function AdminTeamsPage() {
  const { competitionId, activeCompetition, refreshCompetitions } = useCompetition();
  const [teams, setTeams] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState(null);
  const [form, setForm] = useState({ name: '', institution: '', pinCode: '', isActive: true });
  const [confirmTeam, setConfirmTeam] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const isOnline = useNetworkStatus();

  const loadData = useCallback(async (compId) => {
    if (!compId) {
      setTeams([]);
      setSessions([]);
      setLoading(false);
      return;
    }
    try {
      const [teamRows, sessionRows] = await Promise.all([
        fetchAdminTeams(compId),
        fetchTeamSessions(compId),
      ]);
      setTeams(teamRows);
      setSessions(sessionRows);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!competitionId) {
      setTeams([]);
      setSessions([]);
      setLoading(false);
      return undefined;
    }
    loadData(competitionId);

    const channel = supabase
      .channel(`admin-teams-${competitionId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'team_sessions',
          filter: `competition_id=eq.${competitionId}`,
        },
        () => fetchTeamSessions(competitionId).then(setSessions).catch(() => {})
      )
      .subscribe();

    const interval = setInterval(() => loadData(competitionId), 15000);
    const tickTimer = setInterval(() => setNowTick(Date.now()), 5000);
    return () => {
      clearInterval(interval);
      clearInterval(tickTimer);
      supabase.removeChannel(channel);
    };
  }, [competitionId, loadData]);

  const openCreateModal = () => {
    const existingPins = new Set(teams.map((t) => t.pin_code));
    setModalError('');
    setEditingTeam(null);
    setForm({
      name: '',
      institution: '',
      pinCode: generateUniqueSixDigitPin(existingPins),
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEditModal = (team) => {
    setModalError('');
    setEditingTeam(team);
    setForm({
      name: team.name,
      institution: team.institution || '',
      pinCode: team.pin_code,
      isActive: team.is_active,
    });
    setModalOpen(true);
  };

  const regeneratePin = () => {
    const existingPins = new Set(
      teams.filter((t) => t.id !== editingTeam?.id).map((t) => t.pin_code)
    );
    setForm((prev) => ({ ...prev, pinCode: generateUniqueSixDigitPin(existingPins) }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setModalError('');
    try {
      if (editingTeam) {
        await updateTeam(editingTeam.id, {
          name: form.name,
          institution: form.institution,
          pin_code: form.pinCode,
          is_active: form.isActive,
        });
      } else {
        await createTeam({
          competitionId,
          name: form.name,
          institution: form.institution,
          pinCode: form.pinCode,
        });
      }
      setModalOpen(false);
      await loadData(competitionId);
    } catch (err) {
      setModalError(err.message);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!confirmTeam) return;
    try {
      await deleteTeam(confirmTeam.id, competitionId, confirmTeam.name);
      await loadData(competitionId);
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirmTeam(null);
    }
  };

  const handleReleaseDevice = async (team) => {
    try {
      await revokeTeamSession(team.id, true);
      await loadData(competitionId);
    } catch (err) {
      setError(err.message);
    }
  };

  const activeSessionByTeam = new Map();
  for (const s of sessions) {
    if (s.status === 'active') {
      activeSessionByTeam.set(s.team_id, s);
    }
  }

  const joinCode = activeCompetition?.join_code || '';
  const buzzUrl =
    typeof window !== 'undefined'
      ? joinCode
        ? `${window.location.origin}/buzz?code=${encodeURIComponent(joinCode)}`
        : `${window.location.origin}/buzz`
      : '/buzz';

  return (
    <div className="space-y-6">
      <div className="print:hidden flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate">
          Register teams, issue unique 6-digit PINs, and manage single-device buzzer locks.
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          {competitionId && (
            <Button variant="outline" onClick={() => setQrOpen(true)}>
              <QrCode size={17} className="text-burgundy" /> Join QR & Code
            </Button>
          )}
          {teams.length > 0 && (
            <Button variant="outline" onClick={() => window.print()}>
              <Printer size={17} /> Print Credential Cards
            </Button>
          )}
          <Button variant="primary" disabled={!competitionId} onClick={openCreateModal}>
            <Plus size={17} weight="bold" /> Register Team
          </Button>
        </div>
      </div>

      {error && (
        <div className="print:hidden p-3.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-sm">
          {error}
        </div>
      )}

      {/* Interactive Table (hidden when printing) */}
      <Card className="print:hidden">
        <CardHeader
          title={`Registered Teams (${teams.length})`}
          subtitle="Each team can connect on exactly one device unless released for spare-device reassignment"
        />
        <CardBody className="p-0">
          {!isOnline && teams.length === 0 ? (
            <OfflineNotice onRetry={() => loadData(competitionId)} />
          ) : loading ? (
            <SkeletonRows rows={4} />
          ) : !competitionId ? (
            <EmptyState
              variant="crest"
              title="No Competition Selected"
              description="Create or select a competition on the Dashboard before registering teams."
            />
          ) : teams.length === 0 ? (
            <EmptyState
              variant="scroll"
              title="No Teams Registered Yet"
              description="Add participating teams to automatically generate their unique 6-digit buzzer PINs and printable credential cards."
              action={
                <Button variant="primary" onClick={openCreateModal}>
                  <Plus size={16} weight="bold" /> Register First Team
                </Button>
              }
            />
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-parchment-dark">
                {teams.map((team) => {
                  const session = activeSessionByTeam.get(team.id);
                  const secondsAgo = session
                    ? Math.max(0, Math.round((nowTick - new Date(session.last_seen_at).getTime()) / 1000))
                    : null;
                  const isLive = session && secondsAgo < 45;
                  return (
                    <div key={team.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-navy">{team.name}</p>
                          <p className="text-xs text-slate">{team.institution || 'Independent'}</p>
                        </div>
                        <code className="px-2.5 py-1 rounded-md bg-navy text-gold font-mono font-bold tracking-widest text-xs">
                          {team.pin_code}
                        </code>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {session ? (
                          <Badge tone={isLive ? 'success' : 'gold'}>
                            {isLive ? 'Connected' : `Idle (${secondsAgo}s)`}
                          </Badge>
                        ) : team.allow_reassignment ? (
                          <Badge tone="burgundy">Spare Ready</Badge>
                        ) : (
                          <Badge tone="neutral">Offline</Badge>
                        )}
                        <Badge tone={team.is_active ? 'success' : 'danger'}>
                          {team.is_active ? 'Active' : 'Disabled'}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {session && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleReleaseDevice(team)}
                          >
                            <LinkBreak size={14} /> Release
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEditModal(team)}
                        >
                          <PencilSimple size={14} /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmTeam(team)}
                        >
                          <Trash size={14} className="text-danger" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm">
              <thead className="bg-parchment/70 text-xs uppercase tracking-wider text-slate border-b border-parchment-dark">
                <tr>
                  <th className="px-5 py-3">Team</th>
                  <th className="px-5 py-3">6-Digit PIN</th>
                  <th className="px-5 py-3">Device Connection</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-parchment-dark">
                {teams.map((team) => {
                  const session = activeSessionByTeam.get(team.id);
                  const secondsAgo = session
                    ? Math.max(0, Math.round((nowTick - new Date(session.last_seen_at).getTime()) / 1000))
                    : null;
                  const isLive = session && secondsAgo < 45;

                  return (
                    <tr key={team.id} className="hover:bg-parchment/40">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-navy">{team.name}</p>
                        <p className="text-xs text-slate">{team.institution || 'Independent'}</p>
                      </td>
                      <td className="px-5 py-4">
                        <code className="px-2.5 py-1 rounded-md bg-navy text-gold font-mono font-bold tracking-widest text-sm">
                          {team.pin_code}
                        </code>
                      </td>
                      <td className="px-5 py-4">
                        {session ? (
                          <div className="space-y-1">
                            <Badge tone={isLive ? 'success' : 'gold'}>
                              {isLive ? (
                                <CheckCircle size={13} weight="fill" />
                              ) : (
                                <Warning size={13} weight="fill" />
                              )}
                              {isLive ? 'Connected' : `Idle (${secondsAgo}s ago)`}
                            </Badge>
                            <p className="text-xs text-slate flex items-center gap-1">
                              <DeviceMobile size={13} />
                              {session.device_label || 'Mobile Browser'}
                            </p>
                          </div>
                        ) : team.allow_reassignment ? (
                          <Badge tone="burgundy">Spare Device Ready</Badge>
                        ) : (
                          <Badge tone="neutral">Not Connected</Badge>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <Badge tone={team.is_active ? 'success' : 'danger'}>
                          {team.is_active ? 'Active' : 'Disabled'}
                        </Badge>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {session && (
                            <Button
                              size="sm"
                              variant="outline"
                              title="Disconnect current device and allow a spare device to log in"
                              onClick={() => handleReleaseDevice(team)}
                            >
                              <LinkBreak size={14} /> Release Device
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openEditModal(team)}
                            aria-label="Edit team"
                          >
                            <PencilSimple size={16} />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setConfirmTeam(team)}
                            aria-label="Delete team"
                          >
                            <Trash size={16} className="text-danger" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
                </table>
              </div>
            </>
          )}
        </CardBody>
      </Card>

      {/* Print-Only Credential Cards */}
      <div className="hidden print:block space-y-4">
        <div className="border-b-2 border-navy pb-3 mb-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-burgundy font-bold">
              Chronica — Official Team Buzzer Credentials
            </p>
            <h2 className="font-heritage text-xl font-bold text-navy">
              {activeCompetition?.title || 'History Quiz Competition'}
            </h2>
            <p className="text-xs text-slate mt-0.5">
              Join URL: <strong>{buzzUrl}</strong>
              {joinCode ? (
                <>
                  {' '}
                  • Competition Code: <strong className="font-mono text-navy">{joinCode}</strong>
                </>
              ) : null}
            </p>
          </div>
          <div className="p-1.5 bg-white border border-navy/25 rounded-lg shrink-0">
            <QRCodeSVG value={buzzUrl} size={64} bgColor="#FFFFFF" fgColor="#17243A" level="M" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          {teams.map((team) => (
            <div
              key={team.id}
              className="border-2 border-navy rounded-xl p-4 break-inside-avoid flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-2 border-b border-gold/50 pb-2">
                <div>
                  <p className="font-heritage text-lg font-bold text-navy">{team.name}</p>
                  <p className="text-xs text-slate">{team.institution || 'Participating Team'}</p>
                </div>
                <BrandMark size={24} />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs uppercase tracking-wider font-semibold text-slate">
                  6-Digit Buzzer PIN
                </span>
                <span className="font-mono text-xl font-bold tracking-[0.22em] text-navy border border-navy/30 px-3 py-1 rounded">
                  {team.pin_code}
                </span>
              </div>

              <p className="text-[11px] text-slate">
                Open <strong>{buzzUrl}</strong> • One active device per team.
              </p>
            </div>
          ))}
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          setModalError('');
          setModalOpen(false);
        }}
        title={editingTeam ? `Edit Team: ${editingTeam.name}` : 'Register New Team'}
        subtitle="Unique 6-digit numeric PIN is required for buzzer login"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {modalError && (
            <div className="p-3 rounded-lg bg-danger/10 border border-danger/30 text-danger text-xs">
              {modalError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
              Team Name *
            </label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="House of Tudors"
              className="w-full px-3.5 py-2.5 rounded-lg bg-parchment/40 border border-navy/20 text-navy text-sm focus:outline-none focus:border-gold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
              School / Institution / Department
            </label>
            <input
              type="text"
              value={form.institution}
              onChange={(e) => setForm({ ...form, institution: e.target.value })}
              placeholder="Dept. of History"
              className="w-full px-3.5 py-2.5 rounded-lg bg-parchment/40 border border-navy/20 text-navy text-sm focus:outline-none focus:border-gold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
              Unique 6-Digit PIN *
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                pattern="[0-9]{6}"
                maxLength={6}
                value={form.pinCode}
                onChange={(e) =>
                  setForm({ ...form, pinCode: e.target.value.replace(/\D/g, '').slice(0, 6) })
                }
                className="flex-1 px-3.5 py-2.5 rounded-lg bg-navy text-gold font-mono font-bold tracking-widest text-base border border-gold/40 focus:outline-none"
              />
              <Button type="button" variant="outline" onClick={regeneratePin}>
                <ArrowsClockwise size={16} /> Generate
              </Button>
            </div>
          </div>
          {editingTeam && (
            <label className="flex items-center gap-2.5 text-sm text-navy cursor-pointer">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="w-4 h-4 accent-navy"
              />
              Team allowed to participate and buzz
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {editingTeam ? 'Save Changes' : 'Register Team'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(confirmTeam)}
        onClose={() => setConfirmTeam(null)}
        title="Remove Team"
        message={
          confirmTeam
            ? `Remove team "${confirmTeam.name}"? Their score history and active device session will also be removed.`
            : ''
        }
        confirmLabel="Remove Team"
        onConfirm={handleDeleteConfirmed}
      />

      <QrJoinModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        competition={activeCompetition}
        competitionTitle={activeCompetition?.title}
        canRotate
        onCodeRotated={refreshCompetitions}
      />
    </div>
  );
}
