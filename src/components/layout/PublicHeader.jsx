import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Compass,
  Trophy,
  BellRinging,
  ShieldCheck,
  ProjectorScreen,
  List,
  X,
} from '@phosphor-icons/react';
import { ConfigBanner } from '../ui/ConfigBanner';
import { OfflineNotice } from '../ui/EmptyState';
import { BrandLogo } from '../ui/BrandLogo';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';

export function PublicHeader() {
  const location = useLocation();
  const isOnline = useNetworkStatus();
  const [mobileOpen, setMobileOpen] = useState(false);

  const primaryNav = [
    { to: '/', label: 'Portal', icon: Compass },
    { to: '/buzz', label: 'Buzzer', icon: BellRinging },
    { to: '/scoreboard', label: 'Scoreboard', icon: Trophy },
  ];

  const utilityNav = [
    { to: '/stage', label: 'Stage', icon: ProjectorScreen },
    { to: '/admin', label: 'Admin', icon: ShieldCheck },
  ];

  const allNavItems = [...primaryNav, ...utilityNav];

  const renderNavLink = (item, muted = false, onClick = undefined) => {
    const Icon = item.icon;
    const active =
      item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to);
    return (
      <Link
        key={item.to}
        to={item.to}
        onClick={onClick}
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
          active
            ? 'bg-gold text-navy font-semibold'
            : muted
            ? 'text-parchment/65 hover:text-parchment hover:bg-white/8 text-xs'
            : 'text-parchment/85 hover:text-ivory hover:bg-white/10'
        }`}
      >
        <Icon size={muted ? 15 : 16} weight={active ? 'fill' : 'regular'} />
        <span>{item.label}</span>
      </Link>
    );
  };

  return (
    <>
      <ConfigBanner />
      {!isOnline && <OfflineNotice compact />}
      <header className="bg-navy text-ivory border-b border-gold/40 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link to="/" className="shrink-0 group">
            <BrandLogo size={36} subtitle="Heritage Quiz & Buzzer" />
          </Link>

          {/* Desktop / Tablet Nav — Participant primary + muted Host utilities */}
          <nav className="hidden md:flex items-center gap-1.5">
            {primaryNav.map((item) => renderNavLink(item, false))}
            <span className="h-5 w-px bg-gold/25 mx-1.5" aria-hidden="true" />
            {utilityNav.map((item) => renderNavLink(item, true))}
          </nav>

          {/* Mobile Menu Toggle */}
          <div className="flex md:hidden items-center gap-2">
            <Link
              to="/buzz"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold text-navy text-xs font-semibold"
            >
              <BellRinging size={14} weight="fill" />
              Buzz
            </Link>
            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              className="p-2 rounded-lg text-gold hover:bg-white/10 cursor-pointer"
            >
              {mobileOpen ? <X size={22} /> : <List size={22} />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Navigation */}
        {mobileOpen && (
          <nav className="md:hidden border-t border-gold/25 bg-navy-light px-4 py-3 grid grid-cols-2 gap-2">
            {allNavItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.to === '/'
                  ? location.pathname === '/'
                  : location.pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium ${
                    active
                      ? 'bg-gold text-navy font-semibold'
                      : 'text-parchment hover:bg-white/10'
                  }`}
                >
                  <Icon size={17} weight={active ? 'fill' : 'regular'} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        )}
      </header>
    </>
  );
}
