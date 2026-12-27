import { useEffect, useRef, useState } from 'react';
import { BookOpen, Loader2, Search, Volume2, X } from 'lucide-react';

interface DictPhonetic {
  text?: string;
  audio?: string;
}

interface DictDefinition {
  definition: string;
  example?: string;
  synonyms?: string[];
}

interface DictMeaning {
  partOfSpeech: string;
  definitions: DictDefinition[];
  synonyms?: string[];
}

interface DictEntry {
  word: string;
  phonetic?: string;
  phonetics?: DictPhonetic[];
  meanings: DictMeaning[];
}

const WORD_REGEX = /^[A-Za-z][A-Za-z'-]{1,40}$/;
const LONG_PRESS_MS = 520;
const MOVE_CANCEL_PX = 10;

function extractWordAtPoint(clientX: number, clientY: number): string | null {
  try {
    let textNode: Node | null = null;
    let offset = 0;

    const docAny = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };

    if (typeof docAny.caretPositionFromPoint === 'function') {
      const pos = docAny.caretPositionFromPoint(clientX, clientY);
      if (pos) {
        textNode = pos.offsetNode;
        offset = pos.offset;
      }
    } else if (typeof docAny.caretRangeFromPoint === 'function') {
      const range = docAny.caretRangeFromPoint(clientX, clientY);
      if (range) {
        textNode = range.startContainer;
        offset = range.startOffset;
      }
    }

    if (textNode && textNode.nodeType === Node.TEXT_NODE && textNode.textContent) {
      const text = textNode.textContent;
      const clampedOffset = Math.max(0, Math.min(text.length - 1, offset));
      let start = clampedOffset;
      let end = clampedOffset;
      const isWordChar = (ch: string) => /[A-Za-z'-]/.test(ch);

      if (!isWordChar(text[start]) && start > 0 && isWordChar(text[start - 1])) {
        start -= 1;
        end = start;
      }
      while (start > 0 && isWordChar(text[start - 1])) start--;
      while (end < text.length && isWordChar(text[end])) end++;

      const raw = text.slice(start, end).replace(/^[-']+|[-']+$/g, '');
      if (WORD_REGEX.test(raw)) return raw;
    }

    const selection = window.getSelection()?.toString()?.trim() || '';
    const cleaned = selection.split(/\s+/)[0]?.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '') || '';
    if (WORD_REGEX.test(cleaned)) return cleaned;
  } catch {
    // Ignore
  }
  return null;
}

function shouldIgnoreTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return true;
  if (target.closest('[data-dict-modal="true"]')) return true;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'option') return true;
  if (target.isContentEditable) return true;
  return false;
}

/**
 * Global free open-source online Dictionary (api.dictionaryapi.dev).
 * Long-press any word on touch screens (or double-click on desktop) anywhere
 * in the app to see its clear definition, pronunciation audio, and synonyms.
 */
