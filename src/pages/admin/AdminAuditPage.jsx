import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClockCounterClockwise, ShieldCheck } from '@phosphor-icons/react';
import { AdminLogsPage } from './AdminLogsPage';
import { AdminAdminsPage } from './AdminAdminsPage';

export function AdminAuditPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'staff' ? 'staff' : 'logs';
  const [tab, setTab] = useState(initialTab);

  const switchTab = (next) => {
    setTab(next);
    setSearchParams({ tab: next });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 border-b border-gold/30 pb-3">
        <button
          type="button"
          onClick={() => switchTab('logs')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
            tab === 'logs'
              ? 'bg-navy text-gold font-semibold'
              : 'text-slate hover:text-navy hover:bg-parchment-dark/60'
          }`}
        >
          <ClockCounterClockwise size={17} />
          Activity Logs
        </button>
        <button
          type="button"
          onClick={() => switchTab('staff')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
            tab === 'staff'
              ? 'bg-navy text-gold font-semibold'
              : 'text-slate hover:text-navy hover:bg-parchment-dark/60'
          }`}
        >
          <ShieldCheck size={17} />
          Admin Staff
        </button>
      </div>

      {tab === 'logs' ? <AdminLogsPage /> : <AdminAdminsPage />}
    </div>
  );
}
