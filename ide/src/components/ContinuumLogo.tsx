import React, { useId } from 'react';

interface ContinuumLogoProps {
  className?: string;
  size?: number;
}

/**
 * Curved Penrose triangle app emblem — theme-adaptive variant of the
 * standalone app icon (/continuum-icon.svg). Reserved for app icon contexts.
 */
export const ContinuumLogoMark: React.FC<ContinuumLogoProps> = ({ className = '', size = 28 }) => {
  const uid = useId().replace(/:/g, '');
  const faceAId = `cm-pa-${uid}`;
  const faceBId = `cm-pb-${uid}`;
  const faceCId = `cm-pc-${uid}`;
  const glowId = `cm-gl-${uid}`;
  const rimId = `cm-rm-${uid}`;
  const armId = `cm-arm-${uid}`;
  const hiId = `cm-hi-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 continuum-logo-mark-svg ${className}`}
    >
      <defs>
        <radialGradient id={glowId} cx="50%" cy="54%" r="48%">
          <stop offset="0%" stopColor="var(--accent-primary)" stopOpacity="0.32" />
          <stop offset="60%" stopColor="var(--accent-hover)" stopOpacity="0.10" />
          <stop offset="100%" stopColor="var(--bg-surface)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={rimId} x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--accent-primary)" stopOpacity="0.72" />
          <stop offset="50%" stopColor="var(--border-strong)" stopOpacity="0.9" />
          <stop offset="100%" stopColor="var(--accent-hover)" stopOpacity="0.72" />
        </linearGradient>
        <linearGradient id={faceAId} x1="22" y1="18" x2="52" y2="51" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--text-primary)" />
          <stop offset="45%" stopColor="var(--accent-hover)" />
          <stop offset="100%" stopColor="var(--accent-primary)" />
        </linearGradient>
        <linearGradient id={faceBId} x1="20" y1="18" x2="52" y2="51" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--accent-hover)" />
          <stop offset="55%" stopColor="var(--accent-primary)" />
          <stop offset="100%" stopColor="var(--text-secondary)" />
        </linearGradient>
        <linearGradient id={faceCId} x1="22" y1="18" x2="52" y2="51" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--text-primary)" stopOpacity="0.88" />
          <stop offset="52%" stopColor="var(--accent-primary)" stopOpacity="0.9" />
          <stop offset="100%" stopColor="var(--accent-hover)" stopOpacity="0.82" />
        </linearGradient>
        <path
          id={armId}
          d="M27.92,41.02 L34.82,29.07 Q42.04,39.38 47.36,50.79 L50.50,50.79 Q53.00,50.79 51.20,47.67 Q45.91,34.70 37.32,23.63 Q34.82,19.30 32.32,23.63 Q25.91,31.52 22.28,41.02 Z"
        />
        <path
          id={hiId}
          d="M23.38,39.11 Q26.68,30.70 32.32,23.63 Q34.82,19.30 37.32,23.63"
        />
      </defs>

      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="16"
        fill="var(--bg-surface)"
        stroke={`url(#${rimId})`}
        strokeWidth="2"
      />
      <rect x="4" y="4" width="56" height="56" rx="14" fill={`url(#${glowId})`} />

      <g transform="translate(0 -4.8)">
        <g>
          <use href={`#${armId}`} fill={`url(#${faceAId})`} stroke="var(--bg-header)" strokeWidth="1.5" strokeLinejoin="round" />
          <use href={`#${hiId}`} stroke="var(--text-primary)" strokeOpacity="0.48" strokeWidth="1.2" strokeLinecap="round" />
        </g>
        <g transform="rotate(120 32 38.66)">
          <use href={`#${armId}`} fill={`url(#${faceBId})`} stroke="var(--bg-header)" strokeWidth="1.5" strokeLinejoin="round" />
          <use href={`#${hiId}`} stroke="var(--text-primary)" strokeOpacity="0.42" strokeWidth="1.2" strokeLinecap="round" />
        </g>
        <g transform="rotate(240 32 38.66)">
          <use href={`#${armId}`} fill={`url(#${faceCId})`} stroke="var(--bg-header)" strokeWidth="1.5" strokeLinejoin="round" />
          <use href={`#${hiId}`} stroke="var(--text-primary)" strokeOpacity="0.44" strokeWidth="1.2" strokeLinecap="round" />
        </g>
        <polygon
          points="32.00,33.95 36.08,41.02 27.92,41.02"
          fill="var(--bg-header)"
          stroke="var(--accent-primary)"
          strokeOpacity="0.65"
          strokeWidth="1.15"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="38.66" r="1.4" fill="var(--text-primary)" fillOpacity="0.88" />
      </g>
    </svg>
  );
};

