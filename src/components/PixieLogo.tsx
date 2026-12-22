import { useId } from 'react';

interface PixieLogoProps {
  size?: number;
  className?: string;
  animated?: boolean;
}

/**
 * Custom Snap Shift / Pixie AI prism-spark brand mark.
 * Three translucent layered data planes converging into a luminous 4-point AI spark.
 */
export function PixieLogo({ size = 36, className = '', animated = true }: PixieLogoProps) {
  const uid = useId().replace(/:/g, '');
  const gradStar = `pixieStar-${uid}`;
  const gradTop = `pixieTop-${uid}`;
  const gradMid = `pixieMid-${uid}`;
  const gradBot = `pixieBot-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradStar} x1="22" y1="4" x2="42" y2="25" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4F46E5" />
          <stop offset="0.52" stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#22D3EE" />
        </linearGradient>
        <linearGradient id={gradTop} x1="10" y1="24" x2="54" y2="44" gradientUnits="userSpaceOnUse">
          <stop stopColor="#22D3EE" stopOpacity="0.96" />
          <stop offset="1" stopColor="#38BDF8" stopOpacity="0.88" />
        </linearGradient>
        <linearGradient id={gradMid} x1="10" y1="32" x2="54" y2="52" gradientUnits="userSpaceOnUse">
          <stop stopColor="#8B5CF6" stopOpacity="0.92" />
          <stop offset="1" stopColor="#6366F1" stopOpacity="0.88" />
        </linearGradient>
        <linearGradient id={gradBot} x1="10" y1="40" x2="54" y2="60" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4F46E5" stopOpacity="0.96" />
          <stop offset="1" stopColor="#3730A3" stopOpacity="0.92" />
        </linearGradient>
      </defs>

      <path
        d="M29.4 39.2a6 6 0 0 1 5.2 0l17 8.1a2.6 2.6 0 0 1 0 4.7l-17 8.1a6 6 0 0 1-5.2 0l-17-8.1a2.6 2.6 0 0 1 0-4.7l17-8.1Z"
        fill={`url(#${gradBot})`}
      />
      <path
        d="M29.4 31.4a6 6 0 0 1 5.2 0l17 8.1a2.6 2.6 0 0 1 0 4.7l-17 8.1a6 6 0 0 1-5.2 0l-17-8.1a2.6 2.6 0 0 1 0-4.7l17-8.1Z"
        fill={`url(#${gradMid})`}
      />
      <path
        d="M29.4 23.6a6 6 0 0 1 5.2 0l17 8.1a2.6 2.6 0 0 1 0 4.7l-17 8.1a6 6 0 0 1-5.2 0l-17-8.1a2.6 2.6 0 0 1 0-4.7l17-8.1Z"
        fill={`url(#${gradTop})`}
      />
      <g className={animated ? 'pixie-spark-float' : undefined}>
        <path
          d="M32 4.5l3.05 7.45L42.5 15l-7.45 3.05L32 25.5l-3.05-7.45L21.5 15l7.45-3.05L32 4.5Z"
          fill={`url(#${gradStar})`}
        />
      </g>
    </svg>
  );
}
