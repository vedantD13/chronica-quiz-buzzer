import React from 'react';

/**
 * Refined chronometer-style SVG countdown dial.
 */
export function CountdownRing({ secondsLeft, totalSeconds = 30, size = 54, darkSurface = false }) {
  if (secondsLeft === null || secondsLeft === undefined) return null;

  const total = Math.max(1, Number(totalSeconds) || 30);
  const clamped = Math.max(0, Math.min(total, Number(secondsLeft)));
  const ratio = clamped / total;

  const strokeWidth = 3;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  const strokeColor =
    clamped <= 5 ? '#D94848' : clamped <= 10 ? '#702F3D' : '#C6A15B';

  const trackColor = darkSurface ? 'rgba(255, 253, 247, 0.16)' : 'rgba(23, 36, 58, 0.12)';
  const textColor =
    clamped <= 5 ? 'text-danger' : darkSurface ? 'text-ivory' : 'text-navy';

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={`${clamped} seconds remaining`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={trackColor}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 0.35s linear, stroke 0.2s ease' }}
        />
      </svg>
      <span className={`absolute font-mono text-xs sm:text-sm font-bold tabular-nums ${textColor}`}>
        {clamped}s
      </span>
    </div>
  );
}
