import React from 'react';
import { Scroll, BellRinging, CheckCircle, Lock, HourglassMedium } from '@phosphor-icons/react';
import { Modal } from './Modal';
import { Badge } from './Badge';
import { parseRuleLines } from '../../lib/defaultRules';
import { toRoman } from '../../lib/roman';

export function CompetitionRulesModal({
  open,
  onClose,
  competitionTitle,
  rulesText,
  rounds = [],
}) {
  const lines = parseRuleLines(rulesText);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Official Competition Rules"
      subtitle={competitionTitle || 'History Quiz Competition Guidelines'}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-6">
        {/* General & Custom Rules */}
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-burgundy mb-3">
            <Scroll size={16} weight="duotone" />
            <span>Rules of Conduct & Fair Play</span>
          </div>
          <ol className="space-y-2.5">
            {lines.map((line, idx) => (
              <li
                key={`${idx}-${line.slice(0, 16)}`}
                className="flex items-start gap-3 text-sm text-navy bg-parchment/55 border border-gold/30 rounded-xl px-3.5 py-2.5"
              >
                <span className="w-6 h-6 rounded-full bg-navy text-gold font-heritage text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <span className="leading-relaxed">{line}</span>
              </li>
            ))}
          </ol>
        </div>

        {/* Dynamic Round Scoring Table */}
        {rounds && rounds.length > 0 && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-burgundy mb-2.5">
              Round Scoring & Timers
            </p>
            <div className="overflow-x-auto border border-gold/35 rounded-xl">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-navy text-gold text-xs uppercase tracking-wider">
                  <tr>
                    <th className="px-3.5 py-2.5">Round</th>
                    <th className="px-3 py-2.5 text-center">Correct</th>
                    <th className="px-3 py-2.5 text-center">Penalty</th>
                    <th className="px-3 py-2.5 text-center">Bonus</th>
                    <th className="px-3.5 py-2.5 text-right">Timer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-parchment-dark bg-ivory">
                  {rounds.map((r) => (
                    <tr key={r.id || r.round_number}>
                      <td className="px-3.5 py-2.5 font-medium text-navy">
                        <span className="font-heritage font-bold">
                          Round {toRoman(r.round_number)}:
                        </span>{' '}
                        {r.title}
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold text-success tabular-nums">
                        +{r.default_points}
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold text-danger tabular-nums">
                        {r.negative_points > 0 ? `-${r.negative_points}` : '0'}
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold text-navy tabular-nums">
                        +{r.bonus_points}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-slate tabular-nums">
                        {r.time_limit_seconds}s
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Buzzer State Legend */}
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-burgundy mb-2.5">
            Buzzer Indicator Guide
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="flex items-center gap-2.5 p-2.5 rounded-lg bg-parchment/45 border border-parchment-dark">
              <Badge tone="neutral">
                <HourglassMedium size={13} weight="fill" /> Waiting
              </Badge>
              <span className="text-slate">Wait for the Quizmaster to open the buzzer.</span>
            </div>
            <div className="flex items-center gap-2.5 p-2.5 rounded-lg bg-parchment/45 border border-parchment-dark">
              <Badge tone="success">
                <BellRinging size={13} weight="fill" /> Buzz In
              </Badge>
              <span className="text-slate">Buzzer is live—tap immediately to answer.</span>
            </div>
            <div className="flex items-center gap-2.5 p-2.5 rounded-lg bg-parchment/45 border border-parchment-dark">
              <Badge tone="gold">
                <CheckCircle size={13} weight="fill" /> First Buzz
              </Badge>
              <span className="text-slate">Your team won the buzz—answer aloud now.</span>
            </div>
            <div className="flex items-center gap-2.5 p-2.5 rounded-lg bg-parchment/45 border border-parchment-dark">
              <Badge tone="danger">
                <Lock size={13} weight="fill" /> Locked
              </Badge>
              <span className="text-slate">Another team buzzed first or round paused.</span>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
