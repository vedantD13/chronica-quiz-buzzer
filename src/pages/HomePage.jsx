import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BellRinging,
  Trophy,
  ShieldCheck,
  QrCode,
  ArrowRight,
  Clock,
  CheckCircle,
  Scroll,
} from '@phosphor-icons/react';
import { BrandMark } from '../components/ui/BrandLogo';
import { PublicHeader } from '../components/layout/PublicHeader';
import { Card, CardBody } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { QrJoinModal } from '../components/ui/QrJoinModal';
import { CompetitionRulesModal } from '../components/ui/CompetitionRulesModal';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { fetchActiveOrLatestCompetition, fetchRounds } from '../services/competitionService';

export function HomePage() {
  const [competition, setCompetition] = useState(null);
  const [rounds, setRounds] = useState([]);
  const [qrOpen, setQrOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return undefined;

    let mounted = true;
    const load = () => {
      fetchActiveOrLatestCompetition()
        .then(async (comp) => {
          if (!mounted) return;
          setCompetition(comp);
          if (comp) {
            const r = await fetchRounds(comp.id);
            if (mounted) setRounds(r);
          } else {
            setRounds([]);
          }
        })
        .catch(() => {});
    };
    load();

    const channel = supabase
      .channel('home-competition-status')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'competitions' },
        load
      )
      .subscribe();

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, []);

  const statusTone = {
    active: 'success',
    paused: 'danger',
    draft: 'gold',
    completed: 'navy',
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-parchment">
      <PublicHeader />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-10 sm:py-14">
        {/* Hero Card */}
        <section className="bg-navy text-ivory rounded-2xl border border-gold/45 p-7 sm:p-10 lg:p-12 shadow-md archival-placard">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-gold/15 border border-gold/40 text-gold text-xs font-semibold uppercase tracking-widest mb-4">
                <BrandMark size={20} />
                <span>Chronica • Heritage Quiz Platform</span>
              </div>
              <h1 className="font-heritage text-3xl sm:text-5xl font-bold text-ivory leading-tight tracking-tight">
                History Quiz Competition{' '}
                <span className="text-gold italic font-semibold">Digital Buzzer</span>
              </h1>
              <p className="mt-4 text-parchment/85 text-base sm:text-lg leading-relaxed max-w-xl">
                Server-verified, millisecond-accurate live quiz buzzer, round-wise scoring, and
                real-time leaderboard built for institutional history competitions.
              </p>

              <div className="mt-7 flex flex-wrap gap-3">
                <Link to="/buzz">
                  <Button size="lg" variant="primary">
                    <BellRinging size={20} weight="fill" />
                    Enter Team Buzzer
                  </Button>
                </Link>
                <Button
                  size="lg"
                  variant="outline"
                  className="bg-navy-light! text-ivory! border-gold/45! hover:bg-white/10!"
                  onClick={() => setQrOpen(true)}
                >
                  <QrCode size={20} />
                  Show Join QR Code
                </Button>
                <Link to="/scoreboard">
                  <Button
                    size="lg"
                    variant="outline"
                    className="bg-transparent! text-gold! border-gold/35! hover:bg-gold/10!"
                  >
                    <Trophy size={20} />
                    Live Scoreboard
                  </Button>
                </Link>
                <Button
                  size="lg"
                  variant="outline"
                  className="bg-transparent! text-parchment! border-gold/25! hover:bg-white/10!"
                  onClick={() => setRulesOpen(true)}
                >
                  <Scroll size={20} />
                  Competition Rules
                </Button>
              </div>
            </div>

            {/* Active Competition Status Panel */}
            <div className="lg:w-88 shrink-0 bg-navy-light/90 border border-gold/35 rounded-xl p-5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-gold/20">
                <span className="text-xs font-semibold uppercase tracking-wider text-gold">
                  Active Session
                </span>
                {competition ? (
                  <Badge tone={statusTone[competition.status] || 'neutral'}>
                    {competition.status.toUpperCase()}
                  </Badge>
                ) : (
                  <Badge tone="neutral">STANDBY</Badge>
                )}
              </div>

              {competition ? (
                <div className="mt-4 space-y-3">
                  <h2 className="font-heritage text-xl font-bold text-ivory">
                    {competition.title}
                  </h2>
                  {competition.description && (
                    <p className="text-xs text-parchment/75 line-clamp-2">
                      {competition.description}
                    </p>
                  )}
                  <div className="pt-2 flex items-center justify-between text-xs text-parchment/80">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock size={14} className="text-gold" />
                      Timer: {competition.question_timer_seconds}s
                    </span>
                    <span className="inline-flex items-center gap-1.5 capitalize">
                      <CheckCircle size={14} className="text-gold" />
                      Buzzer: {competition.buzzer_state}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="mt-4 text-sm text-parchment/75">
                  No active competition loaded yet. Administrators can create and launch a
                  competition from the Admin Console.
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Three Role Entry Cards */}
        <section className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card className="flex flex-col justify-between p-6">
            <div>
              <div className="w-11 h-11 rounded-xl bg-burgundy/10 border border-burgundy/25 text-burgundy flex items-center justify-center mb-4">
                <BellRinging size={24} weight="duotone" />
              </div>
              <h2 className="font-heritage text-xl font-bold text-navy">Participating Teams</h2>
              <p className="mt-2 text-sm text-slate leading-relaxed">
                Scan the common QR code or open the buzzer link. Log in using your assigned Team
                Name and unique 6-digit PIN—one active device per team.
              </p>
            </div>
            <div className="mt-6">
              <Link
                to="/buzz"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-burgundy hover:underline"
              >
                Open Team Buzzer <ArrowRight size={15} />
              </Link>
            </div>
          </Card>

          <Card className="flex flex-col justify-between p-6">
            <div>
              <div className="w-11 h-11 rounded-xl bg-gold/15 border border-gold/40 text-gold-dark flex items-center justify-center mb-4">
                <Trophy size={24} weight="duotone" />
              </div>
              <h2 className="font-heritage text-xl font-bold text-navy">Audience & Scoreboard</h2>
              <p className="mt-2 text-sm text-slate leading-relaxed">
                Watch real-time standings, round-by-round point tallies, bonus awards, and official
                final rankings with instant Excel & PDF export.
              </p>
            </div>
            <div className="mt-6">
              <Link
                to="/scoreboard"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy hover:underline"
              >
                View Live Standings <ArrowRight size={15} />
              </Link>
            </div>
          </Card>

          <Card className="flex flex-col justify-between p-6">
            <div>
              <div className="w-11 h-11 rounded-xl bg-navy/10 border border-navy/20 text-navy flex items-center justify-center mb-4">
                <ShieldCheck size={24} weight="duotone" />
              </div>
              <h2 className="font-heritage text-xl font-bold text-navy">
                Quizmaster & Admin Console
              </h2>
              <p className="mt-2 text-sm text-slate leading-relaxed">
                Manage teams, issue 6-digit PINs, monitor device connections, control live
                questions and buzzers, and audit every competition action.
              </p>
            </div>
            <div className="mt-6 flex flex-wrap gap-4">
              <Link
                to="/control"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy hover:underline"
              >
                Control Panel <ArrowRight size={15} />
              </Link>
              <Link
                to="/admin"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate hover:text-navy hover:underline"
              >
                Admin Dashboard <ArrowRight size={15} />
              </Link>
            </div>
          </Card>
        </section>

        {/* Fair-Play Highlights */}
        <Card className="mt-10">
          <CardBody className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm">
            <div>
              <p className="font-heritage font-bold text-navy">Atomic Server Arbitration</p>
              <p className="text-slate mt-1">
                First-press detection runs inside an exclusive PostgreSQL transaction lock—client
                clocks never decide winners.
              </p>
            </div>
            <div>
              <p className="font-heritage font-bold text-navy">Strict Single-Device Lock</p>
              <p className="text-slate mt-1">
                Database-enforced unique active sessions ensure one connected device per team, with
                admin spare-device release.
              </p>
            </div>
            <div>
              <p className="font-heritage font-bold text-navy">Resilient Live Sync</p>
              <p className="text-slate mt-1">
                Automatic reconnection, persistent scoring ledger, and instant state recovery on
                refresh.
              </p>
            </div>
          </CardBody>
        </Card>
      </main>

      <QrJoinModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        competition={competition}
        competitionTitle={competition?.title}
      />
      <CompetitionRulesModal
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        competitionTitle={competition?.title}
        rulesText={competition?.rules_text}
        rounds={rounds}
      />
    </div>
  );
}