export function WordDictionaryHost() {
  const [open, setOpen] = useState(false);
  const [queryWord, setQueryWord] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [entries, setEntries] = useState<DictEntry[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pressTimerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);

  const lookupWord = async (raw: string) => {
    const clean = raw.trim().replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '').toLowerCase();
    if (!clean) return;
    setOpen(true);
    setQueryWord(clean);
    setManualInput(clean);
    setLoading(true);
    setError('');
    setEntries([]);

    try {
      const resp = await fetch(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`,
      );
      if (!resp.ok) {
        if (resp.status === 404) {
          setError(`No dictionary entry found for "${clean}".`);
        } else {
          setError('Dictionary service is temporarily busy. Please try again.');
        }
        return;
      }
      const data = (await resp.json()) as DictEntry[];
      if (!Array.isArray(data) || data.length === 0) {
        setError(`No dictionary entry found for "${clean}".`);
        return;
      }
      setEntries(data.slice(0, 2));
    } catch {
      setError('Connect to the internet to look up live dictionary definitions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const clearTimer = () => {
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current);
        pressTimerRef.current = null;
      }
      startPosRef.current = null;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (shouldIgnoreTarget(e.target)) return;
      const touch = e.touches[0];
      const x = touch.clientX;
      const y = touch.clientY;
      startPosRef.current = { x, y };
      clearTimer();
      startPosRef.current = { x, y };
      pressTimerRef.current = window.setTimeout(() => {
        const word = extractWordAtPoint(x, y);
        if (word) {
          try {
            window.getSelection()?.removeAllRanges();
          } catch {
            // Ignore
          }
          void lookupWord(word);
        }
        clearTimer();
      }, LONG_PRESS_MS);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!startPosRef.current || e.touches.length !== 1) {
        clearTimer();
        return;
      }
      const dx = e.touches[0].clientX - startPosRef.current.x;
      const dy = e.touches[0].clientY - startPosRef.current.y;
      if (Math.hypot(dx, dy) > MOVE_CANCEL_PX) {
        clearTimer();
      }
    };

    const onTouchEnd = () => clearTimer();

    const onDoubleClick = (e: MouseEvent) => {
      if (shouldIgnoreTarget(e.target)) return;
      const word = extractWordAtPoint(e.clientX, e.clientY);
      if (word) {
        void lookupWord(word);
      }
    };

    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('touchcancel', onTouchEnd, { passive: true });
    document.addEventListener('dblclick', onDoubleClick);

    return () => {
      clearTimer();
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('touchcancel', onTouchEnd);
      document.removeEventListener('dblclick', onDoubleClick);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  const primary = entries[0];
  const phoneticText =
    primary?.phonetic || primary?.phonetics?.find((p) => p.text)?.text || '';
  const phoneticAudio =
    primary?.phonetics?.find((p) => p.audio && p.audio.startsWith('http'))?.audio || '';

  const playPronunciation = () => {
    if (!phoneticAudio) return;
    try {
      if (!audioRef.current) {
        audioRef.current = new Audio();
      }
      audioRef.current.src = phoneticAudio;
      void audioRef.current.play().catch(() => undefined);
    } catch {
      // Ignore
    }
  };

  return (
    <div
      data-dict-modal="true"
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={() => setOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Dictionary definition"
    >
      <div
        className="w-full sm:max-w-md max-h-[82vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#171a21] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
            <BookOpen className="h-4 w-4" />
            <span>Dictionary</span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            aria-label="Close dictionary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search input inside popup */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void lookupWord(manualInput);
          }}
          className="shrink-0 px-4 pt-3 pb-2"
        >
          <div className="flex items-center gap-2 rounded-full bg-slate-100 dark:bg-slate-800 px-3 h-9">
            <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Look up another word…"
              className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
            />
          </div>
        </form>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 pb-5 pt-1 space-y-4">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              <span>Looking up &ldquo;{queryWord}&rdquo;…</span>
            </div>
          )}

          {!loading && error && (
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-4 text-xs text-slate-600 dark:text-slate-300 text-center">
              {error}
            </div>
          )}

          {!loading && !error && primary && (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-xl font-bold capitalize truncate">
                    {primary.word}
                  </h3>
                  {phoneticText && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {phoneticText}
                    </p>
                  )}
                </div>
                {phoneticAudio && (
                  <button
                    type="button"
                    onClick={playPronunciation}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] hover:opacity-90"
                    aria-label="Play pronunciation"
                    title="Hear pronunciation"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="space-y-4">
                {entries.flatMap((entry, entryIdx) =>
                  entry.meanings.slice(0, 4).map((meaning, mIdx) => (
                    <div key={`${entryIdx}-${mIdx}`} className="space-y-1.5">
                      <span className="inline-block rounded-full bg-[var(--surface-tint)] px-2.5 py-0.5 text-[11px] font-semibold italic text-[var(--accent)]">
                        {meaning.partOfSpeech}
                      </span>
                      <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                        {meaning.definitions.slice(0, 3).map((def, dIdx) => (
                          <li key={dIdx}>
                            <span>{def.definition}</span>
                            {def.example && (
                              <p className="mt-0.5 pl-4 text-[11px] italic text-slate-500 dark:text-slate-400">
                                &ldquo;{def.example}&rdquo;
                              </p>
                            )}
                          </li>
                        ))}
                      </ol>
                      {meaning.synonyms && meaning.synonyms.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Similar:
                          </span>
                          {meaning.synonyms.slice(0, 5).map((syn) => (
                            <button
                              key={syn}
                              type="button"
                              onClick={() => void lookupWord(syn)}
                              className="rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] text-slate-700 dark:text-slate-200 transition-colors"
                            >
                              {syn}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )),
                )}
              </div>
              <p className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-400">
                Free Dictionary API (open-source, live lookup)
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
