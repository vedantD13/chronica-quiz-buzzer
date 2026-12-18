import React from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { isSupabaseConfigured } from '../../lib/supabase';

export function ConfigBanner() {
  if (isSupabaseConfigured) return null;

  return (
    <div className="bg-burgundy text-ivory border-b border-gold/40 px-4 py-3">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="flex items-center gap-2.5">
          <WarningCircle size={20} weight="fill" className="text-gold shrink-0" />
          <span>
            <strong>Supabase not configured:</strong> Add{' '}
            <code className="px-1.5 py-0.5 rounded bg-navy/40 text-gold text-xs">
              VITE_SUPABASE_URL
            </code>{' '}
            and{' '}
            <code className="px-1.5 py-0.5 rounded bg-navy/40 text-gold text-xs">
              VITE_SUPABASE_ANON_KEY
            </code>{' '}
            to <code className="px-1.5 py-0.5 rounded bg-navy/40 text-gold text-xs">.env</code> and
            run the SQL migrations in <code className="text-xs">supabase/migrations/</code>.
          </span>
        </div>
      </div>
    </div>
  );
}
