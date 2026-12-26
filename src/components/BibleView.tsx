import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  BookmarkCheck,
  Search,
  Copy,
  Check,
  Quote,
  RotateCcw,
  RotateCw,
  Trash2,
  Globe,
  Headphones,
  Upload,
  Sparkles,
  WifiOff,
  X,
  AlignCenter,
  SlidersHorizontal,
} from 'lucide-react';
import type { SavedQuote, UserPreferences } from '../types';
import { formatTime } from '../types';
import {
  BIBLE_BOOKS,
  BIBLE_BOOK_MAP,
  GROUP_COLORS,
  getAdjacentChapter,
  getDefaultChapterAudioUrl,
  loadBookData,
  type BibleBookData,
  type BibleGroup,
  type Testament,
} from '../lib/bibleCatalog';
import {
  HIGHLIGHT_SWATCHES,
  fetchBibleAudioMapFromCloud,
  loadBibleBookmarks,
  loadBibleHighlights,
  loadBibleLastPosition,
  loadLocalBibleAudioMap,
  parseBulkAudioImport,
  saveBibleAudioMapToCloud,
  saveBibleBookmarks,
  saveBibleHighlights,
  saveBibleLastPosition,
  type BibleAudioOverrideMap,
  type BibleBookmark,
  type BibleHighlight,
  type HighlightColor,
} from '../lib/bibleStore';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { ResourcesHubView } from './ResourcesHubView';
import type { BibleRefTarget } from '../lib/bibleRefParser';
import {
  getDefaultChapterTiming,
  resolveEffectiveDuration,
} from '../lib/bibleAudioSync';
import { buildPhraseSegments, findActivePhraseIndex } from '../lib/phraseHighlight';

interface BibleViewProps {
  prefs: UserPreferences;
  isOwner: boolean;
  onSaveQuote: (quote: Omit<SavedQuote, 'id' | 'savedAt'>) => void;
  onToast: (msg: string) => void;
  jumpTarget?: (BibleRefTarget & { token: number }) | null;
}

type BibleSubTab = 'read' | 'books' | 'search' | 'saved' | 'audio_links' | 'partners';

interface SearchHit {
  bookId: string;
  bookName: string;
  chapter: number;
  verse: number;
  text: string;
}

const SPEEDS = [0.75, 0.9, 1, 1.25, 1.5, 2];
const BIBLE_SYNC_STORAGE_KEY = 'righteous_living_bible_sync_v2';
const BIBLE_REAL_DUR_KEY = 'righteous_living_bible_real_dur_v1';

