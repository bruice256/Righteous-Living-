export interface Chapter1Timing {
  /** Exact second where the public-domain disclaimer finishes and the spoken chapter heading begins (0 if no disclaimer). */
  disclaimerEnd: number;
  /** Exact second where Verse 1 begins right after the spoken chapter heading. */
  verse1Start: number;
}

/**
 * Exact studio silence measurements from eBible.org (eng-webbe MP3s) for all 66 Chapter 1s.
 * Allows skipping the public-domain disclaimer completely so playback starts cleanly on
 * the spoken chapter heading (e.g., "Genesis, chapter one"), then transitions straight into Verse 1.
 */
export const CHAPTER1_TIMINGS: Record<string, Chapter1Timing> = {
  gen: { disclaimerEnd: 17.43, verse1Start: 22.84 },
  exo: { disclaimerEnd: 17.43, verse1Start: 22.93 },
  lev: { disclaimerEnd: 17.43, verse1Start: 22.98 },
  num: { disclaimerEnd: 17.43, verse1Start: 22.72 },
  deu: { disclaimerEnd: 17.43, verse1Start: 22.88 },
  jos: { disclaimerEnd: 17.43, verse1Start: 20.7 },
  jdg: { disclaimerEnd: 17.43, verse1Start: 20.79 },
  rut: { disclaimerEnd: 17.43, verse1Start: 20.63 },
  '1sa': { disclaimerEnd: 17.43, verse1Start: 21.23 },
  '2sa': { disclaimerEnd: 17.43, verse1Start: 21.23 },
  '1ki': { disclaimerEnd: 17.43, verse1Start: 21.32 },
  '2ki': { disclaimerEnd: 17.43, verse1Start: 21.34 },
  '1ch': { disclaimerEnd: 17.43, verse1Start: 21.52 },
  '2ch': { disclaimerEnd: 17.43, verse1Start: 21.55 },
  ezr: { disclaimerEnd: 17.43, verse1Start: 20.53 },
  neh: { disclaimerEnd: 17.43, verse1Start: 20.77 },
  est: { disclaimerEnd: 17.43, verse1Start: 20.55 },
  job: { disclaimerEnd: 17.43, verse1Start: 20.58 },
  psa: { disclaimerEnd: 17.43, verse1Start: 20.59 },
  pro: { disclaimerEnd: 17.43, verse1Start: 20.67 },
  ecc: { disclaimerEnd: 17.41, verse1Start: 21.47 },
  sng: { disclaimerEnd: 17.43, verse1Start: 20.78 },
  isa: { disclaimerEnd: 17.43, verse1Start: 20.75 },
  jer: { disclaimerEnd: 17.43, verse1Start: 20.82 },
  lam: { disclaimerEnd: 0, verse1Start: 5.48 },
  ezk: { disclaimerEnd: 17.43, verse1Start: 20.75 },
  dan: { disclaimerEnd: 17.43, verse1Start: 20.58 },
  hos: { disclaimerEnd: 17.43, verse1Start: 20.7 },
  jol: { disclaimerEnd: 0, verse1Start: 4.64 },
  amo: { disclaimerEnd: 17.43, verse1Start: 20.77 },
  oba: { disclaimerEnd: 0, verse1Start: 4.91 },
  jon: { disclaimerEnd: 0, verse1Start: 4.04 },
  mic: { disclaimerEnd: 17.43, verse1Start: 20.65 },
  nam: { disclaimerEnd: 17.43, verse1Start: 20.65 },
  hab: { disclaimerEnd: 0, verse1Start: 4.86 },
  zep: { disclaimerEnd: 0, verse1Start: 4.91 },
  hag: { disclaimerEnd: 0, verse1Start: 4.69 },
  zec: { disclaimerEnd: 17.43, verse1Start: 20.85 },
  mal: { disclaimerEnd: 0, verse1Start: 4.85 },
  mat: { disclaimerEnd: 15.22, verse1Start: 17.45 },
  mrk: { disclaimerEnd: 15.22, verse1Start: 17.36 },
  luk: { disclaimerEnd: 18.17, verse1Start: 23.33 },
  jhn: { disclaimerEnd: 15.22, verse1Start: 20.34 },
  act: { disclaimerEnd: 15.22, verse1Start: 20.14 },
  rom: { disclaimerEnd: 17.43, verse1Start: 21.48 },
  '1co': { disclaimerEnd: 17.43, verse1Start: 23.14 },
  '2co': { disclaimerEnd: 17.43, verse1Start: 23.13 },
  gal: { disclaimerEnd: 17.43, verse1Start: 22.68 },
  eph: { disclaimerEnd: 17.43, verse1Start: 21.6 },
  php: { disclaimerEnd: 17.43, verse1Start: 21.63 },
  col: { disclaimerEnd: 17.43, verse1Start: 21.6 },
  '1th': { disclaimerEnd: 17.43, verse1Start: 22.27 },
  '2th': { disclaimerEnd: 17.43, verse1Start: 22.28 },
  '1ti': { disclaimerEnd: 17.43, verse1Start: 21.63 },
  '2ti': { disclaimerEnd: 17.43, verse1Start: 21.72 },
  tit: { disclaimerEnd: 17.43, verse1Start: 21.23 },
  phm: { disclaimerEnd: 0, verse1Start: 5.27 },
  heb: { disclaimerEnd: 17.43, verse1Start: 21.31 },
  jas: { disclaimerEnd: 17.43, verse1Start: 21.05 },
  '1pe': { disclaimerEnd: 17.46, verse1Start: 20.94 },
  '2pe': { disclaimerEnd: 17.46, verse1Start: 20.92 },
  '1jn': { disclaimerEnd: 17.43, verse1Start: 20.84 },
  '2jn': { disclaimerEnd: 0, verse1Start: 4.95 },
  '3jn': { disclaimerEnd: 0, verse1Start: 3.87 },
  jud: { disclaimerEnd: 0, verse1Start: 3.89 },
  rev: { disclaimerEnd: 17.43, verse1Start: 22.06 },
};

