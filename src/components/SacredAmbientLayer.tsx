interface SacredAmbientLayerProps {
  enabled: boolean;
}

interface SparkleStar {
  left: string;
  top: string;
  size: number;
  duration: string;
  driftDuration: string;
  delay: string;
  color: 'gold' | 'accent' | 'pearl';
}

interface LightMote {
  left: string;
  size: number;
  duration: string;
  delay: string;
  driftX: string;
}

interface ButterflyConfig {
  bottom: string;
  left: string;
  size: number;
  duration: string;
  delay: string;
  color: string;
  flip?: boolean;
}

const SPARKLE_STARS: SparkleStar[] = [
  { left: '6%', top: '12%', size: 12, duration: '3.2s', driftDuration: '18s', delay: '-0.4s', color: 'gold' },
  { left: '16%', top: '28%', size: 9, duration: '2.7s', driftDuration: '22s', delay: '-2.1s', color: 'pearl' },
  { left: '26%', top: '9%', size: 14, duration: '3.8s', driftDuration: '25s', delay: '-1.3s', color: 'gold' },
  { left: '38%', top: '20%', size: 10, duration: '3.1s', driftDuration: '20s', delay: '-3.5s', color: 'accent' },
  { left: '49%', top: '14%', size: 8, duration: '2.5s', driftDuration: '24s', delay: '-0.9s', color: 'pearl' },
  { left: '61%', top: '24%', size: 13, duration: '3.5s', driftDuration: '19s', delay: '-2.8s', color: 'gold' },
  { left: '72%', top: '11%', size: 10, duration: '2.9s', driftDuration: '23s', delay: '-1.7s', color: 'accent' },
  { left: '84%', top: '18%', size: 15, duration: '3.6s', driftDuration: '26s', delay: '-4.2s', color: 'gold' },
  { left: '93%', top: '31%', size: 9, duration: '2.8s', driftDuration: '21s', delay: '-0.6s', color: 'pearl' },
  { left: '11%', top: '48%', size: 11, duration: '3.3s', driftDuration: '23s', delay: '-3.1s', color: 'gold' },
  { left: '88%', top: '46%', size: 11, duration: '3.0s', driftDuration: '20s', delay: '-1.9s', color: 'accent' },
  { left: '5%', top: '66%', size: 13, duration: '3.7s', driftDuration: '24s', delay: '-2.4s', color: 'gold' },
  { left: '22%', top: '74%', size: 9, duration: '2.6s', driftDuration: '19s', delay: '-4.0s', color: 'pearl' },
  { left: '41%', top: '82%', size: 12, duration: '3.4s', driftDuration: '22s', delay: '-1.2s', color: 'gold' },
  { left: '64%', top: '76%', size: 10, duration: '2.9s', driftDuration: '25s', delay: '-3.8s', color: 'accent' },
  { left: '78%', top: '63%', size: 13, duration: '3.5s', driftDuration: '21s', delay: '-0.7s', color: 'gold' },
  { left: '91%', top: '72%', size: 10, duration: '3.1s', driftDuration: '23s', delay: '-2.6s', color: 'pearl' },
  { left: '54%', top: '52%', size: 9, duration: '2.8s', driftDuration: '27s', delay: '-3.3s', color: 'gold' },
];

