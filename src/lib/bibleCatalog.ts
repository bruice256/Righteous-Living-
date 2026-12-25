export type Testament = 'OT' | 'NT';

export type BibleGroup =
  | 'Law'
  | 'History'
  | 'Poetry & Wisdom'
  | 'Major Prophets'
  | 'Minor Prophets'
  | 'Gospels'
  | 'Church History'
  | 'Pauline Epistles'
  | 'General Epistles'
  | 'Prophecy';

export interface BibleBookMeta {
  id: string;
  name: string;
  shortName: string;
  testament: Testament;
  group: BibleGroup;
  chapters: number;
  audioCode: string; // Verified eBible.org eng-webbe/mp3 prefix
  padDigits: 2 | 3;
}

export interface BibleBookData {
  id: string;
  name: string;
  chapters: string[][];
}

export const GROUP_COLORS: Record<BibleGroup, { dot: string; tintLight: string; tintDark: string; text: string }> = {
  Law: { dot: '#b06000', tintLight: 'bg-amber-50/70', tintDark: 'dark:bg-amber-950/25', text: 'text-amber-700 dark:text-amber-300' },
  History: { dot: '#007b83', tintLight: 'bg-cyan-50/70', tintDark: 'dark:bg-cyan-950/25', text: 'text-cyan-700 dark:text-cyan-300' },
  'Poetry & Wisdom': { dot: '#6b38b8', tintLight: 'bg-purple-50/70', tintDark: 'dark:bg-purple-950/25', text: 'text-purple-700 dark:text-purple-300' },
  'Major Prophets': { dot: '#1a73e8', tintLight: 'bg-blue-50/70', tintDark: 'dark:bg-blue-950/25', text: 'text-blue-700 dark:text-blue-300' },
  'Minor Prophets': { dot: '#188038', tintLight: 'bg-emerald-50/70', tintDark: 'dark:bg-emerald-950/25', text: 'text-emerald-700 dark:text-emerald-300' },
  Gospels: { dot: '#b3261e', tintLight: 'bg-rose-50/70', tintDark: 'dark:bg-rose-950/25', text: 'text-rose-700 dark:text-rose-300' },
  'Church History': { dot: '#007b83', tintLight: 'bg-teal-50/70', tintDark: 'dark:bg-teal-950/25', text: 'text-teal-700 dark:text-teal-300' },
  'Pauline Epistles': { dot: '#0b57d0', tintLight: 'bg-sky-50/70', tintDark: 'dark:bg-sky-950/25', text: 'text-sky-700 dark:text-sky-300' },
  'General Epistles': { dot: '#188038', tintLight: 'bg-emerald-50/70', tintDark: 'dark:bg-emerald-950/25', text: 'text-emerald-700 dark:text-emerald-300' },
  Prophecy: { dot: '#b06000', tintLight: 'bg-amber-50/70', tintDark: 'dark:bg-amber-950/25', text: 'text-amber-700 dark:text-amber-300' },
};

export const BIBLE_AUDIO_BASE = 'https://ebible.org/eng-webbe/mp3/';

