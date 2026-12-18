import React from 'react';
import { CaretDown } from '@phosphor-icons/react';

export function CompetitionSelector({ competitions, selectedId, onChange, compact = false }) {
  if (!competitions || competitions.length === 0) {
    return null;
  }

  return (
    <div className="flex items-center gap-2">
      {!compact && (
        <label
          htmlFor="competition-select"
          className="text-xs font-semibold uppercase tracking-wider text-slate whitespace-nowrap hidden sm:inline"
        >
          Competition:
        </label>
      )}
      <div className="relative">
        <select
          id="competition-select"
          aria-label="Select active competition"
          value={selectedId || ''}
          onChange={(e) => onChange(e.target.value)}
          className="appearance-none pl-3 pr-8 py-1.5 rounded-lg bg-ivory border border-gold/45 text-navy text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-gold/40 max-w-[180px] sm:max-w-[250px] truncate cursor-pointer"
        >
          {competitions.map((comp) => (
            <option key={comp.id} value={comp.id}>
              {comp.title} ({comp.status})
            </option>
          ))}
        </select>
        <CaretDown
          size={14}
          weight="bold"
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-gold-dark"
        />
      </div>
    </div>
  );
}