/**
 * Larger standalone stylized SVG wordmark for "Continuum" (icon intentionally
 * omitted and reserved for the app icon). Features a gradient open precision C,
 * a faceted accent diamond dot on the i, and a flowing sine-wave ligature
 * beneath the continuous double-u pair. Adapts seamlessly to all 36 themes.
 */
export const ContinuumWordmark: React.FC<{ size?: number; fluid?: boolean }> = ({
  size = 32,
  fluid = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const cGradId = `cm-wc-${uid}`;
  const waveGradId = `cm-ww-${uid}`;
  const wordHeight = size;
  const wordWidth = Math.round((wordHeight * 126) / 28);

  return (
    <span
      className="inline-flex items-center select-none whitespace-nowrap shrink-0"
      aria-label="Continuum"
    >
      <svg
        width={fluid ? undefined : wordWidth}
        height={fluid ? undefined : wordHeight}
        viewBox="0 0 126 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 overflow-visible continuum-wordmark-svg${fluid ? ' continuum-wordmark-fluid' : ''}`}
      >
        <defs>
          <linearGradient id={cGradId} x1="2" y1="6" x2="17" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--accent-primary)" />
            <stop offset="52%" stopColor="var(--accent-hover)" />
            <stop offset="100%" stopColor="var(--text-primary)" />
          </linearGradient>
          <linearGradient id={waveGradId} x1="74" y1="24" x2="104" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--accent-primary)" stopOpacity="0.18" />
            <stop offset="35%" stopColor="var(--accent-primary)" />
            <stop offset="68%" stopColor="var(--accent-hover)" />
            <stop offset="100%" stopColor="var(--text-primary)" stopOpacity="0.18" />
          </linearGradient>
        </defs>

        {/* C — sculpted open precision arc with accent gradient sweep */}
        <path
          d="M15.4 8.6A7.3 7.4 0 1 0 15.4 18.4"
          stroke={`url(#${cGradId})`}
          strokeWidth="2.65"
          strokeLinecap="round"
        />

        {/* o */}
        <circle
          cx="23.8"
          cy="16"
          r="4.9"
          stroke="var(--text-primary)"
          strokeWidth="2.4"
        />

        {/* n */}
        <path
          d="M33.2 11.2V21M33.2 15.2C33.2 12.1 35.2 11 37.9 11C40.6 11 42.6 12.2 42.6 15.2V21"
          stroke="var(--text-primary)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* t */}
        <path
          d="M49.6 7.2V18C49.6 20.1 50.8 21.1 52.7 21.1C53.4 21.1 53.9 20.9 54.3 20.7M46.5 11.2H54.1"
          stroke="var(--text-primary)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* i — stem + faceted accent diamond dot */}
        <path
          d="M58.4 11.5V21"
          stroke="var(--text-primary)"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M58.4 5.0L60.6 7.2L58.4 9.4L56.2 7.2Z"
          fill="var(--accent-primary)"
        />

        {/* n */}
        <path
          d="M63.4 11.2V21M63.4 15.2C63.4 12.1 65.4 11 68.1 11C70.8 11 72.8 12.2 72.8 15.2V21"
          stroke="var(--text-primary)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* u u — double harmonic bowls */}
        <path
          d="M77.4 11.2V16.7C77.4 19.6 79.3 21 81.9 21C84.4 21 86.4 19.6 86.4 16.7V11.2"
          stroke="var(--text-primary)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M90.4 11.2V16.7C90.4 19.6 92.3 21 94.9 21C97.4 21 99.4 19.6 99.4 16.7V11.2"
          stroke="var(--text-primary)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Continuous sine-wave ligature flowing beneath the uu pair */}
        <path
          d="M75.5 24.4C80.5 22.8 84.2 26.1 88.4 24.4C92.6 22.7 96.3 26 101.3 24.4"
          stroke={`url(#${waveGradId})`}
          strokeWidth="1.75"
          strokeLinecap="round"
        />

        {/* m */}
        <path
          d="M104.2 11.2V21M104.2 15.0C104.2 12.0 106.2 11 108.7 11C111.2 11 113.2 12.0 113.2 15.0V21M113.2 15.0C113.2 12.0 115.2 11 117.7 11C120.2 11 122.2 12.0 122.2 15.0V21"
          stroke="var(--text-primary)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
};