const LIGHT_MOTES: LightMote[] = [
  { left: '4%', size: 6, duration: '18s', delay: '-2s', driftX: '20px' },
  { left: '12%', size: 4, duration: '22s', delay: '-10s', driftX: '-16px' },
  { left: '21%', size: 7, duration: '20s', delay: '-6s', driftX: '24px' },
  { left: '31%', size: 5, duration: '25s', delay: '-15s', driftX: '-18px' },
  { left: '40%', size: 4, duration: '19s', delay: '-4s', driftX: '14px' },
  { left: '49%', size: 6, duration: '24s', delay: '-12s', driftX: '-22px' },
  { left: '58%', size: 5, duration: '21s', delay: '-8s', driftX: '18px' },
  { left: '67%', size: 7, duration: '26s', delay: '-18s', driftX: '-20px' },
  { left: '76%', size: 4, duration: '20s', delay: '-5s', driftX: '16px' },
  { left: '84%', size: 6, duration: '23s', delay: '-13s', driftX: '-14px' },
  { left: '92%', size: 5, duration: '19s', delay: '-9s', driftX: '14px' },
  { left: '26%', size: 4, duration: '27s', delay: '-21s', driftX: '12px' },
  { left: '71%', size: 5, duration: '24s', delay: '-16s', driftX: '-12px' },
  { left: '15%', size: 5, duration: '22s', delay: '-19s', driftX: '18px' },
];

const BUTTERFLIES: ButterflyConfig[] = [
  { bottom: '18%', left: '8%', size: 28, duration: '22s', delay: '-2s', color: '#f59e0b' },
  { bottom: '36%', left: '82%', size: 24, duration: '26s', delay: '-11s', color: '#38bdf8', flip: true },
  { bottom: '58%', left: '6%', size: 22, duration: '24s', delay: '-7s', color: '#f472b6' },
  { bottom: '24%', left: '66%', size: 26, duration: '28s', delay: '-16s', color: '#a78bfa', flip: true },
];

function FourPointStar({ size, color }: { size: number; color: 'gold' | 'accent' | 'pearl' }) {
  const fill =
    color === 'gold'
      ? '#f5b942'
      : color === 'accent'
        ? 'var(--accent)'
        : '#fef08a';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path
        d="M12 1.5C12.7 7.6 16.4 11.3 22.5 12C16.4 12.7 12.7 16.4 12 22.5C11.3 16.4 7.6 12.7 1.5 12C7.6 11.3 11.3 7.6 12 1.5Z"
        fill={fill}
      />
    </svg>
  );
}

/**
 * Prominent, joyful, peaceful Christian & Creation animation layer:
 * - Radiant morning sanctuary light beams & glowing golden horizon
 * - Shining Star of Bethlehem & prominent glowing Cross with breathing halo
 * - Sparkling moving small stars twinkling across the sky
 * - Beautiful Christian & Creation creatures: flock of white doves (with olive leaf),
 *   fluttering butterflies (new creation), gentle soaring songbirds, swimming Ichthys fish,
 *   and a peaceful little lamb silhouette
 * - Floating Bible & Christian life motifs: Open Bible with light rays, glowing mini crosses,
 *   Crown of Glory, Heart of Love, drifting olive branches/leaves, and golden light motes
 *
 * Pure GPU-accelerated CSS + lightweight inline SVG (zero extra downloads, $0 forever).
 * Strictly pointer-events-none so taps, scrolls, buttons, and Bible reading work smoothly.
 * Respects Settings → Animations toggle and OS reduced-motion preferences.
 */
