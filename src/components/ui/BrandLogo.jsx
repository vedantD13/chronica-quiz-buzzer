import React from 'react';

/**
 * Original Chronica emblem: Octagonal archival seal + chronometer meridian ticks +
 * stylized 'C' resonance arc + Deep Burgundy center pivot jewel.
 */
export function BrandMark({ size = 38, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <polygon
        points="22,4 42,4 60,22 60,42 42,60 22,60 4,42 4,22"
        fill="#17243A"
        stroke="#C6A15B"
        strokeWidth="2.5"
      />
      <polygon
        points="24,9 40,9 55,24 55,40 40,55 24,55 9,40 9,24"
        stroke="#C6A15B"
        strokeOpacity="0.35"
        strokeWidth="1"
      />
      <path
        d="M32 10V15M32 49V54M10 32H15M49 32H54"
        stroke="#C6A15B"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M42.5 21.5C39.8 18.8 36.1 17.2 32 17.2C23.8 17.2 17.2 23.8 17.2 32C17.2 40.2 23.8 46.8 32 46.8C36.1 46.8 39.8 45.2 42.5 42.5"
        stroke="#FFFDF7"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M38.5 26C36.8 24.3 34.5 23.3 32 23.3C27.2 23.3 23.3 27.2 23.3 32C23.3 36.8 27.2 40.7 32 40.7C34.5 40.7 36.8 39.7 38.5 38"
        stroke="#C6A15B"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path d="M32 32L44 32" stroke="#C6A15B" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="32" cy="32" r="4.2" fill="#702F3D" stroke="#C6A15B" strokeWidth="1.6" />
    </svg>
  );
}

export function BrandLogo({
  size = 38,
  subtitle = 'Heritage Quiz & Buzzer',
  dark = true,
  compact = false,
}) {
  return (
    <div className="inline-flex items-center gap-2.5 sm:gap-3 min-w-0">
      <BrandMark size={size} />
      {!compact && (
        <div className="min-w-0">
          <span
            className={`font-heritage text-base sm:text-lg font-bold tracking-tight block leading-none truncate ${
              dark ? 'text-ivory' : 'text-navy'
            }`}
          >
            Chronica
          </span>
          {subtitle && (
            <span
              className={`text-[10px] uppercase tracking-[0.18em] block mt-0.5 truncate ${
                dark ? 'text-gold/90' : 'text-burgundy'
              }`}
            >
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
