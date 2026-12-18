import React from 'react';
import { ArrowsClockwise } from '@phosphor-icons/react';
import { Button } from './Button';

function CrestIllustration({ variant }) {
  if (variant === 'offline') {
    return (
      <svg
        viewBox="0 0 120 96"
        className="w-28 h-22 mx-auto"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <circle cx="60" cy="48" r="34" stroke="#C6A15B" strokeWidth="1.75" strokeDasharray="4 4" />
        <circle cx="60" cy="48" r="24" stroke="#17243A" strokeWidth="1.5" strokeOpacity="0.25" />
        <path
          d="M60 22V30M60 66V74M34 48H42M78 48H86"
          stroke="#C6A15B"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <path
          d="M52 56L68 40M50 42L70 54"
          stroke="#D94848"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="60" cy="48" r="4" fill="#17243A" />
      </svg>
    );
  }

  if (variant === 'trophy') {
    return (
      <svg
        viewBox="0 0 120 96"
        className="w-28 h-22 mx-auto"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <circle cx="60" cy="46" r="34" fill="#F3EBDD" stroke="#C6A15B" strokeWidth="1.5" />
        <path
          d="M44 30H76V44C76 52.8 68.8 60 60 60C51.2 60 44 52.8 44 44V30Z"
          fill="#FFFDF7"
          stroke="#17243A"
          strokeWidth="1.8"
        />
        <path
          d="M44 34H36C36 42 39 46 44 47M76 34H84C84 42 81 46 76 47"
          stroke="#C6A15B"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path d="M60 60V70M49 70H71" stroke="#17243A" strokeWidth="2" strokeLinecap="round" />
        <path d="M53 39H67" stroke="#702F3D" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (variant === 'scroll') {
    return (
      <svg
        viewBox="0 0 120 96"
        className="w-28 h-22 mx-auto"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect
          x="30"
          y="22"
          width="60"
          height="52"
          rx="6"
          fill="#FFFDF7"
          stroke="#C6A15B"
          strokeWidth="1.75"
        />
        <rect
          x="35"
          y="27"
          width="50"
          height="42"
          rx="3"
          stroke="#17243A"
          strokeOpacity="0.18"
          strokeWidth="1.2"
        />
        <path
          d="M44 39H76M44 48H72M44 57H64"
          stroke="#17243A"
          strokeOpacity="0.5"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="76" cy="59" r="6" fill="#702F3D" fillOpacity="0.15" stroke="#702F3D" strokeWidth="1.5" />
      </svg>
    );
  }

  // Default archival shield / crest
  return (
    <svg
      viewBox="0 0 120 96"
      className="w-28 h-22 mx-auto"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="60" cy="48" r="36" fill="#F3EBDD" stroke="#C6A15B" strokeWidth="1.4" strokeDasharray="3 3" />
      <path
        d="M60 20L82 28V47C82 61 72 71 60 76C48 71 38 61 38 47V28L60 20Z"
        fill="#FFFDF7"
        stroke="#17243A"
        strokeWidth="1.8"
      />
      <path
        d="M60 27L75 32.5V47C75 57.5 68 65 60 69C52 65 45 57.5 45 47V32.5L60 27Z"
        stroke="#C6A15B"
        strokeWidth="1.3"
      />
      <path
        d="M53 48H67M60 41V55"
        stroke="#702F3D"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function EmptyState({
  variant = 'crest',
  title,
  description,
  action,
  className = '',
}) {
  return (
    <div className={`px-6 py-10 text-center flex flex-col items-center ${className}`}>
      <CrestIllustration variant={variant} />
      <h3 className="font-heritage text-lg sm:text-xl font-bold text-navy mt-3">{title}</h3>
      {description && (
        <p className="text-sm text-slate mt-1.5 max-w-md leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function OfflineNotice({ onRetry, compact = false }) {
  if (compact) {
    return (
      <div className="bg-burgundy text-ivory border-b border-gold/40 px-4 py-2 text-xs sm:text-sm">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>No internet connection:</strong> Live updates are paused until your network
            reconnects.
          </span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-gold text-navy font-semibold text-xs cursor-pointer"
            >
              <ArrowsClockwise size={13} /> Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <EmptyState
      variant="offline"
      title="No Internet Connection"
      description="Unable to reach the Chronica server. Check your Wi-Fi or mobile data connection; your session will resume automatically once back online."
      action={
        onRetry && (
          <Button variant="primary" onClick={onRetry}>
            <ArrowsClockwise size={16} /> Retry Connection
          </Button>
        )
      }
    />
  );
}
