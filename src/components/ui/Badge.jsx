import React from 'react';

const BADGE_STYLES = {
  gold: 'bg-gold/20 text-navy border-gold/40',
  navy: 'bg-navy text-gold border-navy',
  burgundy: 'bg-burgundy/12 text-burgundy border-burgundy/30',
  success: 'bg-success/12 text-success border-success/30',
  danger: 'bg-danger/12 text-danger border-danger/30',
  neutral: 'bg-neutral/15 text-neutral border-neutral/30',
};

export function Badge({ children, tone = 'neutral', className = '' }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
        BADGE_STYLES[tone] || BADGE_STYLES.neutral
      } ${className}`}
    >
      {children}
    </span>
  );
}
