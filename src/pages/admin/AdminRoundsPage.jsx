import React, { useEffect, useState, useCallback } from 'react';
import {
  Plus,
  PencilSimple,
  Trash,
  Books,
  Question,
  UploadSimple,
  ArrowUp,
  ArrowDown,
} from '@phosphor-icons/react';
import { useCompetition } from '../../contexts/CompetitionContext';
import { toRoman } from '../../lib/roman';
import {
  fetchRounds,
  fetchQuestions,
  createRound,
  updateRound,
  deleteRound,
  createQuestion,
  updateQuestion,
  deleteQuestion,
  bulkCreateQuestions,
  swapQuestionNumbers,
} from '../../services/competitionService';
import { parseBulkQuestions } from '../../lib/questionImport';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { EmptyState } from '../../components/ui/EmptyState';

const SAMPLE_CSV = `prompt,answer,historical_era,points,negative_points,bonus_points,time_limit_seconds
"Which 1215 charter limited the English monarch's power?",Magna Carta,Medieval England,10,0,5,30
"Who founded the Maurya Empire in 321 BCE?",Chandragupta Maurya,Ancient India,10,0,5,30`;

export function AdminRoundsPage() {
  const { competitionId } = useCompetition();
  const [rounds, setRounds] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRoundId, setSelectedRoundId] = useState('');
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');

  const [roundModalOpen, setRoundModalOpen] = useState(false);
  const [editingRound, setEditingRound] = useState(null);
  const [roundForm, setRoundForm] = useState({
    roundNumber: 1,
    title: '',
    description: '',
    defaultPoints: 10,
    negativePoints: 0,
    bonusPoints: 5,
    timeLimitSeconds: 30,
    status: 'pending',
  });

  const [qModalOpen, setQModalOpen] = useState(false);
  const [editingQ, setEditingQ] = useState(null);
  const [qForm, setQForm] = useState({
    questionNumber: 1,
    prompt: '',
    answer: '',
    historicalEra: '',
    points: 10,
    negativePoints: 0,
    bonusPoints: 5,
    timeLimitSeconds: 30,
    status: 'pending',
  });

  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [confirmState, setConfirmState] = useState(null);

  const loadData = useCallback(async (compId) => {
    if (!compId) {
      setRounds([]);
      setQuestions([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [rRows, qRows] = await Promise.all([fetchRounds(compId), fetchQuestions(compId)]);
      setRounds(rRows);
      setQuestions(qRows);
      setSelectedRoundId((prev) =>
        prev && rRows.some((r) => r.id === prev) ? prev : rRows[0]?.id || ''
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(competitionId);
  }, [competitionId, loadData]);

  const activeRound = rounds.find((r) => r.id === selectedRoundId) || null;
  const roundQuestions = questions
    .filter((q) => q.round_id === selectedRoundId)
    .sort((a, b) => a.question_number - b.question_number);

  const openNewRound = () => {
    setModalError('');
    setEditingRound(null);
    setRoundForm({
      roundNumber: rounds.length + 1,
      title: '',
      description: '',
      defaultPoints: 10,
      negativePoints: 0,
      bonusPoints: 5,
      timeLimitSeconds: 30,
      status: 'pending',
    });
    setRoundModalOpen(true);
  };

  const openEditRound = (r) => {
    setModalError('');
    setEditingRound(r);
    setRoundForm({
      roundNumber: r.round_number,
      title: r.title,
      description: r.description || '',
      defaultPoints: r.default_points,
      negativePoints: r.negative_points,
      bonusPoints: r.bonus_points,
      timeLimitSeconds: r.time_limit_seconds,
      status: r.status,
    });
    setRoundModalOpen(true);
  };

  const saveRound = async (e) => {
    e.preventDefault();
    setModalError('');
    try {
      if (editingRound) {
        await updateRound(editingRound.id, roundForm);
      } else {
        const created = await createRound({ competitionId, ...roundForm });
        setSelectedRoundId(created.id);
      }
      setRoundModalOpen(false);
      await loadData(competitionId);
    } catch (err) {
      setModalError(err.message);
    }
  };

  const openNewQuestion = () => {
    const nextNum =
      roundQuestions.length > 0
        ? Math.max(...roundQuestions.map((q) => q.question_number)) + 1
        : 1;
    setModalError('');
    setEditingQ(null);
    setQForm({
      questionNumber: nextNum,
      prompt: '',
      answer: '',
      historicalEra: '',
      points: activeRound?.default_points ?? 10,
      negativePoints: activeRound?.negative_points ?? 0,
      bonusPoints: activeRound?.bonus_points ?? 5,
      timeLimitSeconds: activeRound?.time_limit_seconds ?? 30,
      status: 'pending',
    });
    setQModalOpen(true);
  };

  const openEditQuestion = (q) => {
    setModalError('');
    setEditingQ(q);
    setQForm({
      questionNumber: q.question_number,
      prompt: q.prompt,
      answer: q.answer,
      historicalEra: q.historical_era || '',
      points: q.points,
      negativePoints: q.negative_points,
      bonusPoints: q.bonus_points,
      timeLimitSeconds: q.time_limit_seconds,
      status: q.status,
    });
    setQModalOpen(true);
  };

  const saveQuestion = async (e) => {
    e.preventDefault();
    setModalError('');
    try {
      if (editingQ) {
        await updateQuestion(editingQ.id, qForm);
      } else {
        await createQuestion({
          competitionId,
          roundId: selectedRoundId,
          ...qForm,
        });
      }
      setQModalOpen(false);
      await loadData(competitionId);
    } catch (err) {
      setModalError(err.message);
    }
  };

  const moveQuestion = async (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= roundQuestions.length) return;
    try {
      await swapQuestionNumbers(roundQuestions[index], roundQuestions[targetIdx]);
      await loadData(competitionId);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleBulkImport = async (e) => {
    e.preventDefault();
    setModalError('');
    setImportBusy(true);
    try {
      const items = parseBulkQuestions(importText, {
        points: activeRound?.default_points ?? 10,
        negativePoints: activeRound?.negative_points ?? 0,
        bonusPoints: activeRound?.bonus_points ?? 5,
        timeLimitSeconds: activeRound?.time_limit_seconds ?? 30,
      });
      const startNumber =
        roundQuestions.length > 0
          ? Math.max(...roundQuestions.map((q) => q.question_number)) + 1
          : 1;
      await bulkCreateQuestions({
        competitionId,
        roundId: selectedRoundId,
        startNumber,
        items,
      });
      setImportOpen(false);
      setImportText('');
      await loadData(competitionId);
    } catch (err) {
      setModalError(err.message);
    } finally {
      setImportBusy(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setImportText(text);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate">
          Organize historical quiz rounds, bulk-import CSV/JSON questions, and reorder sequence.
        </p>
        <Button variant="primary" disabled={!competitionId} onClick={openNewRound}>
          <Plus size={17} weight="bold" /> Add Round
        </Button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-1">
          <CardHeader title="Quiz Rounds" subtitle={`${rounds.length} configured`} />
          <CardBody className="space-y-2.5">
            {loading ? (
              <SkeletonRows rows={3} />
            ) : rounds.length === 0 ? (
              <EmptyState
                variant="scroll"
                title="No Rounds Added"
                description="Add your first quiz round to define point rules and timers."
                action={
                  <Button size="sm" disabled={!competitionId} onClick={openNewRound}>
                    <Plus size={14} /> Add Round
                  </Button>
                }
              />
            ) : (
              rounds.map((r) => {
                const count = questions.filter((q) => q.round_id === r.id).length;
                const active = r.id === selectedRoundId;
                return (
                  <div
                    key={r.id}
                    onClick={() => setSelectedRoundId(r.id)}
                    className={`p-3.5 rounded-xl border cursor-pointer transition-colors ${
                      active
                        ? 'bg-navy text-ivory border-gold shadow-xs'
                        : 'bg-parchment/45 text-navy border-parchment-dark hover:bg-parchment'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`text-[11px] font-semibold uppercase tracking-wider ${
                            active ? 'text-gold' : 'text-burgundy'
                          }`}
                        >
                          Round {toRoman(r.round_number)} • {count} Qs
                        </span>
                        <h3 className="font-heritage font-bold text-base">{r.title}</h3>
                      </div>
                      <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => openEditRound(r)}
                          className={`p-1.5 rounded-lg cursor-pointer ${
                            active ? 'hover:bg-white/10 text-gold' : 'hover:bg-navy/10 text-slate'
                          }`}
                        >
                          <PencilSimple size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmState({
                              title: 'Delete Round',
                              message: `Delete Round ${toRoman(r.round_number)} (${r.title}) and all its questions?`,
                              confirmLabel: 'Delete Round',
                              onConfirm: async () => {
                                try {
                                  setError('');
                                  await deleteRound(r.id);
                                  await loadData(competitionId);
                                } catch (err) {
                                  setError(err.message || 'Failed to delete round.');
                                } finally {
                                  setConfirmState(null);
                                }
                              },
                            })
                          }
                          className="p-1.5 rounded-lg hover:bg-danger/15 text-danger cursor-pointer"
                        >
                          <Trash size={15} />
                        </button>
                      </div>
                    </div>
                    <p className={`text-xs mt-1 ${active ? 'text-parchment/80' : 'text-slate'}`}>
                      +{r.default_points} / -{r.negative_points} / +{r.bonus_points} bonus •{' '}
                      {r.time_limit_seconds}s
                    </p>
                  </div>
                );
              })
            )}
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title={
              activeRound
                ? `Round ${toRoman(activeRound.round_number)}: ${activeRound.title}`
                : 'Select a Round'
            }
            subtitle={
              activeRound
                ? `${roundQuestions.length} questions • Answers remain hidden from team devices`
                : 'Choose a round on the left to manage its questions'
            }
            action={
              activeRound && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setModalError('');
                      setImportOpen(true);
                    }}
                  >
                    <UploadSimple size={15} /> Import CSV/JSON
                  </Button>
                  <Button size="sm" variant="primary" onClick={openNewQuestion}>
                    <Plus size={15} weight="bold" /> Add Question
                  </Button>
                </div>
              )
            }
          />
          <CardBody className="space-y-3">
            {loading ? (
              <SkeletonRows rows={4} />
            ) : !activeRound ? (
              <EmptyState
                variant="crest"
                title="Select a Round"
                description="Choose or create a round on the left to add or import historical questions."
              />
            ) : roundQuestions.length === 0 ? (
              <EmptyState
                variant="scroll"
                title="No Questions Yet"
                description="Add a question manually or bulk-import a set via CSV or JSON."
                action={
                  <div className="flex flex-wrap gap-2 justify-center">
                    <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
                      <UploadSimple size={14} /> Import CSV/JSON
                    </Button>
                    <Button size="sm" variant="primary" onClick={openNewQuestion}>
                      <Plus size={14} /> Add Question
                    </Button>
                  </div>
                }
              />
            ) : (
              roundQuestions.map((q, idx) => (
                <div
                  key={q.id}
                  className="p-4 rounded-xl bg-parchment/45 border border-parchment-dark flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="navy">Q#{q.question_number}</Badge>
                      {q.historical_era && <Badge tone="burgundy">{q.historical_era}</Badge>}
                      <Badge tone="gold">+{q.points} pts</Badge>
                      {q.negative_points > 0 && (
                        <Badge tone="danger">-{q.negative_points}</Badge>
                      )}
                      <Badge
                        tone={
                          q.status === 'answered'
                            ? 'success'
                            : q.status === 'active'
                            ? 'gold'
                            : 'neutral'
                        }
                      >
                        {q.status}
                      </Badge>
                    </div>
                    <p className="font-heritage font-semibold text-navy text-base">{q.prompt}</p>
                    <p className="text-xs text-slate">
                      <strong className="text-burgundy">Answer:</strong> {q.answer}
                    </p>
                  </div>

                  <div className="flex gap-1 shrink-0">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={idx === 0}
                      onClick={() => moveQuestion(idx, -1)}
                      aria-label="Move question up"
                    >
                      <ArrowUp size={15} />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={idx === roundQuestions.length - 1}
                      onClick={() => moveQuestion(idx, 1)}
                      aria-label="Move question down"
                    >
                      <ArrowDown size={15} />
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => openEditQuestion(q)}>
                      <PencilSimple size={15} />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setConfirmState({
                          title: 'Delete Question',
                          message: `Delete Question #${q.question_number}?`,
                          confirmLabel: 'Delete',
                          onConfirm: async () => {
                            try {
                              setError('');
                              await deleteQuestion(q.id);
                              await loadData(competitionId);
                            } catch (err) {
                              setError(err.message || 'Failed to delete question.');
                            } finally {
                              setConfirmState(null);
                            }
                          },
                        })
                      }
                    >
                      <Trash size={15} className="text-danger" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardBody>
        </Card>
      </div>

      {/* Round Modal */}
      <Modal
        open={roundModalOpen}
        onClose={() => {
          setModalError('');
          setRoundModalOpen(false);
        }}
        title={
          editingRound
            ? `Edit Round ${toRoman(editingRound.round_number)}`
            : 'Add Quiz Round'
        }
      >
        <form onSubmit={saveRound} className="space-y-4">
          {modalError && (
            <div className="p-3 rounded-lg bg-danger/10 border border-danger/30 text-danger text-xs">
              {modalError}
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Round #
              </label>
              <input
                type="number"
                min={1}
                required
                value={roundForm.roundNumber}
                onChange={(e) => setRoundForm({ ...roundForm, roundNumber: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Round Title *
              </label>
              <input
                type="text"
                required
                placeholder="Ancient Civilizations"
                value={roundForm.title}
                onChange={(e) => setRoundForm({ ...roundForm, title: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Points
              </label>
              <input
                type="number"
                value={roundForm.defaultPoints}
                onChange={(e) => setRoundForm({ ...roundForm, defaultPoints: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Negative
              </label>
              <input
                type="number"
                min={0}
                value={roundForm.negativePoints}
                onChange={(e) => setRoundForm({ ...roundForm, negativePoints: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Bonus
              </label>
              <input
                type="number"
                min={0}
                value={roundForm.bonusPoints}
                onChange={(e) => setRoundForm({ ...roundForm, bonusPoints: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Timer (s)
              </label>
              <input
                type="number"
                min={5}
                value={roundForm.timeLimitSeconds}
                onChange={(e) => setRoundForm({ ...roundForm, timeLimitSeconds: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setRoundModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Round
            </Button>
          </div>
        </form>
      </Modal>

      {/* Question Modal */}
      <Modal
        open={qModalOpen}
        onClose={() => {
          setModalError('');
          setQModalOpen(false);
        }}
        title={editingQ ? `Edit Question #${editingQ.question_number}` : 'Add Historical Question'}
      >
        <form onSubmit={saveQuestion} className="space-y-4">
          {modalError && (
            <div className="p-3 rounded-lg bg-danger/10 border border-danger/30 text-danger text-xs">
              {modalError}
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Number
              </label>
              <input
                type="number"
                min={1}
                required
                value={qForm.questionNumber}
                onChange={(e) => setQForm({ ...qForm, questionNumber: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Historical Era / Topic
              </label>
              <input
                type="text"
                placeholder="e.g. Bronze Age, Renaissance, Modern"
                value={qForm.historicalEra}
                onChange={(e) => setQForm({ ...qForm, historicalEra: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate mb-1">
              Question Prompt *
            </label>
            <textarea
              rows={3}
              required
              value={qForm.prompt}
              onChange={(e) => setQForm({ ...qForm, prompt: e.target.value })}
              placeholder="Which treaty ended the Thirty Years' War in 1648?"
              className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate mb-1">
              Official Answer (Quizmaster Only) *
            </label>
            <input
              type="text"
              required
              value={qForm.answer}
              onChange={(e) => setQForm({ ...qForm, answer: e.target.value })}
              placeholder="Peace of Westphalia"
              className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Points
              </label>
              <input
                type="number"
                value={qForm.points}
                onChange={(e) => setQForm({ ...qForm, points: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Negative
              </label>
              <input
                type="number"
                min={0}
                value={qForm.negativePoints}
                onChange={(e) => setQForm({ ...qForm, negativePoints: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Bonus
              </label>
              <input
                type="number"
                min={0}
                value={qForm.bonusPoints}
                onChange={(e) => setQForm({ ...qForm, bonusPoints: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate mb-1">
                Timer (s)
              </label>
              <input
                type="number"
                min={5}
                value={qForm.timeLimitSeconds}
                onChange={(e) => setQForm({ ...qForm, timeLimitSeconds: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setQModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Question
            </Button>
          </div>
        </form>
      </Modal>

      {/* Bulk CSV / JSON Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => {
          setModalError('');
          setImportOpen(false);
        }}
        title="Bulk Import Questions (CSV / JSON)"
        subtitle={
          activeRound
            ? `Appending to Round ${toRoman(activeRound.round_number)}: ${activeRound.title}`
            : ''
        }
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleBulkImport} className="space-y-4">
          {modalError && (
            <div className="p-3 rounded-lg bg-danger/10 border border-danger/30 text-danger text-xs">
              {modalError}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate">
            <span>
              CSV columns: <code>prompt,answer,historical_era,points,negative,bonus,timer</code>
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setImportText(SAMPLE_CSV)}
              >
                Load Sample CSV
              </Button>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-navy/20 bg-ivory text-navy text-xs font-medium cursor-pointer hover:bg-parchment-dark/60">
                <UploadSimple size={14} /> Upload File
                <input
                  type="file"
                  accept=".csv,.json,.txt"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <textarea
            rows={8}
            required
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="Paste CSV lines or a JSON array of { prompt, answer, historical_era } objects..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-parchment/40 border border-navy/20 font-mono text-xs text-navy"
          />

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={importBusy}>
              {importBusy ? 'Importing…' : 'Import Questions'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(confirmState)}
        onClose={() => setConfirmState(null)}
        title={confirmState?.title}
        message={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel}
        onConfirm={confirmState?.onConfirm}
      />
    </div>
  );
}
