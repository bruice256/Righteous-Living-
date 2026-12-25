import { BIBLE_BOOKS, BIBLE_BOOK_MAP } from './bibleCatalog';

export interface BibleRefTarget {
  bookId: string;
  bookName: string;
  chapter: number;
  verseStart?: number;
  verseEnd?: number;
  label: string;
}

export interface TextSegment {
  kind: 'text' | 'ref';
  text: string;
  target?: BibleRefTarget;
}

const BOOK_ALIASES: { alias: string; bookId: string }[] = (() => {
  const entries: { alias: string; bookId: string }[] = [];
  const extras: Record<string, string[]> = {
    gen: ['gen', 'ge', 'gn'],
    exo: ['exo', 'exod', 'ex'],
    lev: ['lev', 'le', 'lv'],
    num: ['num', 'nu', 'nm'],
    deu: ['deu', 'deut', 'dt'],
    jos: ['jos', 'josh'],
    jdg: ['jdg', 'judg', 'jg'],
    rut: ['rut', 'rth'],
    '1sa': ['1 sam', '1 samuel', '1sa', '1sm', 'i sam', 'i samuel'],
    '2sa': ['2 sam', '2 samuel', '2sa', '2sm', 'ii sam', 'ii samuel'],
    '1ki': ['1 kgs', '1 kings', '1ki', 'i kings'],
    '2ki': ['2 kgs', '2 kings', '2ki', 'ii kings'],
    '1ch': ['1 chr', '1 chron', '1 chronicles', '1ch'],
    '2ch': ['2 chr', '2 chron', '2 chronicles', '2ch'],
    ezr: ['ezr', 'ezra'],
    neh: ['neh', 'ne'],
    est: ['est', 'esth'],
    job: ['job', 'jb'],
    psa: ['psalms', 'psalm', 'psa', 'ps', 'pss'],
    pro: ['proverbs', 'proverb', 'prov', 'pro', 'prv', 'pr'],
    ecc: ['ecclesiastes', 'eccles', 'ecc', 'eccl', 'qoh'],
    sng: ['song of solomon', 'song of songs', 'songs', 'song', 'sos', 'sng'],
    isa: ['isaiah', 'isa', 'is'],
    jer: ['jeremiah', 'jer', 'je'],
    lam: ['lamentations', 'lam', 'la'],
    ezk: ['ezekiel', 'ezek', 'ezk', 'eze'],
    dan: ['daniel', 'dan', 'da', 'dn'],
    hos: ['hosea', 'hos', 'ho'],
    jol: ['joel', 'jol', 'jl'],
    amo: ['amos', 'amo', 'am'],
    oba: ['obadiah', 'obad', 'oba', 'ob'],
    jon: ['jonah', 'jon'],
    mic: ['micah', 'mic'],
    nam: ['nahum', 'nah', 'nam', 'na'],
    hab: ['habakkuk', 'hab'],
    zep: ['zephaniah', 'zeph', 'zep'],
    hag: ['haggai', 'hag', 'hg'],
    zec: ['zechariah', 'zech', 'zec'],
    mal: ['malachi', 'mal'],
    mat: ['matthew', 'matt', 'mat', 'mt'],
    mrk: ['mark', 'mrk', 'mk'],
    luk: ['luke', 'luk', 'lk'],
    jhn: ['john', 'jhn', 'jn'],
    act: ['acts', 'act', 'ac'],
    rom: ['romans', 'rom', 'ro', 'rm'],
    '1co': ['1 corinthians', '1 cor', '1co', 'i cor', 'i corinthians'],
    '2co': ['2 corinthians', '2 cor', '2co', 'ii cor', 'ii corinthians'],
    gal: ['galatians', 'gal', 'ga'],
    eph: ['ephesians', 'eph'],
    php: ['philippians', 'phil', 'php'],
    col: ['colossians', 'col'],
    '1th': ['1 thessalonians', '1 thess', '1 thes', '1th'],
    '2th': ['2 thessalonians', '2 thess', '2 thes', '2th'],
    '1ti': ['1 timothy', '1 tim', '1ti'],
    '2ti': ['2 timothy', '2 tim', '2ti'],
    tit: ['titus', 'tit'],
    phm: ['philemon', 'phlm', 'phm'],
    heb: ['hebrews', 'heb'],
    jas: ['james', 'jas', 'jm'],
    '1pe': ['1 peter', '1 pet', '1pe', 'i pet', 'i peter'],
    '2pe': ['2 peter', '2 pet', '2pe', 'ii pet', 'ii peter'],
    '1jn': ['1 john', '1 jn', '1jn', 'i john'],
    '2jn': ['2 john', '2 jn', '2jn', 'ii john'],
    '3jn': ['3 john', '3 jn', '3jn', 'iii john'],
    jud: ['jude', 'jud'],
    rev: ['revelation', 'revelations', 'rev', 'rv'],
  };

  for (const b of BIBLE_BOOKS) {
    const set = new Set<string>([
      b.name.toLowerCase(),
      b.shortName.toLowerCase(),
      ...(extras[b.id] || []),
    ]);
    for (const alias of set) {
      entries.push({ alias, bookId: b.id });
    }
  }
  // Longest first so "1 john" matches before "john", "song of solomon" before "song"
  return entries.sort((a, b) => b.alias.length - a.alias.length);
})();

const ALIAS_MAP = new Map<string, string>(BOOK_ALIASES.map((e) => [e.alias.replace(/\s+/g, ' '), e.bookId]));

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const BOOK_PATTERN = BOOK_ALIASES.map((e) => escapeRegex(e.alias).replace(/ /g, '\\s+')).join('|');
const BIBLE_REF_REGEX = new RegExp(
  `\\b(${BOOK_PATTERN})\\.?\\s+(\\d{1,3})(?::(\\d{1,3})(?:\\s*[-–—]\\s*(\\d{1,3}))?)?\\b`,
  'gi',
);

/**
 * Splits plain message text into plain segments and clickable Bible reference links
 * (e.g., "Read John 3:1-6 and Psalm 23 today" -> clickable links to exact chapter/verses).
 */
export function parseBibleRefSegments(text: string): TextSegment[] {
  if (!text) return [];
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  BIBLE_REF_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = BIBLE_REF_REGEX.exec(text)) !== null) {
    const rawMatch = match[0];
    const rawBook = match[1].toLowerCase().replace(/\s+/g, ' ');
    const chapterNum = Number(match[2]);
    const verseStart = match[3] ? Number(match[3]) : undefined;
    const verseEnd = match[4] ? Number(match[4]) : undefined;

    const bookId = ALIAS_MAP.get(rawBook);
    const meta = bookId ? BIBLE_BOOK_MAP[bookId] : undefined;

    if (!meta || !Number.isFinite(chapterNum) || chapterNum < 1 || chapterNum > meta.chapters) {
      continue;
    }

    if (match.index > lastIndex) {
      segments.push({ kind: 'text', text: text.slice(lastIndex, match.index) });
    }

    segments.push({
      kind: 'ref',
      text: rawMatch,
      target: {
        bookId: meta.id,
        bookName: meta.name,
        chapter: chapterNum,
        verseStart: verseStart && verseStart > 0 ? verseStart : undefined,
        verseEnd: verseEnd && verseStart && verseEnd >= verseStart ? verseEnd : undefined,
        label: rawMatch,
      },
    });
    lastIndex = match.index + rawMatch.length;
  }

  if (lastIndex < text.length) {
    segments.push({ kind: 'text', text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ kind: 'text', text }];
}
