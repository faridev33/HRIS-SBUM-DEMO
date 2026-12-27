'use client';

import React, { useId } from 'react';

interface ChristmasTreeProps {
  /**
   * - `corner`: dekorasi sudut layar global di belakang konten utama.
   * - `hero`: pohon lebih detail di dalam kartu hero halaman login.
   */
  variant?: 'corner' | 'hero';
  className?: string;
}

const ORNAMENTS = [
  { cx: 110, cy: 78, r: 4.5, fill: '#EF4444', shine: '#FCA5A5', delay: 'a' },
  { cx: 94, cy: 108, r: 5, fill: '#FACC15', shine: '#FEF08A', delay: 'b' },
  { cx: 128, cy: 114, r: 4.5, fill: '#38BDF8', shine: '#BAE6FD', delay: 'c' },
  { cx: 82, cy: 148, r: 5.5, fill: '#EF4444', shine: '#FCA5A5', delay: 'b' },
  { cx: 116, cy: 145, r: 5, fill: '#FACC15', shine: '#FEF08A', delay: 'a' },
  { cx: 142, cy: 152, r: 5, fill: '#EC4899', shine: '#FBCFE8', delay: 'c' },
  { cx: 68, cy: 188, r: 5.5, fill: '#38BDF8', shine: '#BAE6FD', delay: 'a' },
  { cx: 104, cy: 192, r: 6, fill: '#EF4444', shine: '#FCA5A5', delay: 'c' },
  { cx: 136, cy: 186, r: 5.5, fill: '#FACC15', shine: '#FEF08A', delay: 'b' },
  { cx: 158, cy: 196, r: 5, fill: '#EF4444', shine: '#FCA5A5', delay: 'a' },
] as const;

const FAIRY_LIGHTS = [
  { cx: 102, cy: 64, color: '#FDE047', cls: 'sbm-xmas-light-a' },
  { cx: 120, cy: 68, color: '#F87171', cls: 'sbm-xmas-light-b' },
  { cx: 88, cy: 96, color: '#7DD3FC', cls: 'sbm-xmas-light-c' },
  { cx: 112, cy: 99, color: '#FDE047', cls: 'sbm-xmas-light-b' },
  { cx: 135, cy: 102, color: '#F87171', cls: 'sbm-xmas-light-a' },
  { cx: 74, cy: 134, color: '#FDE047', cls: 'sbm-xmas-light-c' },
  { cx: 99, cy: 137, color: '#F87171', cls: 'sbm-xmas-light-a' },
  { cx: 126, cy: 138, color: '#7DD3FC', cls: 'sbm-xmas-light-b' },
  { cx: 149, cy: 141, color: '#FDE047', cls: 'sbm-xmas-light-c' },
  { cx: 58, cy: 175, color: '#F87171', cls: 'sbm-xmas-light-b' },
  { cx: 86, cy: 178, color: '#7DD3FC', cls: 'sbm-xmas-light-a' },
  { cx: 118, cy: 179, color: '#FDE047', cls: 'sbm-xmas-light-c' },
  { cx: 147, cy: 176, color: '#F87171', cls: 'sbm-xmas-light-b' },
  { cx: 168, cy: 180, color: '#7DD3FC', cls: 'sbm-xmas-light-a' },
] as const;

/**
 * Ilustrasi SVG Pohon Natal ringan dengan hiasan lampu kelap-kelip, salju di
 * ujung daun, bintang emas, dan kado di bagian bawah. Selalu `pointer-events-none`
 * & `no-print` agar tidak mengganggu interaksi pengguna atau hasil cetak PDF.
 */
