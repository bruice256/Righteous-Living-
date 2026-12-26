import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CREATOR_PROFILE } from '../types';

interface StartupSplashProps {
  appName: string;
  visible: boolean;
  onFinish: () => void;
}

const SPLASH_DURATION_MS = 3200;

/**
 * Custom crisp SVG emblem for Righteous Living: radiant cross rising above open scripture
 * painted in a luminous primary-to-secondary spectrum gradient. Loads instantaneously offline.
 */
export function RighteousLivingLogoMark({ className = 'h-16 w-16' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="rl-logo-spectrum" x1="8" y1="8" x2="88" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ef4444" />
          <stop offset="22%" stopColor="#f59e0b" />
          <stop offset="44%" stopColor="#10b981" />
          <stop offset="66%" stopColor="#0ea5e9" />
          <stop offset="84%" stopColor="#6366f1" />
          <stop offset="100%" stopColor="#ec4899" />
        </linearGradient>
        <linearGradient id="rl-logo-gold" x1="48" y1="10" x2="48" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="50%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#f97316" />
        </linearGradient>
      </defs>
      {/* Outer luminous ring */}
      <circle cx="48" cy="48" r="43" stroke="url(#rl-logo-spectrum)" strokeWidth="4" />
      <circle cx="48" cy="48" r="36" fill="url(#rl-logo-spectrum)" fillOpacity="0.16" />
      {/* Sunburst halo arc */}
      <path d="M24 54C24 40.745 34.745 30 48 30C61.255 30 72 40.745 72 54" stroke="url(#rl-logo-gold)" strokeWidth="3.5" strokeLinecap="round" strokeOpacity="0.9" />
      {/* Radiant Cross */}
      <path d="M48 16V56M35 30H61" stroke="url(#rl-logo-gold)" strokeWidth="6" strokeLinecap="round" />
      {/* Open Bible pages */}
      <path
        d="M22 60C30 57 39 58 48 64C57 58 66 57 74 60V71C66 68 57 69 48 75C39 69 30 68 22 71V60Z"
        fill="url(#rl-logo-spectrum)"
      />
      <path
        d="M22 60C30 57 39 58 48 64C57 58 66 57 74 60"
        stroke="#fef9c3"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path d="M48 64V75" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.85" />
    </svg>
  );
}

const SPARKLES = [
  { top: '9%', left: '12%', color: '#fde047', size: 14, delay: '0s' },
  { top: '14%', left: '84%', color: '#67e8f9', size: 16, delay: '0.4s' },
  { top: '28%', left: '8%', color: '#f9a8d4', size: 12, delay: '0.9s' },
  { top: '24%', left: '90%', color: '#86efac', size: 13, delay: '0.6s' },
  { top: '68%', left: '10%', color: '#c4b5fd', size: 15, delay: '1.1s' },
  { top: '72%', left: '87%', color: '#fdba74', size: 14, delay: '0.2s' },
  { top: '86%', left: '20%', color: '#f472b6', size: 12, delay: '0.7s' },
  { top: '84%', left: '78%', color: '#60a5fa', size: 14, delay: '1.3s' },
];

