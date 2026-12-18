import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  Gauge,
  UsersThree,
  Books,
  Broadcast,
  Trophy,
  ClockCounterClockwise,
  ProjectorScreen,
  BookOpenText,
  SignOut,
  List,
  X,
  QrCode,
  CaretLeft,
  CaretRight,
} from '@phosphor-icons/react';
import { BrandLogo } from '../ui/BrandLogo';
import { useAuth } from '../../contexts/AuthContext';
import { useCompetition } from '../../contexts/CompetitionContext';
import { ConfigBanner } from '../ui/ConfigBanner';
import { OfflineNotice } from '../ui/EmptyState';
import { QrJoinModal } from '../ui/QrJoinModal';
import { CompetitionSelector } from '../ui/CompetitionSelector';
import { Button } from '../ui/Button';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';

const NAV_GROUPS = [
  {
    heading: 'Live Event',
    items: [
      { to: '/admin', label: 'Dashboard', icon: Gauge, end: true },
      { to: '/control', label: 'Control Panel', icon: Broadcast },
    ],
  },
  {
    heading: 'Preparation & Results',
    items: [
      { to: '/admin/teams', label: 'Teams & Devices', icon: UsersThree },
      { to: '/admin/rounds', label: 'Rounds & Questions', icon: Books },
      { to: '/admin/scoreboard', label: 'Scoreboard', icon: Trophy },
    ],
  },
];

const PAGE_TITLES = {
  '/admin': 'Competition Overview',
  '/control': 'Quizmaster Control Panel',
  '/admin/teams': 'Teams & Device Registry',
  '/admin/rounds': 'Rounds & Question Bank',
  '/admin/scoreboard': 'Scoreboard & Exports',
  '/admin/audit': 'Audit Logs & Staff',
  '/admin/logs': 'Activity Logs',
  '/admin/admins': 'Admin Staff',
  '/admin/manual': 'Administrator Manual',
};

const SUBROUTE_PARENTS = {
  '/admin/audit': { label: 'Dashboard', to: '/admin' },
  '/admin/logs': { label: 'Audit & Staff', to: '/admin/audit' },
  '/admin/admins': { label: 'Audit & Staff', to: '/admin/audit?tab=staff' },
  '/admin/manual': { label: 'Dashboard', to: '/admin' },
};

