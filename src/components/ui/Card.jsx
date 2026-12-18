import React from 'react';
import { Link } from 'react-router-dom';

export function Card({ children, className = '', ...props }) {
  return (
    <div
      className={`bg-ivory border border-gold/35 rounded-xl shadow-[0_2px_10px_rgba(23,36,58,0.04)] ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action, className = '' }) {
  return (
    <div
      className={`flex flex-wrap items-start justify-between gap-3 px-5 py-4 border-b border-gold/25 ${className}`}
    >
      <div>
        <h3 className="font-heritage text-lg font-bold text-navy tracking-tight">{title}</h3>
        {subtitle && <p className="text-sm text-slate mt-0.5">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function CardBody({ children, className = '' }) {
  return <div className={`p-5 ${className}`}>{children}</div>;
}

export function StatCard({ label, value, hint, icon: Icon, accent = 'gold', to }) {
  const accentStyles = {
    gold: 'bg-gold/15 text-gold-dark border-gold/35',
    navy: 'bg-navy/10 text-navy border-navy/20',
    burgundy: 'bg-burgundy/10 text-burgundy border-burgundy/25',
    success: 'bg-success/10 text-success border-success/25',
    danger: 'bg-danger/10 text-danger border-danger/25',
  };

  const inner = (
    <Card
      className={`p-5 ${
        to
          ? 'transition-all hover:border-gold hover:shadow-[0_4px_16px_rgba(23,36,58,0.08)] cursor-pointer'
          : ''
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate">
            {label}
          </p>
          <p className="mt-2 font-heritage text-3xl font-bold text-navy tabular-nums">{value}</p>
          {hint && <p className="mt-1 text-xs text-slate">{hint}</p>}
        </div>
        {Icon && (
          <div className={`p-2.5 rounded-lg border ${accentStyles[accent] || accentStyles.gold}`}>
            <Icon size={22} weight="duotone" />
          </div>
        )}
      </div>
    </Card>
  );

  return to ? (
    <Link to={to} className="block focus:outline-none">
      {inner}
    </Link>
  ) : (
    inner
  );
}
