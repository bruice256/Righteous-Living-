export interface PhraseSegment {
  text: string;
  startPct: number;
  endPct: number;
}

const SHORT_LINE_MAX_WORDS = 9;
const MIN_PHRASE_WORDS = 3;
const LONG_CLAUSE_MAX_WORDS = 12;

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function estimateWordSyllables(word: string): number {
  const cleaned = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!cleaned) return 0.5;
  if (/^\d+$/.test(cleaned)) return Math.max(1, Math.min(4, cleaned.length * 0.9));
  if (cleaned.length <= 3) return 1;
  const trimmedSilentE = cleaned.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '');
  const groups = trimmedSilentE.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

/**
 * Estimates natural speaking time weight for a phrase using approximate syllable
 * count plus realistic narrator pauses at commas, semicolons, colons, dashes, and periods.
 */
function computePhraseWeight(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 1;

  let weight = 0;
  for (const w of words) {
    weight += estimateWordSyllables(w);
    if (/[.!?]["'”’)]*$/.test(w)) weight += 2.8;
    else if (/[;:—–]["'”’)]*$/.test(w)) weight += 2.0;
    else if (/[,]["'”’)]*$/.test(w)) weight += 1.3;
  }
  return Math.max(1, weight);
}

/**
 * Splits a long unpunctuated clause into balanced groups of roughly 5–8 words
 * so highlights track comfortably without jumping word-by-word.
 */
function splitLongClause(clause: string): string[] {
  const words = clause.trim().split(/\s+/).filter(Boolean);
  if (words.length <= LONG_CLAUSE_MAX_WORDS) return [clause.trim()];

  const groupCount = Math.ceil(words.length / 7);
  const targetSize = Math.ceil(words.length / groupCount);
  const parts: string[] = [];

  for (let i = 0; i < words.length; i += targetSize) {
    const slice = words.slice(i, i + targetSize);
    // Avoid a tiny 1–2 word orphan at the end
    if (slice.length <= 2 && parts.length > 0) {
      parts[parts.length - 1] = `${parts[parts.length - 1]} ${slice.join(' ')}`;
    } else {
      parts.push(slice.join(' '));
    }
  }
  return parts;
}

/**
 * Splits a line, cue, or Bible verse into natural readable phrase/sentence groups
 * and assigns speech-weighted progress ranges [0..100).
 *
 * Short single lines (<= 9 words) stay as a single group so they stay 100% locked
 * to the cue/verse timestamp with zero intra-line drift.
 */
export function buildPhraseSegments(rawText: string): PhraseSegment[] {
  const text = rawText.trim().replace(/\s+/g, ' ');
  if (!text) return [];

  if (countWords(text) <= SHORT_LINE_MAX_WORDS) {
    return [{ text, startPct: 0, endPct: 100 }];
  }

  // Step 1: Break on sentence boundaries (. ! ?) keeping punctuation with its sentence
  const sentences = text
    .split(/(?<=[.!?]["'”’)]?)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Step 2: Break longer sentences at major clause punctuation (; : — – ,)
  const rawClauses: string[] = [];
  for (const sentence of sentences) {
    if (countWords(sentence) <= SHORT_LINE_MAX_WORDS) {
      rawClauses.push(sentence);
      continue;
    }
    const subParts = sentence
      .split(/(?<=[;:—–,])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const part of subParts) {
      rawClauses.push(...splitLongClause(part));
    }
  }

  // Step 3: Merge very short orphan fragments (<= 2 words) with a neighbor so groups feel natural
  const merged: string[] = [];
  for (let i = 0; i < rawClauses.length; i++) {
    const piece = rawClauses[i];
    if (countWords(piece) < MIN_PHRASE_WORDS && merged.length > 0 && countWords(merged[merged.length - 1]) + countWords(piece) <= 10) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${piece}`;
    } else if (countWords(piece) < MIN_PHRASE_WORDS && i + 1 < rawClauses.length) {
      rawClauses[i + 1] = `${piece} ${rawClauses[i + 1]}`;
    } else {
      merged.push(piece);
    }
  }

  const finalPhrases = merged.length > 0 ? merged : [text];
  const weights = finalPhrases.map(computePhraseWeight);
  const totalWeight = Math.max(1, weights.reduce((acc, w) => acc + w, 0));

  let cursor = 0;
  return finalPhrases.map((phrase, idx) => {
    const startPct = (cursor / totalWeight) * 100;
    cursor += weights[idx];
    const endPct = idx === finalPhrases.length - 1 ? 100 : (cursor / totalWeight) * 100;
    return {
      text: phrase,
      startPct,
      endPct,
    };
  });
}

/**
 * Returns the index of the active phrase segment for a given progress percentage (0..100).
 */
export function findActivePhraseIndex(segments: PhraseSegment[], progressPct: number): number {
  if (segments.length <= 1) return segments.length === 1 ? 0 : -1;
  const clamped = Math.max(0, Math.min(100, progressPct));
  for (let i = 0; i < segments.length; i++) {
    if (clamped < segments[i].endPct || i === segments.length - 1) {
      return i;
    }
  }
  return segments.length - 1;
}