export function SacredAmbientLayer({ enabled }: SacredAmbientLayerProps) {
  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="sacred-ambient pointer-events-none select-none"
    >
      {/* BACKDROP LAYER (-z-10): Sanctuary light rays, glowing horizon, radiant cross & Bethlehem star */}
      <div className="fixed inset-0 -z-10 overflow-hidden">
        <div className="sacred-ray sacred-ray-a" />
        <div className="sacred-ray sacred-ray-b" />
        <div className="sacred-ray sacred-ray-c" />

        {/* Radiant Cross with Golden Breathing Halo (Upper Right) */}
        <div className="fixed top-16 right-[3%] sm:right-[6%] w-48 h-48 sm:w-64 sm:h-64 flex items-center justify-center">
          <div className="sacred-halo absolute inset-0 rounded-full" />
          <svg
            viewBox="0 0 120 120"
            className="sacred-cross relative w-28 h-28 sm:w-36 sm:h-36"
            fill="none"
          >
            <path
              d="M60 12V108M28 42H92"
              stroke="url(#sacredCrossGrad)"
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            <circle
              cx="60"
              cy="42"
              r="24"
              stroke="url(#sacredCrossGrad)"
              strokeWidth="1.4"
              strokeOpacity="0.65"
            />
            <circle
              cx="60"
              cy="42"
              r="34"
              stroke="url(#sacredCrossGrad)"
              strokeWidth="0.9"
              strokeDasharray="4 6"
              strokeOpacity="0.45"
            />
            <defs>
              <linearGradient id="sacredCrossGrad" x1="28" y1="12" x2="92" y2="108" gradientUnits="userSpaceOnUse">
                <stop stopColor="#f5b942" />
                <stop offset="0.55" stopColor="var(--accent)" />
                <stop offset="1" stopColor="#f59e0b" />
              </linearGradient>
            </defs>
          </svg>
        </div>

        {/* Shining Star of Bethlehem (Upper Left) */}
        <div className="fixed top-20 left-[4%] sm:left-[7%] w-24 h-24 sm:w-32 sm:h-32 flex items-center justify-center">
          <div className="sacred-halo absolute inset-2 rounded-full" />
          <svg
            viewBox="0 0 100 100"
            className="sacred-bethlehem relative w-16 h-16 sm:w-22 sm:h-22"
            fill="none"
          >
            <path
              d="M50 4C52.5 34 62 43.5 92 48C62 52.5 52.5 62 50 96C47.5 62 38 52.5 8 48C38 43.5 47.5 34 50 4Z"
              fill="url(#starBethGrad)"
            />
            <path
              d="M50 20C51.5 38 58 44.5 76 48C58 51.5 51.5 58 50 76C48.5 58 42 51.5 24 48C42 44.5 48.5 38 50 20Z"
              fill="#fffbeb"
              fillOpacity="0.85"
            />
            <defs>
              <radialGradient id="starBethGrad" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fffbeb" />
                <stop offset="45%" stopColor="#fbbf24" />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.45" />
              </radialGradient>
            </defs>
          </svg>
        </div>

        {/* Quiet golden horizon glow at bottom */}
        <div className="sacred-bottom-glow fixed inset-x-0 bottom-0 h-52" />
      </div>

      {/* FLOATING FOREGROUND ATMOSPHERE (z-20, strictly pointer-events-none, above card edges & below headers/nav z-30) */}
      <div className="fixed inset-0 z-20 overflow-hidden">
        {/* 1. Sparkling Moving Small Stars */}
        {SPARKLE_STARS.map((star, idx) => (
          <div
            key={`star-${idx}`}
            className="sacred-star-drift absolute"
            style={{
              left: star.left,
              top: star.top,
              animationDuration: star.driftDuration,
              animationDelay: star.delay,
            }}
          >
            <div
              className="sacred-star-twinkle"
              style={{
                animationDuration: star.duration,
                animationDelay: star.delay,
              }}
            >
              <FourPointStar size={star.size} color={star.color} />
            </div>
          </div>
        ))}

        {/* 2. Warm Rising Golden Light Motes / Fireflies */}
        {LIGHT_MOTES.map((mote, i) => (
          <span
            key={`mote-${i}`}
            className="sacred-mote absolute rounded-full"
            style={{
              left: mote.left,
              bottom: '-24px',
              width: `${mote.size}px`,
              height: `${mote.size}px`,
              animationDuration: mote.duration,
              animationDelay: mote.delay,
              ['--mote-drift' as string]: mote.driftX,
            }}
          />
        ))}

        {/* 3. Peaceful Flock of Doves (with one carrying a green olive leaf) */}
        <div className="sacred-dove sacred-dove-1 absolute top-[11vh] left-0">
          <svg viewBox="0 0 96 56" className="w-16 sm:w-22 h-auto sacred-bird-flap" fill="none">
            <path
              d="M84 24c-6-1-12 0-17 3-2-9-9-17-19-22 2 9 0 17-5 22-8-3-18-3-29 2 8 3 15 4 21 3-3 5-9 10-18 14 11 0 21-3 28-9 5 4 12 6 20 5-5-3-9-7-10-12 5 0 10-1 15-4l4-2z"
              fill="#f8fafc"
              stroke="var(--accent)"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            {/* Tiny olive twig & leaf */}
            <path d="M84 25c4 2 7 4 10 8" stroke="#16a34a" strokeWidth="1.5" strokeLinecap="round" />
            <ellipse cx="90" cy="29" rx="3.4" ry="1.8" transform="rotate(-25 90 29)" fill="#22c55e" />
          </svg>
        </div>

        <div className="sacred-dove sacred-dove-2 absolute top-[26vh] left-0">
          <svg viewBox="0 0 96 52" className="w-12 sm:w-16 h-auto sacred-bird-flap-slow" fill="none">
            <path
              d="M84 22c-6-1-12 0-17 3-2-9-9-17-19-22 2 9 0 17-5 22-8-3-18-3-29 2 8 3 15 4 21 3-3 5-9 10-18 14 11 0 21-3 28-9 5 4 12 6 20 5-5-3-9-7-10-12 5 0 10-1 15-4l4-2z"
              fill="#fffbeb"
              stroke="#d97706"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <div className="sacred-dove sacred-dove-3 absolute top-[54vh] left-0">
          <svg viewBox="0 0 96 52" className="w-11 sm:w-14 h-auto sacred-bird-flap" fill="none">
            <path
              d="M84 22c-6-1-12 0-17 3-2-9-9-17-19-22 2 9 0 17-5 22-8-3-18-3-29 2 8 3 15 4 21 3-3 5-9 10-18 14 11 0 21-3 28-9 5 4 12 6 20 5-5-3-9-7-10-12 5 0 10-1 15-4l4-2z"
              fill="var(--accent)"
              fillOpacity="0.82"
            />
          </svg>
        </div>

        {/* 4. Soaring Songbirds (minimalist graceful silhouettes gliding high) */}
        <div className="sacred-songbird sacred-songbird-1 absolute top-[18vh] left-0">
          <svg viewBox="0 0 60 26" className="w-10 sm:w-12 h-auto" fill="none">
            <path
              d="M4 18C14 6 24 6 30 15C36 6 46 6 56 18"
              stroke="var(--accent)"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <div className="sacred-songbird sacred-songbird-2 absolute top-[38vh] left-0">
          <svg viewBox="0 0 60 26" className="w-8 sm:w-10 h-auto" fill="none">
            <path
              d="M4 18C14 6 24 6 30 15C36 6 46 6 56 18"
              stroke="#d97706"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
        </div>

        {/* 5. Fluttering Butterflies (New Creation & Resurrection) */}
        {BUTTERFLIES.map((bf, i) => (
          <div
            key={`bf-${i}`}
            className="sacred-butterfly-path absolute"
            style={{
              bottom: bf.bottom,
              left: bf.left,
              animationDuration: bf.duration,
              animationDelay: bf.delay,
            }}
          >
            <svg
              width={bf.size}
              height={bf.size}
              viewBox="0 0 40 40"
              className="sacred-butterfly-flap"
              style={{ transform: bf.flip ? 'scaleX(-1)' : undefined }}
              fill="none"
            >
              <path
                d="M20 20C14 6 2 8 4 19C6 26 14 27 20 21Z"
                fill={bf.color}
                fillOpacity="0.65"
                stroke="#ffffff"
                strokeWidth="0.9"
              />
              <path
                d="M20 20C26 6 38 8 36 19C34 26 26 27 20 21Z"
                fill={bf.color}
                fillOpacity="0.65"
                stroke="#ffffff"
                strokeWidth="0.9"
              />
              <path
                d="M20 21C14 26 8 33 13 35C17 36 20 29 20 22Z"
                fill={bf.color}
                fillOpacity="0.48"
              />
              <path
                d="M20 21C26 26 32 33 27 35C23 36 20 29 20 22Z"
                fill={bf.color}
                fillOpacity="0.48"
              />
              <path d="M20 13V28" stroke="#1e293b" strokeOpacity="0.5" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </div>
        ))}

        {/* 6. Swimming Ichthys Christian Fish (Peaceful faith symbol gliding across lower band) */}
        <div className="sacred-fish sacred-fish-1 absolute bottom-[16vh] left-0">
          <svg viewBox="0 0 68 32" className="w-14 sm:w-16 h-auto" fill="none">
            <path
              d="M6 16C18 4 38 4 50 16C38 28 18 28 6 16ZM50 16L62 6M50 16L62 26"
              stroke="var(--accent)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="17" cy="14" r="2" fill="var(--accent)" />
          </svg>
        </div>

        <div className="sacred-fish sacred-fish-2 absolute bottom-[30vh] left-0">
          <svg viewBox="0 0 68 32" className="w-11 sm:w-13 h-auto" fill="none">
            <path
              d="M6 16C18 4 38 4 50 16C38 28 18 28 6 16ZM50 16L62 6M50 16L62 26"
              stroke="#d97706"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="17" cy="14" r="1.8" fill="#d97706" />
          </svg>
        </div>

        {/* 7. Peaceful Little Lamb Silhouette strolling gently along the bottom horizon */}
        <div className="sacred-lamb absolute bottom-[72px] md:bottom-[14px] left-0">
          <svg viewBox="0 0 72 50" className="w-12 sm:w-14 h-auto" fill="none">
            <path
              d="M22 31C16 31 13 26 15 21C14 16 19 12 25 14C29 9 37 10 40 15C46 13 52 17 51 23C55 26 53 32 47 32L22 31Z"
              fill="#fefce8"
              stroke="#a16207"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <circle cx="53" cy="21" r="6" fill="#fef3c7" stroke="#a16207" strokeWidth="1.4" />
            <ellipse cx="59" cy="19" rx="3.4" ry="1.8" transform="rotate(-18 59 19)" fill="#fde68a" stroke="#a16207" strokeWidth="1.2" />
            <circle cx="54.5" cy="20" r="0.9" fill="#78350f" />
            <path d="M23 32V42M30 32V42M41 32V42M46 32V42" stroke="#a16207" strokeWidth="2.1" strokeLinecap="round" />
          </svg>
        </div>

        {/* 8. Floating Open Holy Bible with Golden Rays (Left Side) */}
        <div className="sacred-symbol sacred-float-a fixed top-[42vh] left-[2.5%] sm:left-[4%]">
          <svg viewBox="0 0 64 56" className="w-11 sm:w-14 h-auto" fill="none">
            {/* Soft rays rising from the Word */}
            <path d="M32 6V14M20 10L24 16M44 10L40 16" stroke="#f5b942" strokeWidth="2" strokeLinecap="round" />
            <path
              d="M32 24C26 20 17 19 9 21V45C17 43 26 44 32 48C38 44 47 43 55 45V21C47 19 38 20 32 24Z"
              fill="#fffbeb"
              fillOpacity="0.88"
              stroke="var(--accent)"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
            <path d="M32 24V48" stroke="var(--accent)" strokeWidth="1.8" />
            <path d="M15 28H26M15 34H25M38 28H49M39 34H49" stroke="#d97706" strokeWidth="1.3" strokeLinecap="round" strokeOpacity="0.7" />
          </svg>
        </div>

        {/* 9. Floating Crown of Glory (Upper Mid-Right) */}
        <div className="sacred-symbol sacred-float-b fixed top-[34vh] right-[3%] sm:right-[5%]">
          <svg viewBox="0 0 60 44" className="w-10 sm:w-12 h-auto" fill="none">
            <path
              d="M8 34L12 14L22 24L30 9L38 24L48 14L52 34H8Z"
              fill="#fef08a"
              fillOpacity="0.72"
              stroke="#d97706"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <circle cx="30" cy="8" r="2.2" fill="#f59e0b" />
            <circle cx="12" cy="13" r="1.8" fill="#f59e0b" />
            <circle cx="48" cy="13" r="1.8" fill="#f59e0b" />
          </svg>
        </div>

        {/* 10. Floating Heart of Love & Grace (Right Side) */}
        <div className="sacred-symbol sacred-float-c fixed top-[62vh] right-[3.5%] sm:right-[6%]">
          <svg viewBox="0 0 48 44" className="w-9 sm:w-11 h-auto" fill="none">
            <path
              d="M24 38C24 38 6 26.5 6 15.5C6 9.8 10.4 6 15.4 6C19 6 22.1 7.9 24 11C25.9 7.9 29 6 32.6 6C37.6 6 42 9.8 42 15.5C42 26.5 24 38 24 38Z"
              fill="#fda4af"
              fillOpacity="0.65"
              stroke="#e11d48"
              strokeWidth="1.9"
              strokeLinejoin="round"
            />
            <path d="M24 17V27M20 21H28" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>

        {/* 11. Drifting Olive Branches / Leaves (Symbols of Peace) */}
        <div className="sacred-leaf sacred-leaf-1 absolute top-[-20px] left-[24%]">
          <svg viewBox="0 0 32 32" className="w-6 h-6" fill="none">
            <path d="M6 26C10 14 18 8 27 6C25 16 18 23 6 26Z" fill="#22c55e" fillOpacity="0.6" stroke="#15803d" strokeWidth="1.2" />
            <path d="M7 25L24 9" stroke="#15803d" strokeWidth="1" strokeOpacity="0.65" />
          </svg>
        </div>
        <div className="sacred-leaf sacred-leaf-2 absolute top-[-20px] left-[58%]">
          <svg viewBox="0 0 32 32" className="w-5 h-5" fill="none">
            <path d="M6 26C10 14 18 8 27 6C25 16 18 23 6 26Z" fill="#4ade80" fillOpacity="0.58" stroke="#15803d" strokeWidth="1.2" />
            <path d="M7 25L24 9" stroke="#15803d" strokeWidth="1" strokeOpacity="0.6" />
          </svg>
        </div>
        <div className="sacred-leaf sacred-leaf-3 absolute top-[-20px] left-[82%]">
          <svg viewBox="0 0 32 32" className="w-6 h-6" fill="none">
            <path d="M6 26C10 14 18 8 27 6C25 16 18 23 6 26Z" fill="#16a34a" fillOpacity="0.52" stroke="#14532d" strokeWidth="1.1" />
          </svg>
        </div>

        {/* 12. Rising Radiant Mini Crosses */}
        <div className="sacred-mini-cross sacred-mini-cross-1 absolute bottom-[-24px] left-[16%]">
          <svg viewBox="0 0 28 34" className="w-6 h-7" fill="none">
            <path d="M14 3V31M5 12H23" stroke="#f5b942" strokeWidth="3.2" strokeLinecap="round" />
          </svg>
        </div>
        <div className="sacred-mini-cross sacred-mini-cross-2 absolute bottom-[-24px] left-[52%]">
          <svg viewBox="0 0 28 34" className="w-5 h-6" fill="none">
            <path d="M14 3V31M5 12H23" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
          </svg>
        </div>
        <div className="sacred-mini-cross sacred-mini-cross-3 absolute bottom-[-24px] left-[84%]">
          <svg viewBox="0 0 28 34" className="w-6 h-7" fill="none">
            <path d="M14 3V31M5 12H23" stroke="#fbbf24" strokeWidth="3" strokeLinecap="round" />
          </svg>
        </div>
      </div>
    </div>
  );
}
