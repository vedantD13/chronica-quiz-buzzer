import React from 'react';
import {
  BookOpenText,
  Gauge,
  Broadcast,
  UsersThree,
  Books,
  Trophy,
  WarningCircle,
  CheckCircle,
} from '@phosphor-icons/react';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';

const SECTIONS = [
  {
    icon: Gauge,
    title: '1. Pre-Event Preparation (Dashboard & Rounds)',
    badge: 'Setup',
    steps: [
      'Create a competition on Dashboard and choose your default question timer (5–600s).',
      'Open Rounds & Questions to create numbered rounds with default points, negative marks, and bonus points.',
      'Add questions individually or use Import CSV/JSON. Official answers are hidden from team devices by PostgreSQL RLS.',
      'Use the Up/Down arrow buttons on questions to adjust their sequence within any round.',
    ],
  },
  {
    icon: UsersThree,
    title: '2. Team Registration, PIN Cards & Device Locks',
    badge: 'Check-In',
    steps: [
      'Open Teams & Devices and register each team—every team receives a unique 6-digit numeric PIN.',
      'Click Print Credential Cards to print cut-out slips with each team name, PIN, and /buzz link.',
      'Click Join QR in the top bar so participants can scan and connect from any mobile browser with zero app install.',
      'Each team is locked to one active device. If a team needs a spare phone, click Release Device next to that team.',
    ],
  },
  {
    icon: Broadcast,
    title: '3. Operating the Live Control Panel',
    badge: 'Live Quiz',
    steps: [
      'Select a round and question, then click Start & Open to broadcast the prompt and activate buzzers simultaneously.',
      'Use Reveal Answer privately on your screen to verify a team’s spoken response.',
      'When a team buzzes first, score them directly in the green banner (+Correct, +Bonus, -Wrong, or Custom ±).',
      'If the first team answers wrong, click Rebound (Exclude) to lock that team out and reopen buzzers for remaining teams.',
      'Use Emergency Pause to freeze the countdown dial and disable all buzzers mid-question; Resume Event picks up from the exact remaining second.',
    ],
  },
  {
    icon: Trophy,
    title: '4. Score Corrections, Exports & Auditing',
    badge: 'Results',
    steps: [
      'Open Scoreboard to make authorized manual score adjustments—every change requires an audit reason and is appended to the Score Audit Ledger.',
      'Open Stage in the top utility bar to project the distraction-free Auditorium View (/stage) onto a hall screen.',
      'When the quiz ends, click Terminate on Dashboard to certify final standings, then export Excel (.xlsx) or PDF.',
      'Open Audit in the top bar to inspect Activity Logs and grant co-quizmaster or scorer roles (Super Admin only).',
    ],
  },
];

export function AdminManualPage() {
  return (
    <div className="space-y-6">
      <div className="bg-navy text-ivory rounded-2xl border border-gold/45 p-6 archival-placard flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-gold/15 border border-gold/50 text-gold flex items-center justify-center shrink-0">
            <BookOpenText size={24} weight="duotone" />
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-gold font-semibold">
              Operations Reference
            </p>
            <h2 className="font-heritage text-2xl font-bold text-ivory">
              Administrator & Quizmaster Manual
            </h2>
            <p className="text-sm text-parchment/80 mt-1 max-w-2xl">
              Step-by-step guide for preparing competitions, enforcing single-device fair play,
              conducting live rounds, and certifying results.
            </p>
          </div>
        </div>
        <Badge tone="gold">Chronica Console</Badge>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {SECTIONS.map((sec) => {
          const Icon = sec.icon;
          return (
            <Card key={sec.title} className="archival-placard">
              <CardHeader
                title={sec.title}
                action={
                  <Badge tone="burgundy">
                    <Icon size={13} weight="duotone" /> {sec.badge}
                  </Badge>
                }
              />
              <CardBody>
                <ul className="space-y-2.5 text-sm text-navy">
                  {sec.steps.map((step) => (
                    <li key={step} className="flex items-start gap-2.5">
                      <CheckCircle size={17} weight="fill" className="text-success shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader
          title="Quick Troubleshooting & Live Contingencies"
          subtitle="What to do if something unexpected happens during a round"
        />
        <CardBody className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div className="p-4 rounded-xl bg-parchment/60 border border-gold/30">
            <p className="font-semibold text-navy flex items-center gap-1.5">
              <WarningCircle size={17} className="text-burgundy" /> Device Lost Battery
            </p>
            <p className="text-slate mt-1.5 leading-relaxed">
              In <strong>Teams & Devices</strong>, click <strong>Release Device</strong> for that
              team. Their spare device can log in immediately using the same Team Name and 6-digit
              PIN.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-parchment/60 border border-gold/30">
            <p className="font-semibold text-navy flex items-center gap-1.5">
              <WarningCircle size={17} className="text-burgundy" /> PIN Temporarily Locked
            </p>
            <p className="text-slate mt-1.5 leading-relaxed">
              After 8 wrong PIN attempts from a device, login pauses for 3 minutes to block guessing.
              Verify the exact spelling and PIN in <strong>Teams & Devices</strong>.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-parchment/60 border border-gold/30">
            <p className="font-semibold text-navy flex items-center gap-1.5">
              <Books size={17} className="text-gold-dark" /> Browser Refresh During Quiz
            </p>
            <p className="text-slate mt-1.5 leading-relaxed">
              Both admin and team sessions persist across refreshes. Teams automatically reconnect to
              their existing slot without needing a Release Device reset.
            </p>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
