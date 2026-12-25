import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { BIBLE_BOOK_MAP, resolveBookId } from './bibleCatalog';

export type HighlightColor = 'gold' | 'sage' | 'sky' | 'rose';

export interface BibleBookmark {
  key: string; // e.g. "gen:1:1"
  bookId: string;
  bookName: string;
  chapter: number;
  verse: number;
  text: string;
  savedAt: string;
}

export interface BibleHighlight {
  key: string; // e.g. "gen:1:1"
  bookId: string;
  bookName: string;
  chapter: number;
  verse: number;
  text: string;
  color: HighlightColor;
  savedAt: string;
}

export interface BibleLastPosition {
  bookId: string;
  chapter: number;
  updatedAt: string;
}

export type BibleAudioOverrideMap = Record<string, string>; // key: "gen:1" -> "https://..."

const KEY_BOOKMARKS = 'selah_bible_bookmarks_v1';
const KEY_HIGHLIGHTS = 'selah_bible_highlights_v1';
const KEY_LAST_POS = 'selah_bible_last_pos_v1';
const KEY_AUDIO_MAP = 'selah_bible_audio_map_v1';

// Reuses the existing public-read, owner-write mediaFiles collection — zero Firestore rules edits needed!
const CLOUD_MEDIA_ID = 'bible_audio_map';

export const HIGHLIGHT_SWATCHES: {
  id: HighlightColor;
  label: string;
  swatch: string;
  bgClass: string;
}[] = [
  {
    id: 'gold',
    label: 'Warm Gold',
    swatch: '#eab308',
    bgClass: 'bg-amber-100/85 dark:bg-amber-500/20',
  },
  {
    id: 'sage',
    label: 'Calm Sage',
    swatch: '#22c55e',
    bgClass: 'bg-emerald-100/80 dark:bg-emerald-500/20',
  },
  {
    id: 'sky',
    label: 'Morning Sky',
    swatch: '#3b82f6',
    bgClass: 'bg-sky-100/85 dark:bg-sky-500/20',
  },
  {
    id: 'rose',
    label: 'Gentle Rose',
    swatch: '#f43f5e',
    bgClass: 'bg-rose-100/80 dark:bg-rose-500/20',
  },
];

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadBibleBookmarks(): Record<string, BibleBookmark> {
  return readJson<Record<string, BibleBookmark>>(KEY_BOOKMARKS, {});
}

export function saveBibleBookmarks(map: Record<string, BibleBookmark>): void {
  writeJson(KEY_BOOKMARKS, map);
}

export function loadBibleHighlights(): Record<string, BibleHighlight> {
  return readJson<Record<string, BibleHighlight>>(KEY_HIGHLIGHTS, {});
}

export function saveBibleHighlights(map: Record<string, BibleHighlight>): void {
  writeJson(KEY_HIGHLIGHTS, map);
}

export function loadBibleLastPosition(): BibleLastPosition {
  const pos = readJson<BibleLastPosition>(KEY_LAST_POS, {
    bookId: 'gen',
    chapter: 1,
    updatedAt: new Date().toISOString(),
  });
  if (!BIBLE_BOOK_MAP[pos.bookId]) {
    return { bookId: 'gen', chapter: 1, updatedAt: new Date().toISOString() };
  }
  return pos;
}

export function saveBibleLastPosition(bookId: string, chapter: number): void {
  writeJson(KEY_LAST_POS, { bookId, chapter, updatedAt: new Date().toISOString() });
}

export function loadLocalBibleAudioMap(): BibleAudioOverrideMap {
  return readJson<BibleAudioOverrideMap>(KEY_AUDIO_MAP, {});
}

export function saveLocalBibleAudioMap(map: BibleAudioOverrideMap): void {
  writeJson(KEY_AUDIO_MAP, map);
}

export function isValidStreamUrl(url: string): boolean {
  const trimmed = url.trim();
  return /^https:\/\/.+/i.test(trimmed) || /^http:\/\/.+/i.test(trimmed);
}

/**
 * Fetches owner-published custom chapter audio URL overrides from Firestore
 * (stored inside the existing public-read mediaFiles/bible_audio_map document).
 */
export async function fetchBibleAudioMapFromCloud(): Promise<BibleAudioOverrideMap> {
  const local = loadLocalBibleAudioMap();
  if (typeof navigator !== 'undefined' && !navigator.onLine) return local;
  try {
    const chunkSnap = await getDoc(doc(db, 'mediaFiles', CLOUD_MEDIA_ID, 'chunks', '0'));
    if (!chunkSnap.exists()) return local;
    const raw = chunkSnap.data()?.data;
    if (typeof raw !== 'string' || !raw.trim()) return local;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return local;
    const clean: BibleAudioOverrideMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && isValidStreamUrl(v)) {
        clean[k.toLowerCase()] = v.trim();
      }
    }
    saveLocalBibleAudioMap(clean);
    return clean;
  } catch {
    return local;
  }
}

/**
 * Owner-only cloud publish of bulk chapter audio URLs.
 * Enforced by existing firestore.rules match /mediaFiles/{mediaId}.
 */
