interface SacredAmbientLayerProps {
  enabled: boolean;
}

interface LightMote {
  left: string;
  size: number;
  duration: string;
  delay: string;
  driftX: string;
  opacity: number;
}

const LIGHT_MOTES: LightMote[] = [
  { left: '8%', size: 4, duration: '24s', delay: '-3s', driftX: '18px', opacity: 0.34 },
  { left: '19%', size: 3, duration: '29s', delay: '-14s', driftX: '-14px', opacity: 0.24 },
  { left: '31%', size: 5, duration: '26s', delay: '-8s', driftX: '22px', opacity: 0.28 },
  { left: '44%', size: 3, duration: '32s', delay: '-19s', driftX: '-16px', opacity: 0.22 },
  { left: '56%', size: 4, duration: '23s', delay: '-5s', driftX: '14px', opacity: 0.3 },
  { left: '68%', size: 6, duration: '34s', delay: '-22s', driftX: '-20px', opacity: 0.2 },
  { left: '79%', size: 3, duration: '27s', delay: '-11s', driftX: '16px', opacity: 0.28 },
  { left: '89%', size: 4, duration: '25s', delay: '-16s', driftX: '-12px', opacity: 0.26 },
  { left: '14%', size: 5, duration: '31s', delay: '-27s', driftX: '12px', opacity: 0.18 },
  { left: '73%', size: 3, duration: '28s', delay: '-2s', driftX: '10px', opacity: 0.24 },
];

/**
 * Ultra-subtle, calming, zero-layout-shift Christian sanctuary atmosphere:
 * - Soft breathing morning light beams (sanctuary rays)
 * - Whisper-quiet hairline cross watermark with a warm radiant halo
 * - Gentle drifting golden light motes
 * - A serene minimalist dove gliding slowly across the distant upper sky
 *
 * Strictly fixed, pointer-events-none, behind all content (-z-10),
 * and fully paused/hidden when animations are turned off.
 */
export function SacredAmbientLayer({ enabled }: SacredAmbientLayerProps) {
  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="sacred-ambient pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none"
    >
      {/* 1. Soft heavenly morning light beams drifting gently from above */}
      <div className="sacred-ray sacred-ray-a" />
      <div className="sacred-ray sacred-ray-b" />

      {/* 2. Reverent hairline cross watermark with a calm breathing halo */}
      <div className="fixed top-20 right-[4%] sm:right-[7%] w-40 h-40 sm:w-56 sm:h-56 flex items-center justify-center">
        <div className="sacred-halo absolute inset-0 rounded-full" />
        <svg
          viewBox="0 0 120 120"
          className="sacred-cross relative w-24 h-24 sm:w-32 sm:h-32 text-[var(--accent)]"
          fill="none"
        >
          <path
            d="M60 14V106M32 42H88"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle
            cx="60"
            cy="42"
            r="22"
            stroke="currentColor"
            strokeWidth="0.9"
            strokeOpacity="0.45"
          />
        </svg>
      </div>

      {/* 3. One delicate minimalist dove silhouette gliding calmly across the distant sky */}
      <div className="sacred-dove absolute top-[14vh] left-0 text-[var(--accent)]">
        <svg
          viewBox="0 0 96 52"
          className="w-16 sm:w-20 h-auto"
          fill="currentColor"
        >
          <path d="M84 22c-6-1-12 0-17 3-2-9-9-17-19-22 2 9 0 17-5 22-8-3-18-3-29 2 8 3 15 4 21 3-3 5-9 10-18 14 11 0 21-3 28-9 5 4 12 6 20 5-5-3-9-7-10-12 5 0 10-1 15-4l4-2z" />
        </svg>
      </div>

      {/* 4. Soft warm floating light motes rising peacefully like sunlit dust */}
      {LIGHT_MOTES.map((mote, i) => (
        <span
          key={i}
          className="sacred-mote absolute rounded-full"
          style={{
            left: mote.left,
            bottom: '-24px',
            width: `${mote.size}px`,
            height: `${mote.size}px`,
            animationDuration: mote.duration,
            animationDelay: mote.delay,
            opacity: mote.opacity,
            ['--mote-drift' as string]: mote.driftX,
          }}
        />
      ))}

      {/* 5. Quiet golden horizon warmth at the very bottom */}
      <div className="sacred-bottom-glow fixed inset-x-0 bottom-0 h-44" />
    </div>
  );
}