export const BIBLE_BOOKS: BibleBookMeta[] = [
  // Old Testament (39 books)
  { id: 'gen', name: 'Genesis', shortName: 'Gen', testament: 'OT', group: 'Law', chapters: 50, audioCode: '002_GEN', padDigits: 2 },
  { id: 'exo', name: 'Exodus', shortName: 'Exo', testament: 'OT', group: 'Law', chapters: 40, audioCode: '003_EXO', padDigits: 2 },
  { id: 'lev', name: 'Leviticus', shortName: 'Lev', testament: 'OT', group: 'Law', chapters: 27, audioCode: '004_LEV', padDigits: 2 },
  { id: 'num', name: 'Numbers', shortName: 'Num', testament: 'OT', group: 'Law', chapters: 36, audioCode: '005_NUM', padDigits: 2 },
  { id: 'deu', name: 'Deuteronomy', shortName: 'Deu', testament: 'OT', group: 'Law', chapters: 34, audioCode: '006_DEU', padDigits: 2 },

  { id: 'jos', name: 'Joshua', shortName: 'Jos', testament: 'OT', group: 'History', chapters: 24, audioCode: '007_JOS', padDigits: 2 },
  { id: 'jdg', name: 'Judges', shortName: 'Jdg', testament: 'OT', group: 'History', chapters: 21, audioCode: '008_JDG', padDigits: 2 },
  { id: 'rut', name: 'Ruth', shortName: 'Rut', testament: 'OT', group: 'History', chapters: 4, audioCode: '009_RUT', padDigits: 2 },
  { id: '1sa', name: '1 Samuel', shortName: '1Sa', testament: 'OT', group: 'History', chapters: 31, audioCode: '010_1SA', padDigits: 2 },
  { id: '2sa', name: '2 Samuel', shortName: '2Sa', testament: 'OT', group: 'History', chapters: 24, audioCode: '011_2SA', padDigits: 2 },
  { id: '1ki', name: '1 Kings', shortName: '1Ki', testament: 'OT', group: 'History', chapters: 22, audioCode: '012_1KI', padDigits: 2 },
  { id: '2ki', name: '2 Kings', shortName: '2Ki', testament: 'OT', group: 'History', chapters: 25, audioCode: '013_2KI', padDigits: 2 },
  { id: '1ch', name: '1 Chronicles', shortName: '1Ch', testament: 'OT', group: 'History', chapters: 29, audioCode: '014_1CH', padDigits: 2 },
  { id: '2ch', name: '2 Chronicles', shortName: '2Ch', testament: 'OT', group: 'History', chapters: 36, audioCode: '015_2CH', padDigits: 2 },
  { id: 'ezr', name: 'Ezra', shortName: 'Ezr', testament: 'OT', group: 'History', chapters: 10, audioCode: '016_EZR', padDigits: 2 },
  { id: 'neh', name: 'Nehemiah', shortName: 'Neh', testament: 'OT', group: 'History', chapters: 13, audioCode: '017_NEH', padDigits: 2 },
  { id: 'est', name: 'Esther', shortName: 'Est', testament: 'OT', group: 'History', chapters: 10, audioCode: '018_EST', padDigits: 2 },

  { id: 'job', name: 'Job', shortName: 'Job', testament: 'OT', group: 'Poetry & Wisdom', chapters: 42, audioCode: '019_JOB', padDigits: 2 },
  { id: 'psa', name: 'Psalms', shortName: 'Psa', testament: 'OT', group: 'Poetry & Wisdom', chapters: 150, audioCode: '020_PSA', padDigits: 3 },
  { id: 'pro', name: 'Proverbs', shortName: 'Pro', testament: 'OT', group: 'Poetry & Wisdom', chapters: 31, audioCode: '021_PRO', padDigits: 2 },
  { id: 'ecc', name: 'Ecclesiastes', shortName: 'Ecc', testament: 'OT', group: 'Poetry & Wisdom', chapters: 12, audioCode: '022_ECC', padDigits: 2 },
  { id: 'sng', name: 'Song of Solomon', shortName: 'Sng', testament: 'OT', group: 'Poetry & Wisdom', chapters: 8, audioCode: '023_SNG', padDigits: 2 },

  { id: 'isa', name: 'Isaiah', shortName: 'Isa', testament: 'OT', group: 'Major Prophets', chapters: 66, audioCode: '024_ISA', padDigits: 2 },
  { id: 'jer', name: 'Jeremiah', shortName: 'Jer', testament: 'OT', group: 'Major Prophets', chapters: 52, audioCode: '025_JER', padDigits: 2 },
  { id: 'lam', name: 'Lamentations', shortName: 'Lam', testament: 'OT', group: 'Major Prophets', chapters: 5, audioCode: '026_LAM', padDigits: 2 },
  { id: 'ezk', name: 'Ezekiel', shortName: 'Ezk', testament: 'OT', group: 'Major Prophets', chapters: 48, audioCode: '027_EZK', padDigits: 2 },
  { id: 'dan', name: 'Daniel', shortName: 'Dan', testament: 'OT', group: 'Major Prophets', chapters: 12, audioCode: '028_DAN', padDigits: 2 },

  { id: 'hos', name: 'Hosea', shortName: 'Hos', testament: 'OT', group: 'Minor Prophets', chapters: 14, audioCode: '029_HOS', padDigits: 2 },
  { id: 'jol', name: 'Joel', shortName: 'Jol', testament: 'OT', group: 'Minor Prophets', chapters: 3, audioCode: '030_JOL', padDigits: 2 },
  { id: 'amo', name: 'Amos', shortName: 'Amo', testament: 'OT', group: 'Minor Prophets', chapters: 9, audioCode: '031_AMO', padDigits: 2 },
  { id: 'oba', name: 'Obadiah', shortName: 'Oba', testament: 'OT', group: 'Minor Prophets', chapters: 1, audioCode: '032_OBA', padDigits: 2 },
  { id: 'jon', name: 'Jonah', shortName: 'Jon', testament: 'OT', group: 'Minor Prophets', chapters: 4, audioCode: '033_JON', padDigits: 2 },
  { id: 'mic', name: 'Micah', shortName: 'Mic', testament: 'OT', group: 'Minor Prophets', chapters: 7, audioCode: '034_MIC', padDigits: 2 },
  { id: 'nam', name: 'Nahum', shortName: 'Nam', testament: 'OT', group: 'Minor Prophets', chapters: 3, audioCode: '035_NAM', padDigits: 2 },
  { id: 'hab', name: 'Habakkuk', shortName: 'Hab', testament: 'OT', group: 'Minor Prophets', chapters: 3, audioCode: '036_HAB', padDigits: 2 },
  { id: 'zep', name: 'Zephaniah', shortName: 'Zep', testament: 'OT', group: 'Minor Prophets', chapters: 3, audioCode: '037_ZEP', padDigits: 2 },
  { id: 'hag', name: 'Haggai', shortName: 'Hag', testament: 'OT', group: 'Minor Prophets', chapters: 2, audioCode: '038_HAG', padDigits: 2 },
  { id: 'zec', name: 'Zechariah', shortName: 'Zec', testament: 'OT', group: 'Minor Prophets', chapters: 14, audioCode: '039_ZEC', padDigits: 2 },
  { id: 'mal', name: 'Malachi', shortName: 'Mal', testament: 'OT', group: 'Minor Prophets', chapters: 4, audioCode: '040_MAL', padDigits: 2 },

  // New Testament (27 books)
  { id: 'mat', name: 'Matthew', shortName: 'Mat', testament: 'NT', group: 'Gospels', chapters: 28, audioCode: '070_MAT', padDigits: 2 },
  { id: 'mrk', name: 'Mark', shortName: 'Mrk', testament: 'NT', group: 'Gospels', chapters: 16, audioCode: '071_MRK', padDigits: 2 },
  { id: 'luk', name: 'Luke', shortName: 'Luk', testament: 'NT', group: 'Gospels', chapters: 24, audioCode: '072_LUK', padDigits: 2 },
  { id: 'jhn', name: 'John', shortName: 'Jhn', testament: 'NT', group: 'Gospels', chapters: 21, audioCode: '073_JHN', padDigits: 2 },

  { id: 'act', name: 'Acts', shortName: 'Act', testament: 'NT', group: 'Church History', chapters: 28, audioCode: '074_ACT', padDigits: 2 },

  { id: 'rom', name: 'Romans', shortName: 'Rom', testament: 'NT', group: 'Pauline Epistles', chapters: 16, audioCode: '075_ROM', padDigits: 2 },
  { id: '1co', name: '1 Corinthians', shortName: '1Co', testament: 'NT', group: 'Pauline Epistles', chapters: 16, audioCode: '076_1CO', padDigits: 2 },
  { id: '2co', name: '2 Corinthians', shortName: '2Co', testament: 'NT', group: 'Pauline Epistles', chapters: 13, audioCode: '077_2CO', padDigits: 2 },
  { id: 'gal', name: 'Galatians', shortName: 'Gal', testament: 'NT', group: 'Pauline Epistles', chapters: 6, audioCode: '078_GAL', padDigits: 2 },
  { id: 'eph', name: 'Ephesians', shortName: 'Eph', testament: 'NT', group: 'Pauline Epistles', chapters: 6, audioCode: '079_EPH', padDigits: 2 },
  { id: 'php', name: 'Philippians', shortName: 'Php', testament: 'NT', group: 'Pauline Epistles', chapters: 4, audioCode: '080_PHP', padDigits: 2 },
  { id: 'col', name: 'Colossians', shortName: 'Col', testament: 'NT', group: 'Pauline Epistles', chapters: 4, audioCode: '081_COL', padDigits: 2 },
  { id: '1th', name: '1 Thessalonians', shortName: '1Th', testament: 'NT', group: 'Pauline Epistles', chapters: 5, audioCode: '082_1TH', padDigits: 2 },
  { id: '2th', name: '2 Thessalonians', shortName: '2Th', testament: 'NT', group: 'Pauline Epistles', chapters: 3, audioCode: '083_2TH', padDigits: 2 },
  { id: '1ti', name: '1 Timothy', shortName: '1Ti', testament: 'NT', group: 'Pauline Epistles', chapters: 6, audioCode: '084_1TI', padDigits: 2 },
  { id: '2ti', name: '2 Timothy', shortName: '2Ti', testament: 'NT', group: 'Pauline Epistles', chapters: 4, audioCode: '085_2TI', padDigits: 2 },
  { id: 'tit', name: 'Titus', shortName: 'Tit', testament: 'NT', group: 'Pauline Epistles', chapters: 3, audioCode: '086_TIT', padDigits: 2 },
  { id: 'phm', name: 'Philemon', shortName: 'Phm', testament: 'NT', group: 'Pauline Epistles', chapters: 1, audioCode: '087_PHM', padDigits: 2 },

  { id: 'heb', name: 'Hebrews', shortName: 'Heb', testament: 'NT', group: 'General Epistles', chapters: 13, audioCode: '088_HEB', padDigits: 2 },
  { id: 'jas', name: 'James', shortName: 'Jas', testament: 'NT', group: 'General Epistles', chapters: 5, audioCode: '089_JAS', padDigits: 2 },
  { id: '1pe', name: '1 Peter', shortName: '1Pe', testament: 'NT', group: 'General Epistles', chapters: 5, audioCode: '090_1PE', padDigits: 2 },
  { id: '2pe', name: '2 Peter', shortName: '2Pe', testament: 'NT', group: 'General Epistles', chapters: 3, audioCode: '091_2PE', padDigits: 2 },
  { id: '1jn', name: '1 John', shortName: '1Jn', testament: 'NT', group: 'General Epistles', chapters: 5, audioCode: '092_1JN', padDigits: 2 },
  { id: '2jn', name: '2 John', shortName: '2Jn', testament: 'NT', group: 'General Epistles', chapters: 1, audioCode: '093_2JN', padDigits: 2 },
  { id: '3jn', name: '3 John', shortName: '3Jn', testament: 'NT', group: 'General Epistles', chapters: 1, audioCode: '094_3JN', padDigits: 2 },
  { id: 'jud', name: 'Jude', shortName: 'Jud', testament: 'NT', group: 'General Epistles', chapters: 1, audioCode: '095_JUD', padDigits: 2 },

  { id: 'rev', name: 'Revelation', shortName: 'Rev', testament: 'NT', group: 'Prophecy', chapters: 22, audioCode: '096_REV', padDigits: 2 },
];