function loadIntroOffsets(): Record<string, number> {
  try {
    const raw = localStorage.getItem(BIBLE_SYNC_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 180) {
        clean[k] = Number(v.toFixed(1));
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveIntroOffsets(map: Record<string, number>): void {
  try {
    localStorage.setItem(BIBLE_SYNC_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

const OT_GROUPS: BibleGroup[] = ['Law', 'History', 'Poetry & Wisdom', 'Major Prophets', 'Minor Prophets'];
const NT_GROUPS: BibleGroup[] = ['Gospels', 'Church History', 'Pauline Epistles', 'General Epistles', 'Prophecy'];

export function BibleView({ prefs, isOwner, onSaveQuote, onToast, jumpTarget }: BibleViewProps) {
  const isOnline = useOnlineStatus();

  const initialPos = useMemo(() => loadBibleLastPosition(), []);
  const [subTab, setSubTab] = useState<BibleSubTab>('read');
  const [partnerStart, setPartnerStart] = useState<'grn' | 'dbs'>('grn');

  const [bookId, setBookId] = useState<string>(initialPos.bookId || 'gen');
  const [chapter, setChapter] = useState<number>(initialPos.chapter || 1);
  const [bookData, setBookData] = useState<BibleBookData | null>(null);
  const [loadingBook, setLoadingBook] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Bookmarks & highlights
  const [bookmarks, setBookmarks] = useState<Record<string, BibleBookmark>>(() => loadBibleBookmarks());
  const [highlights, setHighlights] = useState<Record<string, BibleHighlight>>(() => loadBibleHighlights());
  const [activeVerseAction, setActiveVerseAction] = useState<number | null>(null);
  const [copiedVerse, setCopiedVerse] = useState<number | null>(null);
  const [highlightFilter, setHighlightFilter] = useState<HighlightColor | 'all'>('all');

  // Books picker
  const [testament, setTestament] = useState<Testament>(BIBLE_BOOK_MAP[initialPos.bookId]?.testament || 'OT');
  const [expandedBookId, setExpandedBookId] = useState<string | null>(initialPos.bookId || 'gen');

  // Offline search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState<'current' | 'OT' | 'NT' | 'all'>('all');
  const [searching, setSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState(0);
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [searchDone, setSearchDone] = useState(false);

  // Chapter audio streaming state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const headingRef = useRef<HTMLElement | null>(null);
  const verseRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [audioMap, setAudioMap] = useState<BibleAudioOverrideMap>(() => loadLocalBibleAudioMap());
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [autoNext, setAutoNext] = useState(true);
  const [followVerse, setFollowVerse] = useState(true);
  const autoPlayAfterChapterChangeRef = useRef(false);

  // Per-chapter spoken intro / heading offset calibration + learned real VBR durations
  const [introOffsetMap, setIntroOffsetMap] = useState<Record<string, number>>(() => loadIntroOffsets());
  const [learnedDurationMap, setLearnedDurationMap] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(BIBLE_REAL_DUR_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > 5 && v < 7200) {
          clean[k] = Number(v.toFixed(2));
        }
      }
      return clean;
    } catch {
      return {};
    }
  });
  const [showSyncControls, setShowSyncControls] = useState(false);
  const autoSkippedDisclaimerKeyRef = useRef<string>('');

  // Temporary verse spotlight when jumping from a clickable Bible reference link
  const [linkedVerseRange, setLinkedVerseRange] = useState<{
    bookId: string;
    chapter: number;
    start: number;
    end: number;
  } | null>(null);
  const pendingScrollVerseRef = useRef<{ bookId: string; chapter: number; verse: number } | null>(null);

  // Owner bulk audio links importer state
  const [importText, setImportText] = useState('');
  const [templateUrl, setTemplateUrl] = useState('https://ebible.org/eng-webbe/mp3/eng-webbe_{CODE}_{CH}.mp3');
  const [importSaving, setImportSaving] = useState(false);
  const [importFeedback, setImportFeedback] = useState('');

  const bookMeta = BIBLE_BOOK_MAP[bookId] || BIBLE_BOOKS[0];
  const chapterVerses = useMemo(() => {
    if (!bookData || bookData.id !== bookId) return [];
    return bookData.chapters[chapter - 1] || [];
  }, [bookData, bookId, chapter]);

  const chapterKey = `${bookId}:${chapter}`;
  const customStreamUrl = audioMap[chapterKey];
  const isCustomStream = Boolean(customStreamUrl);
  const activeAudioUrl = customStreamUrl || getDefaultChapterAudioUrl(bookId, chapter);
  const defaultTiming = getDefaultChapterTiming(bookId, chapter, isCustomStream);
  const disclaimerEnd = defaultTiming.disclaimerEnd;
  const hasSavedIntroOffset = Object.prototype.hasOwnProperty.call(introOffsetMap, chapterKey);
  const rawIntroOffset = hasSavedIntroOffset ? introOffsetMap[chapterKey] : defaultTiming.verse1Start;
  const effectiveDuration = resolveEffectiveDuration(
    chapterKey,
    duration,
    currentTime,
    isCustomStream,
    learnedDurationMap[chapterKey],
  );
  const effectiveIntroOffset =
    effectiveDuration > 0
      ? hasSavedIntroOffset
        ? Math.max(0, Math.min(rawIntroOffset, Math.max(0, effectiveDuration - 1)))
        : Math.max(0, Math.min(rawIntroOffset, effectiveDuration * 0.3))
      : rawIntroOffset;

  // Fetch owner's cloud-published custom audio overrides once on mount (if online)
  useEffect(() => {
    let active = true;
    void fetchBibleAudioMapFromCloud()
      .then((map) => {
        if (active) setAudioMap(map);
      })
      .catch(() => {
        // Keep local cache safely on transient network failure
      });
    return () => {
      active = false;
    };
  }, []);

  // Load current book JSON offline
  useEffect(() => {
    let active = true;
    setLoadingBook(true);
    setLoadError('');
    setActiveVerseAction(null);
    loadBookData(bookId)
      .then((data) => {
        if (!active) return;
        setBookData(data);
        setLoadingBook(false);
        saveBibleLastPosition(bookId, chapter);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Could not load Scripture book.');
        setLoadingBook(false);
      });
    return () => {
      active = false;
    };
  }, [bookId]);

  useEffect(() => {
    saveBibleLastPosition(bookId, chapter);
    verseRefs.current = [];
    autoSkippedDisclaimerKeyRef.current = '';
    setActiveVerseAction(null);
    setCurrentTime(0);
    setDuration(0);
    setAudioError('');
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.load();
    }
    if (autoPlayAfterChapterChangeRef.current && audioRef.current) {
      autoPlayAfterChapterChangeRef.current = false;
      const el = audioRef.current;
      const skipTo = getDefaultChapterTiming(bookId, chapter, Boolean(audioMap[`${bookId}:${chapter}`])).disclaimerEnd;
      if (skipTo > 0) {
        autoSkippedDisclaimerKeyRef.current = `${bookId}:${chapter}`;
      }
      void el.play().then(() => {
        if (skipTo > 0 && el.currentTime < skipTo - 0.3) {
          try {
            el.currentTime = skipTo;
            setCurrentTime(skipTo);
          } catch {
            // Seek will apply once metadata finishes loading in onLoadedMetadata
          }
        }
        setIsPlaying(true);
      }).catch(() => {
        setIsPlaying(false);
        setAudioError('Could not start next chapter audio automatically.');
      });
    } else {
      setIsPlaying(false);
    }
  }, [bookId, chapter]);

  // Apply playback speed
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Silky 60fps requestAnimationFrame audio clock for smooth progress + verse spotlight
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }
    const tick = () => {
      if (audioRef.current) {
        setCurrentTime(audioRef.current.currentTime);
        if (Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
          setDuration(audioRef.current.duration);
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isPlaying]);

  // Character-weighted verse pacing using exact real audio duration (fixes eBible.org VBR 20% drift!)
  // and dedicated spoken chapter heading phase (-2) starting cleanly after disclaimer auto-skip
  const { activeVerseIdx, activeVersePct } = useMemo(() => {
    if (chapterVerses.length === 0 || (!isPlaying && currentTime <= 0.15)) {
      return { activeVerseIdx: -1, activeVersePct: 0 };
    }
    // Spoken chapter heading phase ("Genesis, chapter one") right before Verse 1
    if (effectiveIntroOffset > 0 && currentTime < effectiveIntroOffset) {
      const headingStart = disclaimerEnd > 0 && currentTime >= disclaimerEnd - 0.2 ? disclaimerEnd : 0;
      const headingSpan = Math.max(0.5, effectiveIntroOffset - headingStart);
      return {
        activeVerseIdx: -2,
        activeVersePct: Math.max(0, Math.min(100, ((currentTime - headingStart) / headingSpan) * 100)),
      };
    }
    if (!effectiveDuration || effectiveDuration <= 0) {
      return { activeVerseIdx: -1, activeVersePct: 0 };
    }
    const weights = chapterVerses.map((v) => Math.max(12, v.length));
    const totalW = weights.reduce((a, b) => a + b, 0);
    // Trim ~1.1s trailing studio silence at chapter end
    const effectiveEnd = Math.max(effectiveIntroOffset + 1, effectiveDuration - 1.1);
    const span = Math.max(1, effectiveEnd - effectiveIntroOffset);
    const effective = Math.max(0, Math.min(1, (currentTime - effectiveIntroOffset) / span));
    const target = effective * totalW;
    let acc = 0;
    for (let i = 0; i < weights.length; i++) {
      if (target <= acc + weights[i]) {
        return {
          activeVerseIdx: i,
          activeVersePct: Math.max(0, Math.min(100, ((target - acc) / weights[i]) * 100)),
        };
      }
      acc += weights[i];
    }
    return { activeVerseIdx: chapterVerses.length - 1, activeVersePct: 100 };
  }, [chapterVerses, currentTime, effectiveDuration, isPlaying, effectiveIntroOffset, disclaimerEnd]);

  // Auto-scroll smoothly to followed heading (-2) or active verse
  useEffect(() => {
    if (!followVerse || !isPlaying || subTab !== 'read') return;
    if (activeVerseIdx === -2) {
      headingRef.current?.scrollIntoView({
        behavior: prefs.animationsEnabled ? 'smooth' : 'auto',
        block: 'center',
      });
      return;
    }
    if (activeVerseIdx < 0) return;
    const el = verseRefs.current[activeVerseIdx];
    if (el) {
      el.scrollIntoView({ behavior: prefs.animationsEnabled ? 'smooth' : 'auto', block: 'center' });
    }
  }, [activeVerseIdx, followVerse, isPlaying, subTab, prefs.animationsEnabled]);

  const jumpTo = useCallback((targetBookId: string, targetChapter: number, keepAutoPlay = false) => {
    const meta = BIBLE_BOOK_MAP[targetBookId];
    if (!meta) return;
    const clampedCh = Math.max(1, Math.min(meta.chapters, targetChapter));
    autoPlayAfterChapterChangeRef.current = keepAutoPlay;
    setLinkedVerseRange(null);
    pendingScrollVerseRef.current = null;
    setBookId(targetBookId);
    setChapter(clampedCh);
    setTestament(meta.testament);
    setExpandedBookId(targetBookId);
    setSubTab('read');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Handle clickable Bible reference links (e.g. John 3:1-6 from Fellowship Chat)
  useEffect(() => {
    if (!jumpTarget) return;
    const meta = BIBLE_BOOK_MAP[jumpTarget.bookId];
    if (!meta) return;
    const clampedCh = Math.max(1, Math.min(meta.chapters, jumpTarget.chapter));
    autoPlayAfterChapterChangeRef.current = false;
    setBookId(jumpTarget.bookId);
    setChapter(clampedCh);
    setTestament(meta.testament);
    setExpandedBookId(jumpTarget.bookId);
    setSubTab('read');
    if (jumpTarget.verseStart && jumpTarget.verseStart > 0) {
      const start = jumpTarget.verseStart;
      const end = jumpTarget.verseEnd && jumpTarget.verseEnd >= start ? jumpTarget.verseEnd : start;
      setLinkedVerseRange({ bookId: jumpTarget.bookId, chapter: clampedCh, start, end });
      pendingScrollVerseRef.current = { bookId: jumpTarget.bookId, chapter: clampedCh, verse: start };
    } else {
      setLinkedVerseRange(null);
      pendingScrollVerseRef.current = null;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [jumpTarget?.token]);

  // Smoothly scroll to linked verse once target book JSON finishes loading
  useEffect(() => {
    const pending = pendingScrollVerseRef.current;
    if (!pending || loadingBook || !bookData || subTab !== 'read') return;
    if (pending.bookId !== bookId || pending.chapter !== chapter) return;
    const idx = Math.max(0, Math.min(chapterVerses.length - 1, pending.verse - 1));
    const timer = window.setTimeout(() => {
      const el = verseRefs.current[idx];
      if (el) {
        el.scrollIntoView({ behavior: prefs.animationsEnabled ? 'smooth' : 'auto', block: 'center' });
      }
      pendingScrollVerseRef.current = null;
    }, 120);
    return () => window.clearTimeout(timer);
  }, [loadingBook, bookData, bookId, chapter, chapterVerses.length, subTab, prefs.animationsEnabled]);

  const updateChapterIntroOffset = (nextOffset: number) => {
    const clamped = Number(Math.max(0, Math.min(180, nextOffset)).toFixed(1));
    setIntroOffsetMap((prev) => {
      const updated = { ...prev, [chapterKey]: clamped };
      saveIntroOffsets(updated);
      return updated;
    });
  };

  const handleSyncVerseOneNow = () => {
    const liveTime = audioRef.current ? audioRef.current.currentTime : currentTime;
    const snapped = Number(Math.max(0, Math.min(180, liveTime)).toFixed(1));
    updateChapterIntroOffset(snapped);
    const shown = Math.max(0, snapped - disclaimerEnd);
    onToast(`Locked Verse 1 start at ${formatTime(shown)} for ${bookMeta.name} ${chapter}.`);
  };

  const handleResetIntroOffset = () => {
    setIntroOffsetMap((prev) => {
      const updated = { ...prev };
      delete updated[chapterKey];
      saveIntroOffsets(updated);
      return updated;
    });
    const shown = Math.max(0, defaultTiming.verse1Start - disclaimerEnd);
    onToast(`Reset heading timing for ${bookMeta.name} ${chapter} to ${shown.toFixed(1)}s.`);
  };

  const handleTogglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
      return;
    }
    if (!isOnline) {
      setAudioError('You are offline. The complete 66-book text remains available offline — connect to stream chapter audio.');
      return;
    }
    setAudioError('');
    setAudioLoading(true);
    try {
      // Automatically skip right past the public-domain disclaimer straight to the spoken chapter heading!
      if (disclaimerEnd > 0 && autoSkippedDisclaimerKeyRef.current !== chapterKey && el.currentTime < disclaimerEnd - 0.5) {
        autoSkippedDisclaimerKeyRef.current = chapterKey;
        try {
          el.currentTime = disclaimerEnd;
          setCurrentTime(disclaimerEnd);
        } catch {
          // Applied again in onLoadedMetadata once stream metadata arrives
        }
      }
      await el.play();
      if (disclaimerEnd > 0 && el.currentTime < disclaimerEnd - 0.5) {
        try {
          el.currentTime = disclaimerEnd;
          setCurrentTime(disclaimerEnd);
        } catch {
          // Ignore seek rejection on slow startup
        }
      }
      setIsPlaying(true);
    } catch {
      setAudioError('Could not stream this chapter right now. Check your internet connection or update the link in Owner Audio Links.');
    } finally {
      setAudioLoading(false);
    }
  };

  const handleSeek = (sec: number) => {
    const el = audioRef.current;
    if (!el) return;
    const maxD = effectiveDuration || el.duration || 0;
    const clamped = Math.max(0, maxD > 0 ? Math.min(maxD, sec) : sec);
    el.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const handleAudioEnded = () => {
    // Remember the exact real playback end duration so future listens are 100% exact
    const realEnd = audioRef.current?.currentTime || 0;
    if (realEnd > 10) {
      setLearnedDurationMap((prev) => {
        const next = { ...prev, [chapterKey]: Number(realEnd.toFixed(2)) };
        try {
          localStorage.setItem(BIBLE_REAL_DUR_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota issues
        }
        return next;
      });
    }
    setIsPlaying(false);
    if (autoNext) {
      const next = getAdjacentChapter(bookId, chapter, 1);
      if (next) {
        onToast(`Advancing to ${BIBLE_BOOK_MAP[next.bookId].name} ${next.chapter}...`);
        jumpTo(next.bookId, next.chapter, true);
      }
    }
  };

  const toggleBookmarkVerse = (verseNum: number, text: string) => {
    const key = `${bookId}:${chapter}:${verseNum}`;
    setBookmarks((prev) => {
      const next = { ...prev };
      if (next[key]) {
        delete next[key];
        onToast(`Removed bookmark for ${bookMeta.name} ${chapter}:${verseNum}`);
      } else {
        next[key] = {
          key,
          bookId,
          bookName: bookMeta.name,
          chapter,
          verse: verseNum,
          text,
          savedAt: new Date().toISOString(),
        };
        onToast(`Bookmarked ${bookMeta.name} ${chapter}:${verseNum}`);
      }
      saveBibleBookmarks(next);
      return next;
    });
  };

  const setVerseHighlight = (verseNum: number, text: string, color: HighlightColor | null) => {
    const key = `${bookId}:${chapter}:${verseNum}`;
    setHighlights((prev) => {
      const next = { ...prev };
      if (!color || next[key]?.color === color) {
        delete next[key];
        onToast('Highlight cleared.');
      } else {
        next[key] = {
          key,
          bookId,
          bookName: bookMeta.name,
          chapter,
          verse: verseNum,
          text,
          color,
          savedAt: new Date().toISOString(),
        };
      }
      saveBibleHighlights(next);
      return next;
    });
  };

  const handleCopyVerse = async (verseNum: number, text: string) => {
    try {
      await navigator.clipboard.writeText(`${text} — ${bookMeta.name} ${chapter}:${verseNum} (WEB)`);
      setCopiedVerse(verseNum);
      setTimeout(() => setCopiedVerse(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  // Full 66-book offline search
  const runOfflineSearch = async () => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) {
      onToast('Enter at least 2 letters to search Scripture.');
      return;
    }
    setSearching(true);
    setSearchDone(false);
    setSearchResults([]);
    setSearchProgress(0);

    const targets =
      searchScope === 'current'
        ? [bookMeta]
        : searchScope === 'OT'
          ? BIBLE_BOOKS.filter((b) => b.testament === 'OT')
          : searchScope === 'NT'
            ? BIBLE_BOOKS.filter((b) => b.testament === 'NT')
            : BIBLE_BOOKS;

    const hits: SearchHit[] = [];
    const maxHits = 120;

    for (let i = 0; i < targets.length; i++) {
      const b = targets[i];
      try {
        const data = await loadBookData(b.id);
        for (let ci = 0; ci < data.chapters.length; ci++) {
          const verses = data.chapters[ci];
          for (let vi = 0; vi < verses.length; vi++) {
            const text = verses[vi];
            if (text && text.toLowerCase().includes(q)) {
              hits.push({
                bookId: b.id,
                bookName: b.name,
                chapter: ci + 1,
                verse: vi + 1,
                text,
              });
              if (hits.length >= maxHits) break;
            }
          }
          if (hits.length >= maxHits) break;
        }
      } catch {
        // Skip unreadable book gracefully
      }
      setSearchProgress(Math.round(((i + 1) / targets.length) * 100));
      if (hits.length >= maxHits) break;
    }

    setSearchResults(hits);
    setSearching(false);
    setSearchDone(true);
  };

  // Owner bulk audio links save
  const handleBulkImportSave = async () => {
    if (!isOwner) return;
    setImportFeedback('');
    const parsed = parseBulkAudioImport(importText);
    if (parsed.validCount === 0) {
      setImportFeedback(parsed.errors[0] || 'No valid chapter audio links found to import.');
      return;
    }
    setImportSaving(true);
    try {
      const merged: BibleAudioOverrideMap = { ...audioMap, ...parsed.entries };
      await saveBibleAudioMapToCloud(merged);
      setAudioMap(merged);
      setImportText('');
      setImportFeedback(
        `Published ${parsed.validCount} chapter link${parsed.validCount === 1 ? '' : 's'} to all users${
          parsed.skippedCount > 0 ? ` (${parsed.skippedCount} skipped)` : ''
        }.`,
      );
      onToast(`Synced ${parsed.validCount} Bible audio links.`);
    } catch (err) {
      setImportFeedback(err instanceof Error ? err.message : 'Could not publish audio links.');
    } finally {
      setImportSaving(false);
    }
  };

  const handleGenerateTemplateImport = () => {
    const cleanTpl = templateUrl.trim();
    if (!/^https?:\/\//i.test(cleanTpl)) {
      setImportFeedback('Template URL must start with https:// or http://');
      return;
    }
    const lines: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (let c = 1; c <= b.chapters; c++) {
        const chPad = String(c).padStart(b.padDigits, '0');
        const ch2 = String(c).padStart(2, '0');
        const ch3 = String(c).padStart(3, '0');
        const url = cleanTpl
          .replace(/\{CODE\}/g, b.audioCode)
          .replace(/\{BOOK\}/g, b.shortName.toUpperCase())
          .replace(/\{ID\}/g, b.id.toUpperCase())
          .replace(/\{CH\}/g, chPad)
          .replace(/\{CH2\}/g, ch2)
          .replace(/\{CH3\}/g, ch3)
          .replace(/\{C\}/g, String(c));
        lines.push(`${b.id},${c},${url}`);
      }
    }
    setImportText(lines.join('\n'));
    setImportFeedback(`Generated ${lines.length} chapter URLs. Review and tap Publish to All Users.`);
  };

  const handleResetAudioOverrides = async () => {
    if (!isOwner) return;
    setImportSaving(true);
    try {
      await saveBibleAudioMapToCloud({});
      setAudioMap({});
      setImportFeedback('Cleared custom overrides. App is back on the verified public-domain eBible.org WEB audio stream.');
      onToast('Reverted to default WEB audio.');
    } catch (err) {
      setImportFeedback(err instanceof Error ? err.message : 'Could not reset overrides.');
    } finally {
      setImportSaving(false);
    }
  };

  const prevChap = getAdjacentChapter(bookId, chapter, -1);
  const nextChap = getAdjacentChapter(bookId, chapter, 1);

  const readingFontClass = prefs.fontFamily === 'serif' ? 'font-reading-serif' : 'font-reading-sans';
  const readingSizeClass =
    prefs.fontSize === 'sm'
      ? 'text-[16px] leading-[1.82]'
      : prefs.fontSize === 'lg'
        ? 'text-[20.5px] leading-[1.9]'
        : prefs.fontSize === 'xl'
          ? 'text-[23.5px] leading-[1.88]'
          : 'text-[18px] leading-[1.86]';

  const groupMeta = GROUP_COLORS[bookMeta.group];
  const displayStartSec = disclaimerEnd > 0 && currentTime >= disclaimerEnd - 0.5 ? currentTime - disclaimerEnd : currentTime;
  const displayTotalSec = disclaimerEnd > 0 ? Math.max(1, effectiveDuration - disclaimerEnd) : Math.max(1, effectiveDuration);
  const progressPct =
    effectiveDuration > 0
      ? Math.max(0, Math.min(100, (displayStartSec / displayTotalSec) * 100))
      : 0;

  const bookmarkList = useMemo(
    () => Object.values(bookmarks).sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1)),
    [bookmarks],
  );
  const highlightList = useMemo(() => {
    const all = Object.values(highlights).sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
    return highlightFilter === 'all' ? all : all.filter((h) => h.color === highlightFilter);
  }, [highlights, highlightFilter]);

  if (subTab === 'partners') {
    return (
      <ResourcesHubView
        initialPartner={partnerStart}
        onBack={() => setSubTab('read')}
      />
    );
  }

  return (
    <div className="space-y-6 pb-20">
      {/* Hidden audio streamer for current chapter only */}
      <audio
        ref={audioRef}
        src={activeAudioUrl}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onWaiting={() => setAudioLoading(true)}
        onCanPlay={() => setAudioLoading(false)}
        onLoadedMetadata={() => {
          const el = audioRef.current;
          if (!el) return;
          if (Number.isFinite(el.duration)) {
            setDuration(el.duration);
          }
          if (disclaimerEnd > 0 && autoSkippedDisclaimerKeyRef.current === chapterKey && el.currentTime < disclaimerEnd - 0.5) {
            try {
              el.currentTime = disclaimerEnd;
              setCurrentTime(disclaimerEnd);
            } catch {
              // Ignore seek timing edge case
            }
          }
        }}
        onEnded={handleAudioEnded}
        onError={() => {
          setAudioLoading(false);
          setIsPlaying(false);
          setAudioError('Audio stream unavailable for this chapter. Check your internet connection or try another chapter.');
        }}
      />

      {/* Bible Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            World English Bible · Public Domain · All 66 Books Offline
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Holy Bible
          </h1>
        </div>

        {/* Partner Links (GRN & DBS) */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setPartnerStart('grn');
              setSubTab('partners');
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-4 py-2 text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            <Globe className="h-3.5 w-3.5" />
            GRN Audio
          </button>
          <button
            type="button"
            onClick={() => {
              setPartnerStart('dbs');
              setSubTab('partners');
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap"
          >
            <Headphones className="h-3.5 w-3.5" />
            DBS Resources
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-xl w-fit max-w-full overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'read', label: 'Read' },
            { id: 'books', label: '66 Books' },
            { id: 'search', label: 'Search' },
            { id: 'saved', label: `Saved (${bookmarkList.length + Object.keys(highlights).length})` },
            ...(isOwner ? [{ id: 'audio_links', label: 'Audio Links' }] : []),
          ] as { id: BibleSubTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              subTab === tab.id
                ? 'bg-white dark:bg-[#1c212b] text-[#1f1f1f] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#1f1f1f] dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* READ TAB */}
      {subTab === 'read' && (
        <div className="space-y-5">
          {/* Chapter Selector & Audio Streaming Dock */}
          <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  disabled={!prevChap}
                  onClick={() => prevChap && jumpTo(prevChap.bookId, prevChap.chapter)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 transition-colors shrink-0"
                  aria-label="Previous chapter"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTestament(bookMeta.testament);
                    setExpandedBookId(bookMeta.id);
                    setSubTab('books');
                  }}
                  className="text-left min-w-0 group px-1"
                >
                  <p className="text-[11px] font-medium flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: groupMeta.dot }}
                      aria-hidden="true"
                    />
                    <span>{bookMeta.group} · {bookMeta.testament === 'OT' ? 'Old Testament' : 'New Testament'}</span>
                  </p>
                  <h2 className="font-display text-lg sm:text-xl font-semibold group-hover:text-[var(--accent)] transition-colors truncate">
                    {bookMeta.name} {chapter}
                  </h2>
                </button>
                <button
                  type="button"
                  disabled={!nextChap}
                  onClick={() => nextChap && jumpTo(nextChap.bookId, nextChap.chapter)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 transition-colors shrink-0"
                  aria-label="Next chapter"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFollowVerse((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    followVerse
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                  title="Softly highlight reading pace while streaming"
                >
                  <AlignCenter className="h-3.5 w-3.5" />
                  Follow
                </button>
                <button
                  type="button"
                  onClick={() => setAutoNext((a) => !a)}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    autoNext
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Auto-next
                </button>
              </div>
            </div>

            {/* Online Chapter-by-Chapter Audio Stream Strip */}
            <div className="rounded-2xl bg-[var(--surface-tint)] p-3.5 sm:p-4 space-y-2.5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleTogglePlay()}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm hover:bg-[var(--accent-hover)] active:scale-95 transition-all shrink-0"
                  aria-label={isPlaying ? 'Pause chapter audio' : 'Play chapter audio'}
                >
                  {isPlaying ? (
                    <Pause className="h-4.5 w-4.5 fill-current" />
                  ) : (
                    <Play className="h-4.5 w-4.5 fill-current ml-0.5" />
                  )}
                </button>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="truncate font-medium">
                      {audioLoading
                        ? 'Buffering chapter stream...'
                        : isPlaying
                          ? `Streaming ${bookMeta.name} ${chapter}`
                          : customStreamUrl
                            ? 'Stream ready · Owner audio link'
                            : 'Stream ready · eBible.org WEB (Public Domain)'}
                    </span>
                    <span className="font-mono tabular-nums shrink-0 text-slate-500 dark:text-slate-400">
                      {formatTime(Math.max(0, displayStartSec))} / {formatTime(effectiveDuration > 0 ? displayTotalSec : 0)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={disclaimerEnd > 0 ? disclaimerEnd : 0}
                    max={Math.max(disclaimerEnd + 1, effectiveDuration || 1)}
                    step={0.1}
                    value={Math.max(disclaimerEnd > 0 ? disclaimerEnd : 0, Math.min(currentTime, Math.max(disclaimerEnd + 1, effectiveDuration || 1)))}
                    onChange={(e) => handleSeek(Number(e.target.value))}
                    className="md-slider w-full"
                    style={{
                      background: `linear-gradient(to right, var(--accent) ${progressPct}%, rgba(120,130,145,0.28) ${progressPct}%)`,
                    }}
                    aria-label="Chapter audio seek"
                  />
                </div>

                <div className="hidden sm:flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSeek(currentTime - 15)}
                    className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
                    aria-label="Back 15 seconds"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSeek(currentTime + 15)}
                    className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
                    aria-label="Forward 15 seconds"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const idx = SPEEDS.indexOf(playbackRate);
                    setPlaybackRate(SPEEDS[(idx + 1) % SPEEDS.length]);
                  }}
                  className="h-9 min-w-[44px] rounded-full px-2 text-xs font-semibold tabular-nums hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
                  title="Playback speed"
                >
                  {playbackRate}x
                </button>
              </div>

              {!isOnline && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                  <WifiOff className="h-3.5 w-3.5 shrink-0" />
                  Offline — all 66 books remain readable and searchable; streaming resumes when online.
                </p>
              )}

              {/* Compact intro & Verse 1 alignment bar */}
              <div className="pt-2 border-t border-black/5 dark:border-white/5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSyncVerseOneNow}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-2.5 py-1 text-[11px] font-semibold hover:opacity-90 active:scale-95 transition-all"
                    title="Tap right when the reader starts Verse 1"
                  >
                    Sync v1
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSyncControls((s) => !s)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      showSyncControls
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'bg-black/5 dark:bg-white/10 text-slate-600 dark:text-slate-300 hover:bg-black/10 dark:hover:bg-white/15'
                    }`}
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    Heading: {Math.max(0, effectiveIntroOffset - disclaimerEnd).toFixed(1)}s{hasSavedIntroOffset ? ' · saved' : ''}
                  </button>
                  {activeVerseIdx === -2 && (
                    <button
                      type="button"
                      onClick={() => handleSeek(effectiveIntroOffset)}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                    >
                      Skip heading
                    </button>
                  )}
                </div>
                {activeVerseIdx === -2 && (
                  <span className="text-[11px] text-[var(--accent-soft-fg)] font-medium">
                    Chapter heading · Verse 1 at {Math.max(0, effectiveIntroOffset - disclaimerEnd).toFixed(1)}s
                  </span>
                )}
              </div>

              {showSyncControls && (
                <div className="rounded-xl bg-white/75 dark:bg-black/25 px-3 py-2.5 space-y-2 text-[11px]">
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    {disclaimerEnd > 0
                      ? 'The remote recording’s disclaimer is skipped automatically so playback begins straight on the chapter heading.'
                      : 'This chapter starts directly on the spoken chapter heading.'}{' '}
                    Tap <strong>Sync v1</strong> if you ever want to fine-tune Verse 1 for {bookMeta.name} {chapter}.
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[-2, -0.5, 0.5, 2].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => updateChapterIntroOffset(effectiveIntroOffset + delta)}
                        className="rounded-full bg-slate-200/80 dark:bg-slate-700/80 hover:bg-slate-300 dark:hover:bg-slate-600 px-2.5 py-1 font-medium tabular-nums transition-colors"
                      >
                        {delta > 0 ? `+${delta}s` : `${delta}s`}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleSeek(effectiveIntroOffset)}
                      className="rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-2.5 py-1 font-medium hover:opacity-90"
                    >
                      Jump to v1
                    </button>
                    {hasSavedIntroOffset && (
                      <button
                        type="button"
                        onClick={handleResetIntroOffset}
                        className="rounded-full px-2.5 py-1 text-slate-500 hover:text-red-500 transition-colors"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              )}

              {audioError && (
                <p className="text-[11px] text-red-600 dark:text-red-400">{audioError}</p>
              )}
            </div>
          </section>

          {/* Scripture Text Surface */}
          <article className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 px-5 sm:px-10 py-7 sm:py-10">
            {loadingBook ? (
              <p className="text-sm text-slate-500 text-center py-12">Loading {bookMeta.name}...</p>
            ) : loadError ? (
              <p className="text-sm text-red-600 dark:text-red-400 text-center py-12">{loadError}</p>
            ) : (
              <div className="max-w-3xl mx-auto space-y-1.5">
                <header
                  ref={headingRef}
                  className={`mb-6 rounded-2xl transition-all duration-300 ${
                    followVerse && activeVerseIdx === -2
                      ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent-ring)] px-4 py-3.5'
                      : 'pb-4 border-b border-slate-100 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <h3
                      className={`font-display text-2xl sm:text-3xl font-semibold tracking-tight transition-colors ${
                        followVerse && activeVerseIdx === -2 ? 'text-[var(--accent-soft-fg)]' : ''
                      }`}
                    >
                      {bookMeta.name} {chapter}
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {chapterVerses.filter((v) => v.trim()).length} verses · WEB
                    </span>
                  </div>
                  {followVerse && activeVerseIdx === -2 && (
                    <div className="mt-2.5 space-y-1.5">
                      <div className="h-1 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--accent)] transition-all duration-100"
                          style={{ width: `${activeVersePct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--accent-soft-fg)]">
                        <span>Reading chapter heading...</span>
                        <span className="tabular-nums font-medium">
                          v1 at {formatTime(Math.max(0, effectiveIntroOffset - disclaimerEnd))}
                        </span>
                      </div>
                    </div>
                  )}
                </header>

                {chapterVerses.map((text, idx) => {
                  const verseNum = idx + 1;
                  if (!text || !text.trim()) {
                    return (
                      <p
                        key={verseNum}
                        className="text-xs italic text-slate-400 dark:text-slate-500 px-3 py-1"
                      >
                        [{verseNum} — Footnoted in the World English Bible public-domain text.]
                      </p>
                    );
                  }
                  const vKey = `${bookId}:${chapter}:${verseNum}`;
                  const hl = highlights[vKey];
                  const hlSwatch = hl ? HIGHLIGHT_SWATCHES.find((s) => s.id === hl.color) : null;
                  const isBookmarked = Boolean(bookmarks[vKey]);
                  const isFollowed = followVerse && activeVerseIdx === idx && (isPlaying || currentTime > 0.15);
                  const isLinked = Boolean(
                    linkedVerseRange &&
                      linkedVerseRange.bookId === bookId &&
                      linkedVerseRange.chapter === chapter &&
                      verseNum >= linkedVerseRange.start &&
                      verseNum <= linkedVerseRange.end,
                  );
                  const isSelected = activeVerseAction === verseNum;

                  const phrases = isFollowed ? buildPhraseSegments(text) : [];
                  const activePhraseIdx = isFollowed ? findActivePhraseIndex(phrases, activeVersePct) : -1;

                  return (
                    <div
                      key={verseNum}
                      ref={(el) => {
                        verseRefs.current[idx] = el;
                      }}
                      className={`rounded-2xl transition-all duration-300 ${
                        hlSwatch
                          ? `${hlSwatch.bgClass} ${isLinked ? 'ring-2 ring-[var(--accent)]' : ''}`
                          : isFollowed
                            ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent-ring)]'
                            : isLinked
                              ? 'bg-[var(--accent-soft)]/70 ring-2 ring-[var(--accent)]'
                              : isSelected
                                ? 'bg-slate-50 dark:bg-white/[0.04]'
                                : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.025]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveVerseAction(isSelected ? null : verseNum)}
                        className={`w-full text-left px-3.5 sm:px-4 py-2 ${readingFontClass} ${readingSizeClass}`}
                      >
                        <sup
                          className={`mr-2 text-[11px] font-sans font-semibold tabular-nums ${
                            isFollowed ? 'text-[var(--accent)]' : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {verseNum}
                        </sup>
                        {isFollowed ? (
                          phrases.length <= 1 ? (
                            <span className="text-[var(--accent-soft-fg)] font-medium">{text}</span>
                          ) : (
                            <span>
                              {phrases.map((phrase, pi) => {
                                const isCurrentPhrase = pi === activePhraseIdx;
                                const isSpoken = pi < activePhraseIdx;
                                return (
                                  <span
                                    key={pi}
                                    className={`transition-colors duration-300 ${
                                      isCurrentPhrase
                                        ? 'text-[var(--accent-soft-fg)] font-semibold underline decoration-[var(--accent)] decoration-2 underline-offset-4 bg-[var(--accent)]/10 rounded px-0.5 [box-decoration-break:clone]'
                                        : isSpoken
                                          ? 'text-[#111827] dark:text-white'
                                          : 'text-slate-600/80 dark:text-slate-300/75'
                                    }`}
                                  >
                                    {phrase.text}
                                    {pi < phrases.length - 1 ? ' ' : ''}
                                  </span>
                                );
                              })}
                            </span>
                          )
                        ) : (
                          <span className="text-[#1f1f1f] dark:text-[#e6e8ec]">{text}</span>
                        )}
                        {isBookmarked && (
                          <BookmarkCheck
                            className="inline h-3.5 w-3.5 ml-1.5 -mt-0.5 text-[var(--accent)]"
                            aria-label="Bookmarked"
                          />
                        )}
                      </button>

                      {/* Inline Verse Action Strip */}
                      {isSelected && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-3 pt-1 border-t border-black/5 dark:border-white/5">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-slate-500 mr-1">Highlight:</span>
                            {HIGHLIGHT_SWATCHES.map((sw) => (
                              <button
                                key={sw.id}
                                type="button"
                                onClick={() => setVerseHighlight(verseNum, text, sw.id)}
                                title={sw.label}
                                aria-label={`Highlight ${sw.label}`}
                                className={`h-6 w-6 rounded-full transition-transform hover:scale-110 ${
                                  hl?.color === sw.id ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white' : ''
                                }`}
                                style={{ backgroundColor: sw.swatch }}
                              />
                            ))}
                            {hl && (
                              <button
                                type="button"
                                onClick={() => setVerseHighlight(verseNum, text, null)}
                                className="ml-1 text-[11px] text-slate-500 hover:text-red-500"
                              >
                                Clear
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => toggleBookmarkVerse(verseNum, text)}
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10"
                            >
                              {isBookmarked ? (
                                <BookmarkCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                              ) : (
                                <Bookmark className="h-3.5 w-3.5" />
                              )}
                              {isBookmarked ? 'Saved' : 'Bookmark'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onSaveQuote({
                                  text,
                                  label: `${bookMeta.name} ${chapter}:${verseNum}`,
                                  sourceTitle: 'World English Bible',
                                  scriptureRef: `${bookMeta.name} ${chapter}:${verseNum}`,
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10"
                            >
                              <Quote className="h-3.5 w-3.5" />
                              Quote
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCopyVerse(verseNum, text)}
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10"
                            >
                              {copiedVerse === verseNum ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              {copiedVerse === verseNum ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Chapter Navigation Footer */}
                <div className="pt-8 mt-6 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={!prevChap}
                    onClick={() => prevChap && jumpTo(prevChap.bookId, prevChap.chapter)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 px-4 py-2.5 text-xs sm:text-sm font-medium transition-colors"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    {prevChap ? `${BIBLE_BOOK_MAP[prevChap.bookId].shortName} ${prevChap.chapter}` : 'Start'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubTab('books')}
                    className="text-xs font-medium text-[var(--accent)] hover:underline"
                  >
                    All 66 Books
                  </button>
                  <button
                    type="button"
                    disabled={!nextChap}
                    onClick={() => nextChap && jumpTo(nextChap.bookId, nextChap.chapter)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-35 px-4 py-2.5 text-xs sm:text-sm font-medium transition-colors"
                  >
                    {nextChap ? `${BIBLE_BOOK_MAP[nextChap.bookId].shortName} ${nextChap.chapter}` : 'End'}
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </article>
        </div>
      )}

      {/* 66 BOOKS TAB (Color-coded literary divisions) */}
      {subTab === 'books' && (
        <div className="space-y-5">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-xl w-fit">
            <button
              type="button"
              onClick={() => setTestament('OT')}
              className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors ${
                testament === 'OT' ? 'bg-white dark:bg-[#1c212b] shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Old Testament (39)
            </button>
            <button
              type="button"
              onClick={() => setTestament('NT')}
              className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors ${
                testament === 'NT' ? 'bg-white dark:bg-[#1c212b] shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              New Testament (27)
            </button>
          </div>

          <div className="space-y-6">
            {(testament === 'OT' ? OT_GROUPS : NT_GROUPS).map((group) => {
              const books = BIBLE_BOOKS.filter((b) => b.testament === testament && b.group === group);
              const palette = GROUP_COLORS[group];
              return (
                <section key={group} className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: palette.dot }}
                      aria-hidden="true"
                    />
                    <h2 className="font-display text-sm font-semibold">{group}</h2>
                    <span className="text-xs text-slate-400 tabular-nums">({books.length})</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {books.map((b) => {
                      const isExpanded = expandedBookId === b.id;
                      const isCurrent = bookId === b.id;
                      return (
                        <div
                          key={b.id}
                          className={`rounded-2xl border transition-colors ${
                            isCurrent
                              ? `border-[var(--accent)] ${palette.tintLight} ${palette.tintDark}`
                              : 'border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#1a1d24]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setExpandedBookId(isExpanded ? null : b.id)}
                            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left"
                          >
                            <span className="font-medium text-sm truncate">{b.name}</span>
                            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                              {b.chapters} ch
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="px-3.5 pb-3.5 pt-1 border-t border-black/5 dark:border-white/5 grid grid-cols-6 sm:grid-cols-7 gap-1.5 max-h-60 overflow-y-auto">
                              {Array.from({ length: b.chapters }, (_, i) => i + 1).map((c) => {
                                const active = bookId === b.id && chapter === c;
                                return (
                                  <button
                                    key={c}
                                    type="button"
                                    onClick={() => jumpTo(b.id, c)}
                                    className={`h-8 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                                      active
                                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                        : 'bg-slate-100/90 dark:bg-slate-800/90 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-soft-fg)]'
                                    }`}
                                  >
                                    {c}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* OFFLINE SEARCH TAB */}
      {subTab === 'search' && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runOfflineSearch();
            }}
            className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 p-5 sm:p-6 space-y-4"
          >
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search words or phrases offline (e.g. peace, shepherd, love)..."
                className="w-full rounded-full bg-slate-50 dark:bg-[#14171d] border border-slate-200 dark:border-slate-700 pl-10 pr-4 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                {(
                  [
                    { id: 'all', label: 'All 66 Books' },
                    { id: 'OT', label: 'Old T.' },
                    { id: 'NT', label: 'New T.' },
                    { id: 'current', label: bookMeta.shortName },
                  ] as const
                ).map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setSearchScope(sc.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      searchScope === sc.id
                        ? 'bg-white dark:bg-[#1c212b] shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={searching}
                className="rounded-full bg-[var(--accent)] px-5 py-2 text-xs sm:text-sm font-medium text-[var(--accent-fg)] disabled:opacity-50 hover:bg-[var(--accent-hover)] transition-colors"
              >
                {searching ? `Searching ${searchProgress}%...` : 'Search Bible'}
              </button>
            </div>
          </form>

          {searchDone && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums px-1">
                {searchResults.length === 0
                  ? `No verses matched "${searchQuery}".`
                  : `Showing ${searchResults.length}${searchResults.length >= 120 ? '+' : ''} matching verses (works 100% offline)`}
              </p>

              {searchResults.length > 0 && (
                <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                  {searchResults.map((hit) => (
                    <button
                      key={`${hit.bookId}:${hit.chapter}:${hit.verse}`}
                      type="button"
                      onClick={() => jumpTo(hit.bookId, hit.chapter)}
                      className="w-full text-left px-5 py-4 hover:bg-slate-50/70 dark:hover:bg-white/[0.025] transition-colors"
                    >
                      <p className="text-xs font-semibold text-[var(--accent)]">
                        {hit.bookName} {hit.chapter}:{hit.verse}
                      </p>
                      <p className={`mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300 ${readingFontClass}`}>
                        {hit.text}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SAVED BOOKMARKS & HIGHLIGHTS TAB */}
      {subTab === 'saved' && (
        <div className="space-y-6">
          {/* Bookmarks */}
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold">
              Bookmarks ({bookmarkList.length})
            </h2>
            {bookmarkList.length > 0 ? (
              <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 divide-y divide-slate-100 dark:divide-slate-800">
                {bookmarkList.map((bm) => (
                  <div key={bm.key} className="p-4 sm:p-5 flex items-start justify-between gap-4">
                    <button
                      type="button"
                      onClick={() => jumpTo(bm.bookId, bm.chapter)}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-xs font-semibold text-[var(--accent)]">
                        {bm.bookName} {bm.chapter}:{bm.verse}
                      </p>
                      <p className={`mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300 ${readingFontClass}`}>
                        {bm.text}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBookmarks((prev) => {
                          const next = { ...prev };
                          delete next[bm.key];
                          saveBibleBookmarks(next);
                          return next;
                        });
                      }}
                      className="p-2 text-slate-400 hover:text-red-500 transition-colors shrink-0"
                      aria-label="Remove bookmark"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center">
                Tap any verse while reading to bookmark it here.
              </p>
            )}
          </section>

          {/* Highlights */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">
                Highlights ({highlightList.length})
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setHighlightFilter('all')}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                    highlightFilter === 'all'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  All
                </button>
                {HIGHLIGHT_SWATCHES.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => setHighlightFilter(sw.id)}
                    title={sw.label}
                    className={`h-6 w-6 rounded-full transition-transform ${
                      highlightFilter === sw.id ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-110' : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: sw.swatch }}
                  />
                ))}
              </div>
            </div>

            {highlightList.length > 0 ? (
              <div className="space-y-2.5">
                {highlightList.map((hl) => {
                  const sw = HIGHLIGHT_SWATCHES.find((s) => s.id === hl.color);
                  return (
                    <div
                      key={hl.key}
                      className={`rounded-2xl p-4 flex items-start justify-between gap-4 border border-black/5 dark:border-white/5 ${sw?.bgClass || ''}`}
                    >
                      <button
                        type="button"
                        onClick={() => jumpTo(hl.bookId, hl.chapter)}
                        className="text-left min-w-0 flex-1"
                      >
                        <p className="text-xs font-semibold text-[#1f1f1f] dark:text-white">
                          {hl.bookName} {hl.chapter}:{hl.verse} · {sw?.label}
                        </p>
                        <p className={`mt-1 text-sm leading-relaxed text-[#1f1f1f] dark:text-[#e6e8ec] ${readingFontClass}`}>
                          {hl.text}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHighlights((prev) => {
                            const next = { ...prev };
                            delete next[hl.key];
                            saveBibleHighlights(next);
                            return next;
                          });
                        }}
                        className="p-2 text-slate-500 hover:text-red-500 transition-colors shrink-0"
                        aria-label="Remove highlight"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-slate-500 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center">
                Tap any verse and choose Gold, Sage, Sky, or Rose to highlight it.
              </p>
            )}
          </section>
        </div>
      )}

      {/* OWNER-ONLY BULK AUDIO LINK IMPORTER */}
      {subTab === 'audio_links' && isOwner && (
        <div className="max-w-3xl space-y-5">
          <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] shrink-0">
                <Upload className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-semibold">
                  Owner Bulk Chapter Audio Links
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  By default, all 1,189 chapters stream free public-domain MP3s directly from <strong>eBible.org (WEB British Edition)</strong>. Use this owner-only tool to override any or all chapters with your own authorized HTTPS streaming URLs and sync them instantly to every listener via Firestore.
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--surface-tint)] px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="tabular-nums">
                Active custom overrides: <strong>{Object.keys(audioMap).length}</strong> chapters
              </span>
              <button
                type="button"
                onClick={() => jumpTo('gen', 1)}
                className="font-medium text-[var(--accent)] hover:underline"
              >
                Test Genesis 1 stream
              </button>
            </div>

            {importFeedback && (
              <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
                <span>{importFeedback}</span>
                <button type="button" onClick={() => setImportFeedback('')}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Quick Template Builder */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Quick URL Template Generator (all 1,189 chapters)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={templateUrl}
                  onChange={(e) => setTemplateUrl(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleGenerateTemplateImport}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-4 py-2 text-xs font-medium whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Generate List
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Tokens: <code>{'{CODE}'}</code> (e.g. 002_GEN), <code>{'{BOOK}'}</code> (GEN), <code>{'{CH}'}</code> (auto 2/3-digit), <code>{'{CH2}'}</code>, <code>{'{CH3}'}</code>, <code>{'{C}'}</code>.
              </p>
            </div>

            {/* Bulk Paste Textarea */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Paste CSV, JSON, or Line-by-Line Chapter URLs
              </label>
              <textarea
                rows={8}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={`GEN,1,https://ebible.org/eng-webbe/mp3/eng-webbe_002_GEN_01.mp3\nPSA,23,https://ebible.org/eng-webbe/mp3/eng-webbe_020_PSA_023.mp3\n\nOr JSON:\n{ "gen:1": "https://..." }`}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-xs font-mono focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                disabled={importSaving || Object.keys(audioMap).length === 0}
                onClick={() => void handleResetAudioOverrides()}
                className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline disabled:opacity-40"
              >
                Reset to Default eBible.org Audio
              </button>
              <button
                type="button"
                disabled={importSaving || !importText.trim()}
                onClick={() => void handleBulkImportSave()}
                className="rounded-full bg-[var(--accent)] px-6 py-2.5 text-xs sm:text-sm font-medium text-[var(--accent-fg)] disabled:opacity-45 hover:bg-[var(--accent-hover)] transition-colors"
              >
                {importSaving ? 'Publishing...' : 'Publish to All Users'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