export function StartupSplash({ appName, visible, onFinish }: StartupSplashProps) {
  const [progress, setProgress] = useState(6);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const start = Date.now();
    const tick = setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.min(100, Math.round(6 + (elapsed / SPLASH_DURATION_MS) * 94));
      setProgress(pct);
    }, 60);
    const done = setTimeout(() => {
      onFinish();
    }, SPLASH_DURATION_MS + 120);
    return () => {
      clearInterval(tick);
      clearTimeout(done);
    };
  }, [visible, onFinish]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="startup-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.02 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          onClick={onFinish}
          role="dialog"
          aria-modal="true"
          aria-label={`Welcome to ${appName}`}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden px-5 py-8 text-white cursor-pointer select-none"
          style={{
            background:
              'radial-gradient(circle at 15% 18%, rgba(239, 68, 68, 0.55) 0%, transparent 45%),' +
              'radial-gradient(circle at 86% 16%, rgba(14, 165, 233, 0.6) 0%, transparent 46%),' +
              'radial-gradient(circle at 18% 84%, rgba(16, 185, 129, 0.52) 0%, transparent 45%),' +
              'radial-gradient(circle at 82% 82%, rgba(236, 72, 153, 0.52) 0%, transparent 46%),' +
              'radial-gradient(circle at 50% 50%, rgba(245, 158, 11, 0.25) 0%, transparent 55%),' +
              'linear-gradient(135deg, #1e1b4b 0%, #0f172a 48%, #3b0764 100%)',
          }}
        >
          {/* Twinkling colorful background stars */}
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            {SPARKLES.map((s, idx) => (
              <svg
                key={idx}
                viewBox="0 0 24 24"
                width={s.size}
                height={s.size}
                style={{
                  position: 'absolute',
                  top: s.top,
                  left: s.left,
                  animationDelay: s.delay,
                  animationDuration: '3.2s',
                }}
                className="sacred-star-twinkle"
              >
                <path
                  d="M12 1L14.5 9.5L23 12L14.5 14.5L12 23L9.5 14.5L1 12L9.5 9.5L12 1Z"
                  fill={s.color}
                />
              </svg>
            ))}
          </div>

          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 flex flex-col items-center text-center max-w-md w-full space-y-5"
          >
            {/* Glowing Righteous Living Logo Emblem */}
            <motion.div
              initial={{ scale: 0.8, rotate: -6 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
              className="relative flex items-center justify-center"
            >
              <div
                aria-hidden="true"
                className="absolute -inset-2 rounded-full blur-xl opacity-75"
                style={{
                  background:
                    'conic-gradient(from 0deg, #ef4444, #f59e0b, #eab308, #10b981, #06b6d4, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
                }}
              />
              <div className="relative rounded-full bg-slate-950/75 p-2 backdrop-blur-md shadow-2xl ring-2 ring-white/25">
                <RighteousLivingLogoMark className="h-16 w-16 sm:h-20 sm:w-20" />
              </div>
            </motion.div>

            {/* Brand Title */}
            <div className="space-y-1">
              <h1
                className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight bg-clip-text text-transparent drop-shadow-sm"
                style={{
                  backgroundImage:
                    'linear-gradient(90deg, #fde047 0%, #fb923c 22%, #f472b6 45%, #38bdf8 72%, #4ade80 100%)',
                }}
              >
                {appName}
              </h1>
              <p className="text-xs sm:text-sm font-medium text-sky-100/90 tracking-wide">
                Daily Guided Audio · Bible · Prayer · Fellowship
              </p>
            </div>

            {/* Developer Portrait with spinning rainbow halo ring */}
            <motion.div
              initial={{ opacity: 0, scale: 0.88 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.18, duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
              className="relative p-[4px] rounded-full shadow-2xl"
            >
              <div
                aria-hidden="true"
                className="rl-halo-spin absolute inset-0 rounded-full"
                style={{
                  background:
                    'conic-gradient(from 0deg, #ef4444, #f97316, #eab308, #22c55e, #06b6d4, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
                }}
              />
              <div className="relative h-36 w-36 sm:h-44 sm:w-44 rounded-full overflow-hidden border-[3px] border-slate-950/90 bg-slate-900">
                {!imgFailed ? (
                  <img
                    src={CREATOR_PROFILE.primaryPortrait}
                    alt="Talent Bruice, Mystery Nkore"
                    onError={() => setImgFailed(true)}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="h-full w-full flex items-center justify-center bg-gradient-to-br from-blue-600 via-purple-600 to-rose-500 text-3xl font-display font-bold text-white">
                    TB
                  </div>
                )}
              </div>
            </motion.div>

            {/* Exact Developer Credit */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-1.5 px-2"
            >
              <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.22em] text-amber-200/95">
                Developed by
              </p>
              <h2
                className="font-display text-xl sm:text-2xl font-extrabold tracking-tight bg-clip-text text-transparent leading-tight"
                style={{
                  backgroundImage:
                    'linear-gradient(90deg, #ffffff 0%, #fde047 28%, #67e8f9 62%, #f9a8d4 100%)',
                }}
              >
                TALENT BRUICE, MYSTERY NKORE
              </h2>
              <p className="font-reading-serif italic text-sm sm:text-base font-medium text-emerald-200">
                a.k.a the Extra Ordinary Untold
              </p>
              <p
                className="pt-0.5 text-xs font-bold tracking-[0.18em] uppercase bg-clip-text text-transparent"
                style={{
                  backgroundImage:
                    'linear-gradient(90deg, #fb923c, #f472b6, #a78bfa, #38bdf8)',
                }}
              >
                {CREATOR_PROFILE.motivation}
              </p>
            </motion.div>

            {/* Vibrant Rainbow Progress Timeline */}
            <div className="w-full max-w-[240px] space-y-2 pt-1">
              <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden backdrop-blur-sm">
                <div
                  className="h-full rounded-full transition-all duration-150"
                  style={{
                    width: `${progress}%`,
                    backgroundImage:
                      'linear-gradient(90deg, #ef4444, #f97316, #eab308, #22c55e, #06b6d4, #3b82f6, #8b5cf6, #ec4899)',
                  }}
                />
              </div>
              <p className="text-[11px] text-white/75 tracking-wide">
                Tap anywhere to enter
              </p>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