export const BIBLE_BOOK_MAP: Record<string, BibleBookMeta> = BIBLE_BOOKS.reduce(
  (acc, book) => {
    acc[book.id] = book;
    return acc;
  },
  {} as Record<string, BibleBookMeta>,
);

/** Look up a book by id, short name, or full name (case-insensitive). */
export function resolveBookId(input: string): string | null {
  const norm = input.trim().toLowerCase().replace(/\s+/g, '');
  if (!norm) return null;
  for (const b of BIBLE_BOOKS) {
    if (
      b.id === norm ||
      b.shortName.toLowerCase() === norm ||
      b.name.toLowerCase().replace(/\s+/g, '') === norm ||
      b.audioCode.toLowerCase() === norm ||
      b.audioCode.split('_')[1]?.toLowerCase() === norm
    ) {
      return b.id;
    }
  }
  return null;
}

/**
 * Returns the verified public-domain World English Bible (British Edition) MP3 URL
 * hosted freely on eBible.org (confirmed HTTP 200, audio/mpeg, Accept-Ranges: bytes).
 */
export function getDefaultChapterAudioUrl(bookId: string, chapter: number): string {
  const book = BIBLE_BOOK_MAP[bookId];
  if (!book) return '';
  const ch = Math.max(1, Math.min(book.chapters, Math.floor(chapter)));
  const padded = String(ch).padStart(book.padDigits, '0');
  return `${BIBLE_AUDIO_BASE}eng-webbe_${book.audioCode}_${padded}.mp3`;
}