export async function saveBibleAudioMapToCloud(map: BibleAudioOverrideMap): Promise<void> {
  const json = JSON.stringify(map);
  if (json.length > 880000) {
    throw new Error('Audio map exceeds cloud document limit (880 KB).');
  }
  await setDoc(doc(db, 'mediaFiles', CLOUD_MEDIA_ID), {
    mediaId: CLOUD_MEDIA_ID,
    fileName: 'bible_audio_map.json',
    mimeType: 'application/json',
    sizeBytes: json.length,
    chunkCount: 1,
    createdAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'mediaFiles', CLOUD_MEDIA_ID, 'chunks', '0'), {
    index: 0,
    data: json,
  });
  saveLocalBibleAudioMap(map);
}

/**
 * Parses bulk audio URL imports from:
 * - JSON object: { "gen:1": "https://...", "psa:23": "https://..." }
 * - CSV lines: GEN,1,https://... or Genesis 1,https://...
 * - Whitespace/tab lines: GEN 1 https://...
 */
export function parseBulkAudioImport(rawText: string): {
  entries: BibleAudioOverrideMap;
  validCount: number;
  skippedCount: number;
  errors: string[];
} {
  const trimmed = rawText.trim();
  const entries: BibleAudioOverrideMap = {};
  const errors: string[] = [];
  let validCount = 0;
  let skippedCount = 0;

  if (!trimmed) {
    return { entries, validCount: 0, skippedCount: 0, errors: [] };
  }

  // Try JSON object first
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      for (const [key, val] of Object.entries(obj)) {
        if (typeof val !== 'string' || !isValidStreamUrl(val)) {
          skippedCount++;
          continue;
        }
        const [rawBook, rawCh] = key.split(/[:\s,/]+/);
        const bookId = resolveBookId(rawBook || '');
        const ch = Number(rawCh);
        if (!bookId || !Number.isInteger(ch) || ch < 1 || ch > BIBLE_BOOK_MAP[bookId].chapters) {
          skippedCount++;
          if (errors.length < 5) errors.push(`Skipped invalid key: "${key}"`);
          continue;
        }
        entries[`${bookId}:${ch}`] = val.trim();
        validCount++;
      }
      return { entries, validCount, skippedCount, errors };
    } catch {
      return { entries, validCount: 0, skippedCount: 1, errors: ['Invalid JSON syntax.'] };
    }
  }

  // Otherwise parse line-by-line CSV / space / tab
  const lines = trimmed.split(/\r?\n/);
  for (const line of lines) {
    const clean = line.trim();
    if (!clean || clean.startsWith('#')) continue;
    // Skip obvious CSV header row
    if (/^book\s*,/i.test(clean)) continue;

    // Pattern 1: book,chapter,url
    const csvMatch = clean.match(/^([^,]+),\s*(\d+)\s*,\s*(https?:\/\/\S+)$/i);
    if (csvMatch) {
      const bookId = resolveBookId(csvMatch[1]);
      const ch = Number(csvMatch[2]);
      const url = csvMatch[3].trim();
      if (bookId && ch >= 1 && ch <= BIBLE_BOOK_MAP[bookId].chapters) {
        entries[`${bookId}:${ch}`] = url;
        validCount++;
      } else {
        skippedCount++;
        if (errors.length < 5) errors.push(`Unknown book or chapter: "${clean.slice(0, 60)}"`);
      }
      continue;
    }

    // Pattern 2: "Genesis 1,https://..." or "1 John 3 https://..."
    const refMatch = clean.match(/^(.+?)\s+(\d+)\s*[,\t\s]\s*(https?:\/\/\S+)$/i);
    if (refMatch) {
      const bookId = resolveBookId(refMatch[1]);
      const ch = Number(refMatch[2]);
      const url = refMatch[3].trim();
      if (bookId && ch >= 1 && ch <= BIBLE_BOOK_MAP[bookId].chapters) {
        entries[`${bookId}:${ch}`] = url;
        validCount++;
      } else {
        skippedCount++;
        if (errors.length < 5) errors.push(`Unknown book or chapter: "${clean.slice(0, 60)}"`);
      }
      continue;
    }

    // Pattern 3: "gen:1 https://..."
    const colonMatch = clean.match(/^([a-z0-9]+):(\d+)\s*[,\t\s=]\s*(https?:\/\/\S+)$/i);
    if (colonMatch) {
      const bookId = resolveBookId(colonMatch[1]);
      const ch = Number(colonMatch[2]);
      const url = colonMatch[3].trim();
      if (bookId && ch >= 1 && ch <= BIBLE_BOOK_MAP[bookId].chapters) {
        entries[`${bookId}:${ch}`] = url;
        validCount++;
      } else {
        skippedCount++;
        if (errors.length < 5) errors.push(`Unknown book or chapter: "${clean.slice(0, 60)}"`);
      }
      continue;
    }

    skippedCount++;
    if (errors.length < 5) errors.push(`Could not parse line: "${clean.slice(0, 60)}"`);
  }

  return { entries, validCount, skippedCount, errors };
}