export function AdminLayout() {
  const { adminProfile, signOut } = useAuth();
  const { competitions, competitionId, setCompetitionId, activeCompetition, refreshCompetitions } =
    useCompetition();
  const isOnline = useNetworkStatus();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('hq_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [qrOpen, setQrOpen] = useState(false);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('hq_sidebar_collapsed', String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/admin/login');
  };

  const currentTitle = PAGE_TITLES[location.pathname] || 'Chronica Console';
  const parentCrumb = SUBROUTE_PARENTS[location.pathname] || null;
  const showLiveControlPill = Boolean(
    activeCompetition &&
      activeCompetition.status !== 'completed' &&
      location.pathname !== '/control'
  );
  const livePillTone =
    activeCompetition?.winning_team_id
      ? 'bg-success/15 text-success border-success/40'
      : activeCompetition?.buzzer_state === 'open'
      ? 'bg-success/15 text-success border-success/40'
      : activeCompetition?.status === 'paused'
      ? 'bg-danger/10 text-danger border-danger/35'
      : 'bg-parchment text-navy border-gold/45';
  const livePillLabel = activeCompetition?.winning_team_id
    ? 'Winner Confirmed'
    : activeCompetition?.status === 'paused'
    ? 'Paused'
    : activeCompetition?.buzzer_state === 'open'
    ? 'Buzzer OPEN'
    : 'Control Panel';

  const renderSidebar = (isCompact = false) => (
    <div className="flex flex-col h-full bg-navy text-ivory select-none">
      <div
        className={`h-16 border-b border-gold/25 flex items-center ${
          isCompact ? 'justify-center px-2' : 'justify-between px-5'
        }`}
      >
        <Link to="/" className="min-w-0">
          <BrandLogo size={36} subtitle="Quiz Console" compact={isCompact} />
        </Link>

        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-parchment/80 hover:bg-white/10"
          aria-label="Close navigation"
        >
          <X size={20} />
        </button>
      </div>

      <nav className="flex-1 px-3 py-6 space-y-6 overflow-y-auto">
        {NAV_GROUPS.map((group) => (
          <div key={group.heading}>
            {!isCompact && (
              <p className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-parchment/50">
                {group.heading}
              </p>
            )}
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    title={isCompact ? item.label : undefined}
                    onClick={() => setSidebarOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center ${
                        isCompact ? 'justify-center px-2 py-2.5' : 'gap-3 px-3.5 py-2.5'
                      } rounded-lg text-sm font-medium transition-colors duration-150 ${
                        isActive
                          ? 'bg-gold text-navy font-semibold shadow-xs'
                          : 'text-parchment/80 hover:bg-white/8 hover:text-ivory'
                      }`
                    }
                  >
                    <Icon size={19} weight="duotone" className="shrink-0" />
                    {!isCompact && <span className="truncate">{item.label}</span>}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-gold/20 space-y-2">
        <div
          className={`flex items-center ${
            isCompact ? 'justify-center' : 'justify-between gap-2 px-2.5'
          } py-2 rounded-lg bg-white/5`}
        >
          {!isCompact && (
            <div className="min-w-0">
              <p className="text-xs font-semibold text-ivory truncate">
                {adminProfile?.full_name || 'Quizmaster'}
              </p>
              <p className="text-[11px] text-parchment/65 truncate">{adminProfile?.email}</p>
            </div>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            title="Sign out"
            className="p-1.5 rounded-lg text-parchment/75 hover:text-danger hover:bg-white/10 transition-colors cursor-pointer"
          >
            <SignOut size={18} />
          </button>
        </div>

        <button
          type="button"
          onClick={toggleCollapsed}
          className="hidden lg:flex w-full items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs text-parchment/65 hover:text-gold hover:bg-white/5 transition-colors cursor-pointer"
          title={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {isCompact ? <CaretRight size={15} /> : <CaretLeft size={15} />}
          {!isCompact && <span>Collapse</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] flex flex-col bg-parchment">
      <div className="print:hidden">
        <ConfigBanner />
        {!isOnline && <OfflineNotice compact onRetry={refreshCompetitions} />}
      </div>
      <div className="flex-1 flex">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden lg:block print:hidden shrink-0 border-r border-gold/25 transition-[width] duration-200 ${
            collapsed ? 'w-[72px]' : 'w-60'
          }`}
        >
          <div className="sticky top-0 h-[100dvh]">{renderSidebar(collapsed)}</div>
        </aside>

        {/* Mobile Drawer */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-40 lg:hidden print:hidden flex">
            <div
              className="fixed inset-0 bg-navy/60"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
            <div className="relative w-64 max-w-[85vw] z-10 h-full">{renderSidebar(false)}</div>
          </div>
        )}

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Clean Top Utility Header */}
          <header className="print:hidden bg-ivory/95 backdrop-blur-xs border-b border-gold/30 sticky top-0 z-20">
            <div className="px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  className="lg:hidden p-2 -ml-2 rounded-lg text-navy hover:bg-parchment-dark/60 shrink-0"
                  aria-label="Open navigation"
                >
                  <List size={22} />
                </button>
                <div className="min-w-0">
                  {parentCrumb ? (
                    <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate">
                      <Link to={parentCrumb.to} className="text-burgundy hover:underline">
                        {parentCrumb.label}
                      </Link>
                      <span>/</span>
                      <span className="truncate">Chronica</span>
                    </div>
                  ) : (
                    <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-burgundy hidden sm:block">
                      Chronica
                    </p>
                  )}
                  <h1 className="font-heritage text-base sm:text-lg font-bold text-navy truncate leading-tight">
                    {currentTitle}
                  </h1>
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {showLiveControlPill && (
                  <Link
                    to="/control"
                    title="Jump to Live Quizmaster Control Panel"
                    className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold transition-colors hover:opacity-85 ${livePillTone}`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        activeCompetition?.buzzer_state === 'open'
                          ? 'bg-success animate-pulse'
                          : activeCompetition?.status === 'paused'
                          ? 'bg-danger'
                          : 'bg-gold'
                      }`}
                    />
                    <span>{livePillLabel}</span>
                  </Link>
                )}
                <div className="hidden sm:block">
                  <CompetitionSelector
                    competitions={competitions}
                    selectedId={competitionId}
                    onChange={setCompetitionId}
                    compact
                  />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setQrOpen(true)}
                  title="Team Join QR"
                >
                  <QrCode size={16} className="text-burgundy" />
                  <span className="hidden md:inline">Join QR</span>
                </Button>
                <Link to="/stage" target="_blank" rel="noreferrer" title="Open Stage Projector View">
                  <Button size="sm" variant="outline">
                    <ProjectorScreen size={16} className="text-navy" />
                    <span className="hidden xl:inline">Stage</span>
                  </Button>
                </Link>
                <NavLink to="/admin/audit" title="Audit Logs & Staff">
                  {({ isActive }) => (
                    <Button size="sm" variant={isActive ? 'navy' : 'ghost'}>
                      <ClockCounterClockwise size={16} />
                      <span className="hidden xl:inline">Audit</span>
                    </Button>
                  )}
                </NavLink>
                <NavLink to="/admin/manual" title="Admin Operations Manual">
                  {({ isActive }) => (
                    <Button size="sm" variant={isActive ? 'navy' : 'ghost'}>
                      <BookOpenText size={16} className="text-gold-dark" />
                      <span className="hidden md:inline">Manual</span>
                    </Button>
                  )}
                </NavLink>
              </div>
            </div>

            {/* Mobile Competition Selector Sub-strip (<640px) */}
            {competitions.length > 0 && (
              <div className="sm:hidden px-4 pb-2.5 pt-1 border-t border-parchment-dark/70 flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate">
                  Active:
                </span>
                <CompetitionSelector
                  competitions={competitions}
                  selectedId={competitionId}
                  onChange={setCompetitionId}
                  compact
                />
              </div>
            )}
          </header>

          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1380px] w-full mx-auto">
            <Outlet />
          </main>
        </div>
      </div>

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