export function ChristmasTree({ variant = 'corner', className = '' }: ChristmasTreeProps) {
  const uid = useId().replace(/:/g, '');
  const gradTopId = `${uid}-pine-top`;
  const gradMidId = `${uid}-pine-mid`;
  const gradLowId = `${uid}-pine-low`;
  const gradBaseId = `${uid}-pine-base`;
  const starGlowId = `${uid}-star-glow`;
  const trunkId = `${uid}-trunk`;
  const snowId = `${uid}-snow`;

  const svg = (
    <svg
      viewBox="0 0 220 260"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={
        variant === 'hero'
          ? 'w-full h-auto drop-shadow-[0_10px_22px_rgba(2,6,23,0.48)]'
          : 'w-full h-auto drop-shadow-[0_8px_18px_rgba(9,24,56,0.28)] dark:drop-shadow-[0_8px_22px_rgba(2,6,23,0.58)]'
      }
    >
      <defs>
        <linearGradient id={gradTopId} x1="110" y1="36" x2="110" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22C55E" />
          <stop offset="100%" stopColor="#15803D" />
        </linearGradient>
        <linearGradient id={gradMidId} x1="110" y1="74" x2="110" y2="138" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#16A34A" />
          <stop offset="100%" stopColor="#166534" />
        </linearGradient>
        <linearGradient id={gradLowId} x1="110" y1="112" x2="110" y2="180" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#15803D" />
          <stop offset="100%" stopColor="#14532D" />
        </linearGradient>
        <linearGradient id={gradBaseId} x1="110" y1="150" x2="110" y2="218" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#166534" />
          <stop offset="100%" stopColor="#0D3B22" />
        </linearGradient>
        <linearGradient id={trunkId} x1="110" y1="205" x2="110" y2="238" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7C4A27" />
          <stop offset="100%" stopColor="#4B2B15" />
        </linearGradient>
        <radialGradient id={starGlowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.85" />
          <stop offset="55%" stopColor="#FACC15" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#FACC15" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={snowId} x1="110" y1="226" x2="110" y2="256" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F8FAFC" stopOpacity="0.96" />
          <stop offset="100%" stopColor="#DBEAFE" stopOpacity="0.85" />
        </linearGradient>
      </defs>

      {/* Gundukan salju dasar */}
      <ellipse cx="110" cy="242" rx="94" ry="14" fill={`url(#${snowId})`} />

      {/* Batang pohon */}
      <rect x="97" y="206" width="26" height="34" rx="4" fill={`url(#${trunkId})`} />

      {/* Tingkat 4 (bawah) */}
      <path
        d="M110 144 L188 210 Q150 220 110 218 Q70 220 32 210 Z"
        fill={`url(#${gradBaseId})`}
      />
      <path
        d="M44 205 Q55 212 68 207 Q84 214 98 208 Q112 214 128 208 Q144 214 160 207 Q172 212 182 205"
        stroke="#EFF6FF"
        strokeWidth="4"
        strokeLinecap="round"
        opacity="0.72"
      />

      {/* Tingkat 3 */}
      <path
        d="M110 106 L172 168 Q141 178 110 176 Q79 178 48 168 Z"
        fill={`url(#${gradLowId})`}
      />
      <path
        d="M56 164 Q72 172 88 166 Q104 172 120 166 Q136 172 152 166 Q162 170 168 164"
        stroke="#EFF6FF"
        strokeWidth="3.5"
        strokeLinecap="round"
        opacity="0.72"
      />

      {/* Tingkat 2 */}
      <path
        d="M110 70 L156 126 Q132 134 110 133 Q88 134 64 126 Z"
        fill={`url(#${gradMidId})`}
      />
      <path
        d="M71 122 Q86 129 100 124 Q115 129 130 124 Q142 128 151 122"
        stroke="#EFF6FF"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.72"
      />

      {/* Tingkat 1 (puncak) */}
      <path
        d="M110 35 L142 86 Q126 93 110 92 Q94 93 78 86 Z"
        fill={`url(#${gradTopId})`}
      />
      <path
        d="M84 83 Q97 89 110 85 Q123 89 136 83"
        stroke="#F8FAFC"
        strokeWidth="2.8"
        strokeLinecap="round"
        opacity="0.76"
      />

      {/* Pita emas melingkar */}
      <path
        d="M91 74 Q112 84 131 72"
        stroke="#FACC15"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.88"
      />
      <path
        d="M75 112 Q112 128 147 111"
        stroke="#FACC15"
        strokeWidth="2.6"
        strokeLinecap="round"
        opacity="0.88"
      />
      <path
        d="M60 152 Q112 172 162 150"
        stroke="#FACC15"
        strokeWidth="2.8"
        strokeLinecap="round"
        opacity="0.88"
      />
      <path
        d="M44 194 Q112 216 178 192"
        stroke="#FACC15"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.88"
      />

      {/* Lampu kelap-kelip */}
      {FAIRY_LIGHTS.map((light, idx) => (
        <g key={idx} className={light.cls}>
          <circle cx={light.cx} cy={light.cy} r="5.5" fill={light.color} opacity="0.28" />
          <circle cx={light.cx} cy={light.cy} r="2.3" fill={light.color} />
        </g>
      ))}

      {/* Ornamen bola Natal */}
      {ORNAMENTS.map((orn, idx) => (
        <g key={idx}>
          <circle cx={orn.cx} cy={orn.cy} r={orn.r} fill={orn.fill} />
          <circle cx={orn.cx - orn.r * 0.3} cy={orn.cy - orn.r * 0.3} r={orn.r * 0.32} fill={orn.shine} />
        </g>
      ))}

      {/* Kado di bawah pohon */}
      <g>
        <rect x="50" y="218" width="26" height="22" rx="3" fill="#DC2626" />
        <rect x="61" y="218" width="4" height="22" fill="#FACC15" />
        <rect x="50" y="227" width="26" height="4" fill="#FACC15" />
        <path d="M63 218 C58 212, 54 217, 62 218 C70 217, 68 212, 63 218 Z" fill="#FACC15" />
      </g>
      <g>
        <rect x="142" y="221" width="24" height="20" rx="3" fill="#1D4ED8" />
        <rect x="152" y="221" width="4" height="20" fill="#FDE047" />
        <rect x="142" y="229" width="24" height="4" fill="#FDE047" />
        <path d="M154 221 C149 215, 146 220, 154 221 C161 220, 159 215, 154 221 Z" fill="#FDE047" />
      </g>
      <g>
        <rect x="122" y="226" width="18" height="16" rx="2.5" fill="#F59E0B" />
        <rect x="129.5" y="226" width="3" height="16" fill="#DC2626" />
        <rect x="122" y="232.5" width="18" height="3" fill="#DC2626" />
      </g>

      {/* Bintang puncak pohon */}
      <circle cx="110" cy="24" r="21" fill={`url(#${starGlowId})`} className="sbm-xmas-star-glow" />
      <path
        d="M110 8 L114.6 18.2 L125.8 19.5 L117.4 27.1 L119.7 38.1 L110 32.6 L100.3 38.1 L102.6 27.1 L94.2 19.5 L105.4 18.2 Z"
        fill="#FACC15"
        stroke="#FEF08A"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );

  if (variant === 'hero') {
    return (
      <div
        aria-hidden="true"
        className={`no-print pointer-events-none select-none ${className}`}
      >
        {svg}
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`no-print pointer-events-none fixed bottom-16 right-1.5 sm:bottom-20 sm:right-4 lg:bottom-3 lg:right-5 z-0 select-none w-28 sm:w-36 lg:w-44 xl:w-52 opacity-90 dark:opacity-85 ${className}`}
    >
      {svg}
    </div>
  );
}