/**
 * Exact decoded durations (seconds) for verified eBible.org VBR MP3 files.
 * These MP3s lack a Xing/VBRI header, so browsers overestimate duration by ~1.25x
 * (realDuration ≈ 0.799 * rawBrowserDuration). Using realDuration removes 40–80s of drift!
 */
export const EXACT_REAL_DURATIONS: Record<string, number> = {
  'gen:1': 247.6,
  'gen:2': 176.37,
  'exo:1': 158.52,
  'psa:1': 57.28,
  'psa:23': 43.29,
  'mat:1': 211.99,
  'mrk:1': 299.01,
  'luk:1': 477.4,
  'jhn:1': 325.65,
  'jhn:3': 229.53,
  'act:1': 215.32,
  'rom:1': 241.92,
  'rev:1': 186.31,
};

/**
 * Measured universal ratio (real decoded audio duration / browser VBR-estimated duration)
 * across eBible.org eng-webbe MP3 files without Xing headers.
 */
export const EBIBLE_VBR_RATIO = 0.799;

export function getDefaultChapterTiming(
  bookId: string,
  chapter: number,
  isCustomStream: boolean,
): Chapter1Timing {
  if (isCustomStream) {
    return { disclaimerEnd: 0, verse1Start: 3.0 };
  }
  if (chapter === 1 && CHAPTER1_TIMINGS[bookId]) {
    return CHAPTER1_TIMINGS[bookId];
  }
  // Chapters 2+ on eBible.org have NO disclaimer — only 1.5s silence + spoken chapter title (~1.7s) + 1.3s pause
  return { disclaimerEnd: 0, verse1Start: 4.5 };
}

/**
 * Resolves the true chapter duration so verse highlighting never stretches across ghost VBR time.
 */
export function resolveEffectiveDuration(
  chapterKey: string,
  rawBrowserDuration: number,
  currentTime: number,
  isCustomStream: boolean,
  learnedRealDuration?: number,
): number {
  if (learnedRealDuration && learnedRealDuration > 5) {
    return Math.max(learnedRealDuration, currentTime);
  }
  if (!isCustomStream) {
    const exact = EXACT_REAL_DURATIONS[chapterKey];
    if (exact) {
      return Math.max(exact, currentTime);
    }
    if (rawBrowserDuration > 10) {
      const corrected = rawBrowserDuration * EBIBLE_VBR_RATIO;
      // Never report a duration shorter than where playback actually is right now
      return Math.max(corrected, currentTime);
    }
  }
  return Math.max(rawBrowserDuration, currentTime);
}
