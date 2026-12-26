import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CREATOR_PROFILE } from '../types';

interface StartupSplashProps {
  appName: string;
  visible: boolean;
  onFinish: () => void;
}

const SPLASH_DURATION_MS = 20000;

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
  { top: '8%', left: '10%', color: '#fde047', size: 15, delay: '0s' },
  { top: '12%', left: '84%', color: '#67e8f9', size: 17, delay: '0.4s' },
  { top: '26%', left: '7%', color: '#f9a8d4', size: 13, delay: '0.9s' },
  { top: '22%', left: '91%', color: '#86efac', size: 14, delay: '0.6s' },
  { top: '44%', left: '5%', color: '#fdba74', size: 12, delay: '1.4s' },
  { top: '48%', left: '93%', color: '#a78bfa', size: 13, delay: '1.0s' },
  { top: '68%', left: '9%', color: '#c4b5fd', size: 15, delay: '1.1s' },
  { top: '72%', left: '87%', color: '#fdba74', size: 14, delay: '0.2s' },
  { top: '86%', left: '18%', color: '#f472b6', size: 13, delay: '0.7s' },
  { top: '84%', left: '79%', color: '#60a5fa', size: 15, delay: '1.3s' },
  { top: '91%', left: '50%', color: '#fde047', size: 11, delay: '0.5s' },
];

const WELCOME_VERSES = [
  { line: 'Living rightly with God and fellow people.', sub: 'Daily Prayer · Bible · Fellowship' },
  { line: 'Walking closely with Jesus Christ in love and discipleship.', sub: 'Guided Audio Aligned With Text' },
  { line: '“Be still, and know that I am God.”', sub: 'Psalm 46:10' },
  { line: '“The light shines in the darkness, and the darkness has not overcome it.”', sub: 'John 1:5' },
];

export function StartupSplash({ appName, visible, onFinish }: StartupSplashProps) {
  const [progress, setProgress] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(Math.ceil(SPLASH_DURATION_MS / 1000));
  const [messageIdx, setMessageIdx] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const [logoImgFailed, setLogoImgFailed] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const start = Date.now();
    const tick = setInterval(() => {
      const elapsed = Date.now() - start;
      const clamped = Math.min(SPLASH_DURATION_MS, elapsed);
      const pct = Math.min(100, (clamped / SPLASH_DURATION_MS) * 100);
      const remaining = Math.max(0, Math.ceil((SPLASH_DURATION_MS - clamped) / 1000));
      setProgress(pct);
      setSecondsLeft(remaining);
      setMessageIdx(Math.min(WELCOME_VERSES.length - 1, Math.floor((clamped / SPLASH_DURATION_MS) * WELCOME_VERSES.length)));
    }, 100);

    const done = setTimeout(() => {
      setProgress(100);
      setSecondsLeft(0);
      onFinish();
    }, SPLASH_DURATION_MS);

    return () => {
      clearInterval(tick);
      clearTimeout(done);
    };
  }, [visible, onFinish]);

  const activeMessage = WELCOME_VERSES[messageIdx];

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="startup-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.02 }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          role="dialog"
          aria-modal="true"
          aria-label={`Welcome to ${appName}`}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden px-5 py-8 text-white select-none"
          style={{
            background:
              'radial-gradient(circle at 15% 18%, rgba(239, 68, 68, 0.55) 0%, transparent 45%),' +
              'radial-gradient(circle at 86% 16%, rgba(14, 165, 233, 0.6) 0%, transparent 46%),' +
              'radial-gradient(circle at 18% 84%, rgba(16, 185, 129, 0.52) 0%, transparent 45%),' +
              'radial-gradient(circle at 82% 82%, rgba(236, 72, 153, 0.52) 0%, transparent 46%),' +
              'radial-gradient(circle at 50% 50%, rgba(245, 158, 11, 0.28) 0%, transparent 55%),' +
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
                  animationDuration: '3.4s',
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
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 flex flex-col items-center text-center max-w-md w-full space-y-5"
          >
            {/* Glowing Righteous Living Logo Emblem */}
            <motion.div
              animate={{ scale: [1, 1.045, 1] }}
              transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
              className="relative flex items-center justify-center"
            >
              <div
                aria-hidden="true"
                className="absolute -inset-2.5 rounded-full blur-xl opacity-80"
                style={{
                  background:
                    'conic-gradient(from 0deg, #ef4444, #f59e0b, #eab308, #10b981, #06b6d4, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
                }}
              />
              <div className="relative rounded-full bg-slate-950/75 p-1.5 backdrop-blur-md shadow-2xl ring-2 ring-white/30">
                {!logoImgFailed ? (
                  <img
                    src="/pwa-192x192.png"
                    alt={`${appName} icon`}
                    onError={() => setLogoImgFailed(true)}
                    className="h-16 w-16 sm:h-20 sm:w-20 rounded-full object-cover shadow-lg"
                  />
                ) : (
                  <RighteousLivingLogoMark className="h-16 w-16 sm:h-20 sm:w-20" />
                )}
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
              transition={{ delay: 0.2, duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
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
              transition={{ delay: 0.35, duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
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

            {/* Gently rotating faith highlights across the 20-second intro */}
            <div className="min-h-[48px] flex items-center justify-center px-3">
              <AnimatePresence mode="wait">
                <motion.div
                  key={messageIdx}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-0.5 text-center"
                >
                  <p className="font-reading-serif text-xs sm:text-sm italic text-white/95 leading-snug">
                    {activeMessage.line}
                  </p>
                  <p className="text-[11px] font-medium text-sky-200/85">
                    {activeMessage.sub}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Vibrant Rainbow Progress Timeline (20 seconds, opens automatically) */}
            <div className="w-full max-w-[260px] space-y-2 pt-1">
              <div className="h-2.5 w-full rounded-full bg-white/15 overflow-hidden backdrop-blur-sm ring-1 ring-white/10">
                <div
                  className="h-full rounded-full transition-[width] duration-150 ease-linear"
                  style={{
                    width: `${Math.max(2, progress)}%`,
                    backgroundImage:
                      'linear-gradient(90deg, #ef4444, #f97316, #eab308, #22c55e, #06b6d4, #3b82f6, #8b5cf6, #ec4899)',
                  }}
                />
              </div>
              <p className="text-[11px] font-medium text-white/80 tracking-wide tabular-nums">
                {secondsLeft > 0
                  ? `Opening automatically in ${secondsLeft}s…`
                  : 'Welcome to Righteous Living!'}
              </p>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
