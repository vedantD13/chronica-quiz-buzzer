import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Play,
  Pause,
  StopCircle,
  UsersThree,
  Books,
  Broadcast,
  WifiHigh,
  Trash,
  Scroll,
  CheckCircle,
  Circle,
  QrCode,
  ArrowRight,
} from '@phosphor-icons/react';
import { useCompetition } from '../../contexts/CompetitionContext';
import { DEFAULT_COMPETITION_RULES } from '../../lib/defaultRules';
import {
  createCompetition,
  updateCompetitionRules,
  setCompetitionStatus,
  deleteCompetition,
  fetchAdminTeams,
  fetchTeamSessions,
  fetchRounds,
  fetchQuestions,
} from '../../services/competitionService';
import { Card, CardBody, CardHeader, StatCard } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { SkeletonStatCards, SkeletonRows } from '../../components/ui/Skeleton';
import { EmptyState, OfflineNotice } from '../../components/ui/EmptyState';
import { QrJoinModal } from '../../components/ui/QrJoinModal';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';

export function AdminOverviewPage() {
  const {
    competitions,
    competitionId: selectedId,
    setCompetitionId: setSelectedId,
    activeCompetition: selectedComp,
    loading,
    refreshCompetitions,
  } = useCompetition();

  const [stats, setStats] = useState({ teams: 0, onlineDevices: 0, rounds: 0, questions: 0 });
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    title: '',
    description: '',
    questionTimerSeconds: 30,
    rulesText: DEFAULT_COMPETITION_RULES,
  });
  const [rulesModalComp, setRulesModalComp] = useState(null);
  const [rulesDraft, setRulesDraft] = useState('');
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [qrOpen, setQrOpen] = useState(false);
  const isOnline = useNetworkStatus();

  useEffect(() => {
    if (!selectedId) {
      setStats({ teams: 0, onlineDevices: 0, rounds: 0, questions: 0 });
      return;
    }

    Promise.all([
      fetchAdminTeams(selectedId),
      fetchTeamSessions(selectedId),
      fetchRounds(selectedId),
      fetchQuestions(selectedId),
    ])
      .then(([teams, sessions, rounds, questions]) => {
        const now = Date.now();
        const online = sessions.filter(
          (s) => s.status === 'active' && now - new Date(s.last_seen_at).getTime() < 45000
        ).length;

        setStats({
          teams: teams.length,
          onlineDevices: online,
          rounds: rounds.length,
          questions: questions.length,
        });
      })
      .catch((err) => setError(err.message));
  }, [selectedId, competitions]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setModalError('');
    try {
      const created = await createCompetition(form);
      setCreateOpen(false);
      setForm({
        title: '',
        description: '',
        questionTimerSeconds: 30,
        rulesText: DEFAULT_COMPETITION_RULES,
      });
      await refreshCompetitions();
      setSelectedId(created.id);
    } catch (err) {
      setModalError(err.message);
    }
  };

  const handleStatusChange = async (compId, status) => {
    setBusyId(compId);
    setError('');
    try {
      await setCompetitionStatus(compId, status);
      await refreshCompetitions();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (comp) => {
    setBusyId(comp.id);
    try {
      await deleteCompetition(comp.id);
      await refreshCompetitions();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
      setConfirmState(null);
    }
  };

  const statusTone = {
    draft: 'gold',
    active: 'success',
    paused: 'danger',
    completed: 'navy',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate">
          Create competitions, monitor device readiness, and manage live competition states.
        </p>

        <div className="flex flex-wrap gap-2.5">
          <Link to="/control">
            <Button variant="navy">
              <Broadcast size={18} />
              Open Control Panel
            </Button>
          </Link>
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={18} weight="bold" />
            New Competition
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-sm">
          {error}
        </div>
      )}

      {loading ? (
        <SkeletonStatCards count={4} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <StatCard
            label="Registered Teams"
            value={stats.teams}
            hint={selectedComp ? selectedComp.title : 'No competition selected'}
            icon={UsersThree}
            accent="navy"
            to="/admin/teams"
          />
          <StatCard
            label="Devices Online"
            value={stats.onlineDevices}
            hint="Active heartbeats (< 45s)"
            icon={WifiHigh}
            accent="success"
            to="/admin/teams"
          />
          <StatCard
            label="Quiz Rounds"
            value={stats.rounds}
            hint={`${stats.questions} total questions`}
            icon={Books}
            accent="gold"
            to="/admin/rounds"
          />
          <StatCard
            label="Buzzer State"
            value={selectedComp ? selectedComp.buzzer_state.toUpperCase() : '—'}
            hint={selectedComp ? `Status: ${selectedComp.status}` : 'Create a competition'}
            icon={Broadcast}
            accent="burgundy"
            to="/control"
          />
        </div>
      )}

      {selectedComp && selectedComp.status !== 'completed' && !loading && (
        <Card>
          <CardHeader
            title="Event Readiness Checklist"
            subtitle={`Quick workflow for "${selectedComp.title}"`}
            action={
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setQrOpen(true)}>
                  <QrCode size={15} className="text-burgundy" />
                  Join QR
                </Button>
                <Link to="/control">
                  <Button size="sm" variant="navy">
                    Launch Control <ArrowRight size={14} />
                  </Button>
                </Link>
              </div>
            }
          />
          <CardBody className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {[
              {
                label: 'Competition Created',
                detail: selectedComp.join_code ? `Code: ${selectedComp.join_code}` : 'Draft active',
                done: true,
                to: null,
              },
              {
                label: 'Teams Registered',
                detail: stats.teams > 0 ? `${stats.teams} teams issued PINs` : 'Add participating teams',
                done: stats.teams > 0,
                to: '/admin/teams',
              },
              {
                label: 'Rounds & Questions',
                detail:
                  stats.questions > 0
                    ? `${stats.rounds} rounds • ${stats.questions} Qs`
                    : 'Create rounds & import Qs',
                done: stats.rounds > 0 && stats.questions > 0,
                to: '/admin/rounds',
              },
              {
                label: 'Devices Connected',
                detail:
                  stats.onlineDevices > 0
                    ? `${stats.onlineDevices} devices online`
                    : 'Share QR for teams to join',
                done: stats.onlineDevices > 0 || selectedComp.status === 'active',
                to: '/control',
              },
            ].map((step) => {
              const Inner = (
                <div
                  className={`h-full flex items-start gap-2.5 p-3 rounded-xl border transition-colors ${
                    step.done
                      ? 'bg-success/8 border-success/30'
                      : 'bg-parchment/50 border-gold/35 hover:border-gold'
                  }`}
                >
                  {step.done ? (
                    <CheckCircle size={18} weight="fill" className="text-success shrink-0 mt-0.5" />
                  ) : (
                    <Circle size={18} className="text-gold-dark shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-navy">{step.label}</p>
                    <p className="text-[11px] text-slate truncate mt-0.5">{step.detail}</p>
                  </div>
                </div>
              );
              return step.to ? (
                <Link key={step.label} to={step.to} className="block">
                  {Inner}
                </Link>
              ) : (
                <div key={step.label}>{Inner}</div>
              );
            })}
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Competitions & History"
          subtitle="Start, pause, resume, or conclude history quiz competitions"
        />
        <CardBody className="p-0">
          {!isOnline && competitions.length === 0 ? (
            <OfflineNotice onRetry={refreshCompetitions} />
          ) : loading ? (
            <SkeletonRows rows={3} />
          ) : competitions.length === 0 ? (
            <EmptyState
              variant="crest"
              title="No Competitions Created Yet"
              description="Create your first History Quiz Competition to register teams, organize rounds, and open the live digital buzzer."
              action={
                <Button onClick={() => setCreateOpen(true)}>
                  <Plus size={16} /> Create Competition
                </Button>
              }
            />
          ) : (
            <>
              {/* Mobile Stacked Cards */}
              <div className="md:hidden divide-y divide-parchment-dark">
                {competitions.map((comp) => (
                  <div
                    key={comp.id}
                    onClick={() => setSelectedId(comp.id)}
                    className={`p-4 space-y-3 ${
                      comp.id === selectedId ? 'bg-gold/10' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-navy">{comp.title}</p>
                        {comp.description && (
                          <p className="text-xs text-slate line-clamp-2 mt-0.5">
                            {comp.description}
                          </p>
                        )}
                      </div>
                      <Badge tone={statusTone[comp.status] || 'neutral'}>
                        {comp.status.toUpperCase()}
                      </Badge>
                    </div>
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate">
                    <div className="flex items-center gap-4">
                      <span className="capitalize">Buzzer: {comp.buzzer_state}</span>
                      <span className="tabular-nums">Timer: {comp.question_timer_seconds}s</span>
                    </div>
                    {comp.join_code && (
                      <code className="px-2 py-0.5 rounded bg-navy text-gold font-mono font-bold tracking-wider">
                        {comp.join_code}
                      </code>
                    )}
                  </div>
                    <div
                      className="flex flex-wrap gap-2 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {comp.status !== 'active' && comp.status !== 'completed' && (
                        <Button
                          size="sm"
                          variant="success"
                          disabled={busyId === comp.id}
                          onClick={() => handleStatusChange(comp.id, 'active')}
                        >
                          <Play size={14} weight="fill" />
                          {comp.status === 'paused' ? 'Resume' : 'Start'}
                        </Button>
                      )}
                      {comp.status === 'active' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === comp.id}
                          onClick={() => handleStatusChange(comp.id, 'paused')}
                        >
                          <Pause size={14} weight="fill" />
                          Pause
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === comp.id}
                        onClick={() => {
                          setRulesModalComp(comp);
                          setRulesDraft(comp.rules_text || DEFAULT_COMPETITION_RULES);
                        }}
                      >
                        <Scroll size={14} className="text-burgundy" />
                        Rules
                      </Button>
                      {comp.status !== 'completed' && (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busyId === comp.id}
                          onClick={() =>
                            setConfirmState({
                              title: 'Terminate Competition',
                              message: `Terminate "${comp.title}"? Teams will no longer be able to buzz and final rankings will be locked.`,
                              confirmLabel: 'Terminate',
                              onConfirm: async () => {
                                await handleStatusChange(comp.id, 'completed');
                                setConfirmState(null);
                              },
                            })
                          }
                        >
                          <StopCircle size={14} weight="fill" />
                          Terminate
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm">
              <thead className="bg-parchment/70 text-xs uppercase tracking-wider text-slate border-b border-parchment-dark">
                <tr>
                  <th className="px-5 py-3">Competition</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Buzzer</th>
                  <th className="px-5 py-3">Default Timer</th>
                  <th className="px-5 py-3 text-right">Lifecycle Controls</th>
                </tr>
              </thead>
                <tbody className="divide-y divide-parchment-dark">
                  {competitions.map((comp) => (
                    <tr
                      key={comp.id}
                      onClick={() => setSelectedId(comp.id)}
                      className={`cursor-pointer transition-colors ${
                        comp.id === selectedId ? 'bg-gold/10' : 'hover:bg-parchment/40'
                      }`}
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-navy">{comp.title}</p>
                          {comp.join_code && (
                            <code className="px-1.5 py-0.5 rounded bg-navy/10 text-navy font-mono text-[11px] font-bold tracking-wider">
                              {comp.join_code}
                            </code>
                          )}
                        </div>
                        {comp.description && (
                          <p className="text-xs text-slate line-clamp-1">{comp.description}</p>
                        )}
                      </td>
                    <td className="px-5 py-4">
                      <Badge tone={statusTone[comp.status] || 'neutral'}>
                        {comp.status.toUpperCase()}
                      </Badge>
                    </td>
                    <td className="px-5 py-4 capitalize text-slate">{comp.buzzer_state}</td>
                    <td className="px-5 py-4 text-slate tabular-nums">
                      {comp.question_timer_seconds}s
                    </td>
                    <td
                      className="px-5 py-4 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        {comp.status !== 'active' && comp.status !== 'completed' && (
                          <Button
                            size="sm"
                            variant="success"
                            disabled={busyId === comp.id}
                            onClick={() => handleStatusChange(comp.id, 'active')}
                          >
                            <Play size={14} weight="fill" />
                            {comp.status === 'paused' ? 'Resume' : 'Start'}
                          </Button>
                        )}
                        {comp.status === 'active' && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === comp.id}
                            onClick={() => handleStatusChange(comp.id, 'paused')}
                          >
                            <Pause size={14} weight="fill" />
                            Pause
                          </Button>
                        )}
                        {comp.status !== 'completed' && (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={busyId === comp.id}
                            onClick={() =>
                              setConfirmState({
                                title: 'Terminate Competition',
                                message: `Terminate "${comp.title}"? Teams will no longer be able to buzz and final rankings will be locked.`,
                                confirmLabel: 'Terminate',
                                onConfirm: async () => {
                                  await handleStatusChange(comp.id, 'completed');
                                  setConfirmState(null);
                                },
                              })
                            }
                          >
                            <StopCircle size={14} weight="fill" />
                            Terminate
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === comp.id}
                          onClick={() => {
                            setRulesModalComp(comp);
                            setRulesDraft(comp.rules_text || DEFAULT_COMPETITION_RULES);
                          }}
                          title="Edit rules displayed to players"
                        >
                          <Scroll size={14} className="text-burgundy" />
                          Rules
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === comp.id}
                          onClick={() =>
                            setConfirmState({
                              title: 'Delete Competition',
                              message: `Permanently delete "${comp.title}" along with all teams, rounds, questions, and scores?`,
                              confirmLabel: 'Delete Permanently',
                              onConfirm: () => handleDelete(comp),
                            })
                          }
                          aria-label="Delete competition"
                        >
                          <Trash size={15} className="text-danger" />
                        </Button>
                      </div>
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

      <Modal
        open={createOpen}
        onClose={() => {
          setModalError('');
          setCreateOpen(false);
        }}
        title="Create History Competition"
        subtitle="Configure a new quiz tournament"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {modalError && (
            <div className="p-3 rounded-lg bg-danger/10 border border-danger/30 text-danger text-xs">
              {modalError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
              Competition Title *
            </label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Inter-University Heritage Bowl 2026"
              className="w-full px-3.5 py-2.5 rounded-lg bg-parchment/40 border border-navy/20 text-navy text-sm focus:outline-none focus:border-gold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
              Description
            </label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Annual regional history quiz competition"
              className="w-full px-3.5 py-2.5 rounded-lg bg-parchment/40 border border-navy/20 text-navy text-sm focus:outline-none focus:border-gold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
              Default Question Timer (Seconds)
            </label>
            <input
              type="number"
              min={5}
              max={600}
              value={form.questionTimerSeconds}
              onChange={(e) => setForm({ ...form, questionTimerSeconds: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-lg bg-parchment/40 border border-navy/20 text-navy text-sm focus:outline-none focus:border-gold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
              Player Rules (Shown on Team Buzzer & Portal)
            </label>
            <textarea
              rows={5}
              value={form.rulesText}
              onChange={(e) => setForm({ ...form, rulesText: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-lg bg-parchment/40 border border-navy/20 text-navy text-xs leading-relaxed focus:outline-none focus:border-gold"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create Competition
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(rulesModalComp)}
        onClose={() => {
          setModalError('');
          setRulesModalComp(null);
        }}
        title="Competition Rules for Players"
        subtitle={rulesModalComp?.title}
        maxWidth="max-w-xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rulesModalComp) return;
            setBusyId(rulesModalComp.id);
            setModalError('');
            try {
              await updateCompetitionRules(rulesModalComp.id, rulesDraft);
              setRulesModalComp(null);
              await refreshCompetitions();
            } catch (err) {
              setModalError(err.message);
            } finally {
              setBusyId(null);
            }
          }}
          className="space-y-4"
        >
          {modalError && (
            <div className="p-3 rounded-lg bg-danger/10 border border-danger/30 text-danger text-xs">
              {modalError}
            </div>
          )}
          <p className="text-xs text-slate">
            One rule per line. Players can view these rules from the Team Buzzer screen and the
            main Portal, alongside the automatic Round Scoring table.
          </p>
          <textarea
            rows={8}
            value={rulesDraft}
            onChange={(e) => setRulesDraft(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-parchment/40 border border-navy/20 text-navy text-sm leading-relaxed focus:outline-none focus:border-gold"
          />
          <div className="flex items-center justify-between gap-2 pt-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setRulesDraft(DEFAULT_COMPETITION_RULES)}
            >
              Reset to Default
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setRulesModalComp(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={Boolean(busyId)}>
                Save Rules
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(confirmState)}
        onClose={() => setConfirmState(null)}
        title={confirmState?.title}
        message={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel}
        busy={Boolean(busyId)}
        onConfirm={confirmState?.onConfirm}
      />

      <QrJoinModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        competition={selectedComp}
        competitionTitle={selectedComp?.title}
        canRotate
        onCodeRotated={refreshCompetitions}
      />
    </div>
  );
}
