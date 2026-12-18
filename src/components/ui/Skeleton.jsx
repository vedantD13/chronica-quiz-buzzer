import React from 'react';
import { Card } from './Card';

export function SkeletonBlock({ className = '' }) {
  return (
    <div
      aria-hidden="true"
      className={`archival-skeleton rounded-lg ${className}`}
    />
  );
}

export function SkeletonStatCards({ count = 4 }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {Array.from({ length: count }).map((_, idx) => (
        <Card key={idx} className="p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2.5 flex-1">
              <SkeletonBlock className="h-3 w-24" />
              <SkeletonBlock className="h-8 w-16" />
              <SkeletonBlock className="h-3 w-32" />
            </div>
            <SkeletonBlock className="w-11 h-11 rounded-lg shrink-0" />
          </div>
        </Card>
      ))}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }) {
  return (
    <div className="p-5 space-y-3.5">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="flex flex-wrap items-center justify-between gap-4 p-3.5 rounded-xl border border-parchment-dark bg-parchment/30"
        >
          <div className="space-y-2 flex-1 min-w-[180px]">
            <SkeletonBlock className="h-4 w-44 max-w-full" />
            <SkeletonBlock className="h-3 w-28" />
          </div>
          <div className="flex items-center gap-2.5">
            <SkeletonBlock className="h-6 w-20 rounded-full" />
            <SkeletonBlock className="h-8 w-24 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}