/** Get the previous/next chapter across book boundaries. */
export function getAdjacentChapter(
  bookId: string,
  chapter: number,
  direction: 1 | -1,
): { bookId: string; chapter: number } | null {
  const idx = BIBLE_BOOKS.findIndex((b) => b.id === bookId);
  if (idx === -1) return null;
  const book = BIBLE_BOOKS[idx];
  const nextCh = chapter + direction;
  if (nextCh >= 1 && nextCh <= book.chapters) {
    return { bookId, chapter: nextCh };
  }
  const nextIdx = idx + direction;
  if (nextIdx < 0 || nextIdx >= BIBLE_BOOKS.length) return null;
  const targetBook = BIBLE_BOOKS[nextIdx];
  return {
    bookId: targetBook.id,
    chapter: direction === 1 ? 1 : targetBook.chapters,
  };
}

const bookMemoryCache = new Map<string, BibleBookData>();

/**
 * Loads one complete book of the locally bundled public-domain World English Bible.
 * Works 100% offline inside both the PWA and the standalone Android APK.
 */
export async function loadBookData(bookId: string): Promise<BibleBookData> {
  const safeId = BIBLE_BOOK_MAP[bookId] ? bookId : 'gen';
  const cached = bookMemoryCache.get(safeId);
  if (cached) return cached;
  const res = await fetch(`/bible/${safeId}.json`);
  if (!res.ok) {
    throw new Error(`Could not load ${BIBLE_BOOK_MAP[safeId]?.name || safeId} (${res.status})`);
  }
  const data = (await res.json()) as BibleBookData;
  bookMemoryCache.set(safeId, data);
  return data;
}
