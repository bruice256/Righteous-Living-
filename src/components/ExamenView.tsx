import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileText,
  Music,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Upload,
  VolumeX,
  X,
} from 'lucide-react';
import type { AmbientPreset, ContentItem, JournalMood, TranscriptCue } from '../types';
import {
  AMBIENT_PRESETS,
  GENERATED_IMAGES,
  formatBytes,
  formatDisplayDate,
  formatTime,
  getTodayIsoDate,
  isValidSafeHref,
} from '../types';
import { ambientEngine } from '../lib/ambientAudio';
import {
  findActiveCueIndex,
  importSubtitleFileContent,
  parsePlainTextToCues,
} from '../lib/transcriptParser';
import {
  isFirestoreMediaUrl,
  loadFirestoreMediaBlob,
  probeMediaDuration,
  uploadMediaToFirestore,
} from '../lib/firestoreMedia';
import { ensureFreshAuthToken, extractFriendlyErrorMessage } from '../lib/firebase';
import { ScriptureText } from './ScriptureText';
import type { BibleRefTarget } from '../lib/bibleRefParser';

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

interface ExamenViewProps {
  items: ContentItem[];
  isOwner: boolean;
  currentUid?: string;
  onSaveItem: (item: Omit<ContentItem, 'createdAt' | 'updatedAt'>, isNew: boolean) => Promise<void>;
  onDeleteItem: (item: ContentItem) => Promise<void>;
  onSaveToJournal: (note: string, mood: JournalMood) => Promise<void>;
  onOpenBibleRef?: (target: BibleRefTarget) => void;
}

export function ExamenView({
  items,
  isOwner,
  currentUid,
  onSaveItem,
  onDeleteItem,
  onSaveToJournal,
  onOpenBibleRef,
}: ExamenViewProps) {
  const [selectedDate, setSelectedDate] = useState(getTodayIsoDate());
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [instrumentalPreset, setInstrumentalPreset] = useState<AmbientPreset>('warm_pad');
  const [instrumentalVol, setInstrumentalVol] = useState(0.24);
  const [resolvedAudioUrl, setResolvedAudioUrl] = useState('');
  const [audioError, setAudioError] = useState('');

  // Journal note
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  // Owner empty-template editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [edTitle, setEdTitle] = useState('');
  const [edScripture, setEdScripture] = useState('');
  const [edContinuousText, setEdContinuousText] = useState('');
  const [edMediaUrl, setEdMediaUrl] = useState('');
  const [edFileName, setEdFileName] = useState('');
  const [edFileSize, setEdFileSize] = useState(0);
  const [edMimeType, setEdMimeType] = useState('');
  const [edChunkCount, setEdChunkCount] = useState(0);
  const [edDurationSec, setEdDurationSec] = useState(0);
  const [edAmbient, setEdAmbient] = useState<AmbientPreset>('warm_pad');
  const [edCues, setEdCues] = useState<TranscriptCue[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadStatus, setUploadStatus] = useState('');
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [edSaving, setEdSaving] = useState(false);
  const [edError, setEdError] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const segRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rafRef = useRef<number | null>(null);

  // Strictly match owner-uploaded Daily Examen entry for selected date — NO hardcoded text!
  const examenItem = useMemo(() => {
    const expectedId = `daily_examen_${selectedDate}`;
    return (
      items.find((i) => i.id === expectedId) ||
      items.find(
        (i) =>
          i.speaker === 'Daily Examen' &&
          i.publishDate === selectedDate &&
          !i.isBuiltInOffline,
      ) ||
      null
    );
  }, [items, selectedDate]);

  const cues = useMemo(() => examenItem?.cues || [], [examenItem]);

  // Resolve firestore:// or HTTPS audio for the uploaded entry
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(examenItem?.durationSec || 0);
    setAudioError('');
    setResolvedAudioUrl('');
    setInstrumentalPreset(examenItem?.ambientPreset || 'warm_pad');

    const url = examenItem?.mediaUrl || '';
    if (!url) return;

    if (isFirestoreMediaUrl(url)) {
      void loadFirestoreMediaBlob(url, examenItem?.mimeType)
        .then(({ blob }) => {
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setResolvedAudioUrl(objectUrl);
        })
        .catch(() => {
          if (active) setAudioError('Could not load audio file. Check your connection.');
        });
    } else if (isValidSafeHref(url)) {
      setResolvedAudioUrl(url);
    }

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [examenItem]);

  // Sync continuous background instrumental
  useEffect(() => {
    if (isPlaying && instrumentalPreset !== 'none') {
      ambientEngine.start(instrumentalPreset, instrumentalVol);
    } else if (!isPlaying) {
      ambientEngine.stop();
    }
  }, [isPlaying, instrumentalPreset, instrumentalVol]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      ambientEngine.stop();
    };
  }, []);

  // 60fps audio sync
  useEffect(() => {
    if (!isPlaying || !resolvedAudioUrl) {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }
    const tick = () => {
      if (audioRef.current && !audioRef.current.paused) {
        setCurrentTime(audioRef.current.currentTime);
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
  }, [isPlaying, resolvedAudioUrl]);

  const activeIdx = useMemo(
    () => (cues.length > 0 ? findActiveCueIndex(cues, currentTime) : -1),
    [cues, currentTime],
  );

  // Smooth container-scoped auto-scrolling keeping active cue near upper-middle (~28% from top)
  useEffect(() => {
    if (!isPlaying || activeIdx < 0) return;
    const container = containerRef.current;
    const el = segRefs.current[activeIdx];
    if (!container || !el) return;
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const anchor = Math.min(container.clientHeight * 0.28, 96);
    container.scrollTo({
      top: Math.max(0, container.scrollTop + (eRect.top - cRect.top) - anchor),
      behavior: 'smooth',
    });
  }, [activeIdx, isPlaying]);

  const togglePlay = useCallback(async () => {
    if (!resolvedAudioUrl || !audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      try {
        ambientEngine.playBell();
        await audioRef.current.play();
        setIsPlaying(true);
        setAudioError('');
      } catch {
        setAudioError('Could not play audio file.');
      }
    }
  }, [resolvedAudioUrl, isPlaying]);

  const seekTo = (sec: number) => {
    const clamped = Math.max(0, duration > 0 ? Math.min(duration, sec) : sec);
    setCurrentTime(clamped);
    if (audioRef.current) audioRef.current.currentTime = clamped;
  };

  const changeDate = (iso: string) => {
    setSelectedDate(iso);
    setEditorOpen(false);
    setEdError('');
    setIsPlaying(false);
    setCurrentTime(0);
  };

  const openEditor = () => {
    setEdError('');
    if (examenItem) {
      setEdTitle(examenItem.title || '');
      setEdScripture(examenItem.scriptureRef || '');
      setEdContinuousText(
        (examenItem.cues || []).map((c) => c.text).join('\n\n') || examenItem.summary || '',
      );
      setEdCues(examenItem.cues ? examenItem.cues.map((c) => ({ ...c })) : []);
      setEdMediaUrl(examenItem.mediaUrl || '');
      setEdFileName(examenItem.fileName || '');
      setEdFileSize(examenItem.fileSizeBytes || 0);
      setEdMimeType(examenItem.mimeType || '');
      setEdChunkCount(examenItem.chunkCount || 0);
      setEdDurationSec(examenItem.durationSec || 0);
      setEdAmbient(examenItem.ambientPreset || 'warm_pad');
    } else {
      setEdTitle('');
      setEdScripture('');
      setEdContinuousText('');
      setEdCues([]);
      setEdMediaUrl('');
      setEdFileName('');
      setEdFileSize(0);
      setEdMimeType('');
      setEdChunkCount(0);
      setEdDurationSec(0);
      setEdAmbient('warm_pad');
    }
    setEditorOpen(true);
  };

  const handleAudioFile = async (file: File | undefined) => {
    if (!file) return;
    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setEdError('');
    setUploading(true);
    setUploadPct(1);
    setUploadStatus('Preparing file…');
    try {
      const uploaded = await uploadMediaToFirestore(
        file,
        (pct) => setUploadPct(pct),
        {
          signal: controller.signal,
          onStatus: (status) => setUploadStatus(status),
        },
      );
      const detectedDur = await probeMediaDuration(file, 'audio', edDurationSec, 5000);
      setEdMediaUrl(uploaded.mediaUrl);
      setEdFileName(uploaded.fileName);
      setEdFileSize(uploaded.sizeBytes);
      setEdMimeType(uploaded.mimeType);
      setEdChunkCount(uploaded.chunkCount);
      if (detectedDur > 0) setEdDurationSec(detectedDur);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setEdError('Upload cancelled.');
      } else {
        setEdError(extractFriendlyErrorMessage(err, 'Audio upload failed.'));
      }
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null;
      }
      setUploading(false);
      setUploadPct(null);
      setUploadStatus('');
    }
  };

  const handleSrtImport = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const parsed = importSubtitleFileContent(file.name, text, edDurationSec || 120);
    if (!parsed.length) {
      setEdError('No valid timestamps or lines found in that subtitle file.');
      return;
    }
    setEdError('');
    setEdCues(parsed);
    setEdContinuousText(parsed.map((c) => c.text).join('\n\n'));
    const maxEnd = Math.ceil(parsed[parsed.length - 1].endSec);
    if (maxEnd > edDurationSec) setEdDurationSec(maxEnd);
  };

  const handleSaveUpload = async () => {
    const cleanTitle = edTitle.trim() || `Daily Examen · ${formatDisplayDate(selectedDate)}`;
    setEdSaving(true);
    setEdError('');
    try {
      await ensureFreshAuthToken(false);

      let finalCues: TranscriptCue[];
      if (edCues.length > 0) {
        finalCues = edCues.slice(0, 200);
      } else if (edContinuousText.trim()) {
        finalCues = parsePlainTextToCues(edContinuousText.trim(), edDurationSec || 120).slice(0, 200);
      } else {
        finalCues = [];
      }

      const id = examenItem?.id || `daily_examen_${selectedDate}`;
      const isNew = !examenItem;
      const payload: Omit<ContentItem, 'createdAt' | 'updatedAt'> = {
        id,
        title: cleanTitle.slice(0, 140),
        subtitle: 'Continuous Daily Examen',
        category: 'meditation',
        publishDate: selectedDate,
        speaker: 'Daily Examen',
        scriptureRef: edScripture.trim().slice(0, 120),
        summary: edContinuousText.trim().slice(0, 1400),
        durationSec: Math.max(0, edDurationSec),
        mediaType: 'audio',
        mediaUrl: edMediaUrl.trim(),
        downloadUrl: edMediaUrl.trim(),
        coverImageUrl: examenItem?.coverImageUrl || GENERATED_IMAGES.meditation,
        fileName: edFileName,
        fileSizeBytes: edFileSize,
        mimeType: edMimeType,
        chunkCount: edChunkCount,
        cues: finalCues,
        ambientPreset: edAmbient,
        published: true,
        featured: Boolean(examenItem?.featured),
        createdBy: examenItem?.createdBy || currentUid || '',
      };

      await onSaveItem(payload, isNew);
      setEditorOpen(false);
    } catch (err) {
      setEdError(extractFriendlyErrorMessage(err, 'Could not save Daily Examen.'));
    } finally {
      setEdSaving(false);
    }
  };

  const handleSaveNote = async () => {
    const trimmed = note.trim();
    if (!trimmed) return;
    setSavingNote(true);
    try {
      await onSaveToJournal(`Daily Examen (${formatDisplayDate(selectedDate)})\n\n${trimmed}`, 'grateful');
      setSaved(true);
      setNote('');
    } finally {
      setSavingNote(false);
    }
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {resolvedAudioUrl && (
        <audio
          ref={audioRef}
          src={resolvedAudioUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = (e.target as HTMLAudioElement).duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => setCurrentTime((e.target as HTMLAudioElement).currentTime)}
          onEnded={() => {
            setIsPlaying(false);
            ambientEngine.playBell();
          }}
          onError={() => setAudioError('Audio file could not be loaded.')}
        />
      )}

      <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-8 space-y-5">
        {/* Date Navigator + Owner Upload Button */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-1.5 py-1">
            <button
              type="button"
              onClick={() => changeDate(shiftIsoDate(selectedDate, -1))}
              className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white dark:hover:bg-slate-700 transition-colors"
              aria-label="Previous day"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (dateInputRef.current?.showPicker) {
                  dateInputRef.current.showPicker();
                } else {
                  dateInputRef.current?.click();
                }
              }}
              className="inline-flex items-center gap-2 px-3 py-1 text-xs sm:text-sm font-medium hover:text-[var(--accent)] transition-colors whitespace-nowrap"
            >
              <Calendar className="h-3.5 w-3.5 text-[var(--accent)]" />
              {formatDisplayDate(selectedDate)}
            </button>
            <input
              ref={dateInputRef}
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) changeDate(e.target.value);
              }}
              className="sr-only"
              aria-label="Select Examen date"
            />
            <button
              type="button"
              onClick={() => changeDate(shiftIsoDate(selectedDate, 1))}
              className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white dark:hover:bg-slate-700 transition-colors"
              aria-label="Next day"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {isOwner && !editorOpen && (
              <button
                type="button"
                onClick={openEditor}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] transition-colors"
              >
                {examenItem ? <Edit3 className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}
                {examenItem ? 'Edit Upload' : 'Upload Examen'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setInstrumentalPreset((p) => {
                  const next = p === 'none' ? 'warm_pad' : 'none';
                  if (next === 'none') ambientEngine.stop();
                  else if (isPlaying) ambientEngine.start(next, instrumentalVol);
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium transition-colors ${
                instrumentalPreset !== 'none'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {instrumentalPreset !== 'none' ? <Music className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              {instrumentalPreset !== 'none' ? 'Instrumental' : 'Music Off'}
            </button>
          </div>
        </div>

        {/* OWNER INLINE UPLOAD TEMPLATE EDITOR */}
        {isOwner && editorOpen ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#131720] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold">
                {examenItem ? 'Edit Daily Examen' : 'Upload Daily Examen'} · {formatDisplayDate(selectedDate)}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-800"
                aria-label="Close editor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {edError && (
              <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 break-words overflow-hidden">
                {edError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                maxLength={140}
                value={edTitle}
                onChange={(e) => setEdTitle(e.target.value)}
                placeholder="Examen title for this day"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1d24] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
              />
              <input
                type="text"
                maxLength={120}
                value={edScripture}
                onChange={(e) => setEdScripture(e.target.value)}
                placeholder="Scripture ref (optional)"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1d24] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            {/* Audio upload / URL + .SRT import */}
            <div className="space-y-2.5 rounded-xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-700 p-3.5">
              <p className="text-xs font-semibold">Audio & Aligned Subtitles (.SRT / .VTT / .LRC)</p>
              <div className="flex flex-wrap gap-2">
                {uploading && uploadPct !== null ? (
                  <div className="flex items-center gap-2.5 flex-1 min-w-[160px] py-1">
                    <div className="h-2.5 flex-1 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-150 ease-out rounded-full"
                        style={{ width: `${Math.max(1, Math.min(100, uploadPct))}%` }}
                      />
                    </div>
                    <span className="text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {Math.max(1, Math.min(100, uploadPct))}%
                    </span>
                  </div>
                ) : (
                  <label className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-3.5 py-1.5 text-xs font-medium cursor-pointer">
                    <Upload className="h-3.5 w-3.5" />
                    {edMediaUrl ? 'Replace Audio' : 'Upload Audio'}
                    <input
                      type="file"
                      accept="audio/*,.mp3,.m4a,.wav,.ogg"
                      className="hidden"
                      disabled={uploading}
                      onChange={(e) => {
                        const input = e.currentTarget;
                        const picked = input.files?.[0];
                        void handleAudioFile(picked).finally(() => {
                          input.value = '';
                        });
                      }}
                    />
                  </label>
                )}
                <label className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 px-3.5 py-1.5 text-xs font-medium cursor-pointer">
                  <FileText className="h-3.5 w-3.5" />
                  {edCues.length > 0 ? `SRT Loaded (${edCues.length} lines)` : 'Import .SRT/.VTT/.LRC'}
                  <input
                    type="file"
                    accept=".srt,.vtt,.lrc,.txt"
                    className="hidden"
                    onChange={(e) => void handleSrtImport(e.target.files?.[0])}
                  />
                </label>
                {edCues.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setEdCues([])}
                    className="text-xs text-red-600 hover:underline px-2"
                  >
                    Clear SRT
                  </button>
                )}
              </div>
              {uploading && uploadPct !== null && (
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className="h-full bg-[var(--accent)] transition-all duration-300 rounded-full"
                    style={{ width: `${Math.max(4, uploadPct)}%` }}
                  />
                </div>
              )}
              {edFileName && (
                <p className="text-[11px] text-slate-500 truncate">
                  Attached: {edFileName}{edFileSize > 0 ? ` (${formatBytes(edFileSize)})` : ''}
                </p>
              )}
              <input
                type="url"
                value={edMediaUrl.startsWith('http') ? edMediaUrl : ''}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  setEdMediaUrl(val);
                  if (val) setEdFileName(val.split('/').pop()?.split('?')[0] || 'audio');
                }}
                placeholder="Or paste direct HTTPS MP3 link"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs focus:border-[var(--accent)] focus:outline-none"
              />
              <select
                value={edAmbient}
                onChange={(e) => setEdAmbient(e.target.value as AmbientPreset)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs"
              >
                {AMBIENT_PRESETS.map((p) => (
                  <option key={p.id} value={p.id} className="bg-white dark:bg-[#1a1d24]">
                    Background: {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-[var(--accent)]">
                Continuous Daily Examen Text (auto-splits into synced paragraphs if no .SRT is uploaded)
              </label>
              <textarea
                rows={7}
                value={edContinuousText}
                onChange={(e) => setEdContinuousText(e.target.value)}
                placeholder="Paste or type your complete continuous Daily Examen text here..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1d24] px-3 py-2.5 text-sm leading-relaxed focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              {examenItem ? (
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteItem(examenItem);
                    setEditorOpen(false);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="rounded-full px-4 py-2 text-xs font-medium bg-slate-200/70 dark:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveUpload()}
                  disabled={edSaving || uploading}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2 text-xs font-medium text-[var(--accent-fg)] disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {edSaving ? 'Saving...' : 'Save & Publish'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-semibold tracking-tight">
                {examenItem ? examenItem.title : 'Daily Examen'}
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {examenItem?.scriptureRef ? (
                  <ScriptureText text={examenItem.scriptureRef} onOpenBibleRef={onOpenBibleRef} />
                ) : (
                  'Empty daily template · One continuous text & aligned audio'
                )}
              </p>
            </div>

            {/* Continuous Aligned Text Container (Empty until owner uploads) */}
            <div
              ref={containerRef}
              className="max-h-[46vh] sm:max-h-[52vh] overflow-y-auto overscroll-contain rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-[var(--surface-tint)]/50 dark:bg-[#12151c] px-4 sm:px-6 py-6"
            >
              {cues.length > 0 ? (
                <div className="space-y-2 pb-28">
                  {cues.map((seg, i) => {
                    const isActive = i === activeIdx && (isPlaying || currentTime > 0);
                    return (
                      <button
                        key={seg.id}
                        ref={(el) => {
                          segRefs.current[i] = el;
                        }}
                        type="button"
                        onClick={() => seekTo(seg.startSec)}
                        className={`w-full text-left rounded-xl px-3.5 py-2.5 transition-all font-reading-serif text-[17px] leading-[1.82] ${
                          isActive
                            ? 'bg-white dark:bg-[#1d2330] text-[#111827] dark:text-white shadow-sm ring-1 ring-[var(--accent-ring)]'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-white/70 dark:hover:bg-white/5'
                        }`}
                      >
                        <ScriptureText text={seg.text} onOpenBibleRef={onOpenBibleRef} />
                      </button>
                    );
                  })}
                </div>
              ) : examenItem?.summary ? (
                <p className="font-reading-serif text-[17.5px] leading-[1.85] text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                  <ScriptureText text={examenItem.summary} onOpenBibleRef={onOpenBibleRef} />
                </p>
              ) : (
                <div className="py-10 text-center space-y-2">
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Nothing uploaded for {formatDisplayDate(selectedDate)} yet.
                  </p>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={openEditor}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload today&apos;s Daily Examen text &amp; audio
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Audio Transport Controls */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-3">
                <span className="w-10 text-right text-xs font-mono tabular-nums text-slate-500">
                  {formatTime(currentTime)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, duration)}
                  step={0.1}
                  value={Math.min(currentTime, Math.max(1, duration))}
                  disabled={!resolvedAudioUrl}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  className="md-slider flex-1"
                  style={{
                    background: `linear-gradient(to right, var(--accent) ${progressPct}%, rgba(120,130,145,0.28) ${progressPct}%)`,
                  }}
                  aria-label="Daily Examen progress"
                />
                <span className="w-10 text-xs font-mono tabular-nums text-slate-500">
                  {formatTime(duration)}
                </span>
              </div>

              {audioError && <p className="text-xs text-red-600 dark:text-red-400">{audioError}</p>}

              <div className="flex items-center justify-between gap-3 flex-wrap">
                {instrumentalPreset !== 'none' ? (
                  <input
                    type="range"
                    min={0.05}
                    max={0.6}
                    step={0.05}
                    value={instrumentalVol}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setInstrumentalVol(v);
                      ambientEngine.setVolume(v);
                    }}
                    className="md-slider w-24"
                    aria-label="Background music volume"
                  />
                ) : (
                  <span />
                )}

                <button
                  type="button"
                  onClick={() => void togglePlay()}
                  disabled={!resolvedAudioUrl}
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-medium text-[var(--accent-fg)] shadow-sm disabled:opacity-40 hover:bg-[var(--accent-hover)] transition-colors"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-4 w-4 fill-current" />
                      Pause Audio
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-current" />
                      {resolvedAudioUrl ? 'Play Examen' : 'No Audio Uploaded'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Private Reflection Journal Box */}
      <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-3">
        <p className="text-xs font-semibold text-[var(--accent)]">
          Personal Reflection (Optional · Saved Privately)
        </p>
        <textarea
          rows={3}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            if (saved) setSaved(false);
          }}
          placeholder="Write your reflection for this day..."
          className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#14171d] px-4 py-3 text-sm focus:border-[var(--accent)] focus:outline-none"
        />
        <div className="flex items-center justify-between gap-3">
          {saved ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <Check className="h-4 w-4" />
              Saved to your journal.
            </span>
          ) : (
            <span className="text-xs text-slate-500">Works offline · Syncs when signed in</span>
          )}
          <button
            type="button"
            onClick={() => void handleSaveNote()}
            disabled={savingNote || !note.trim()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2 text-xs sm:text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-45 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {savingNote ? 'Saving...' : 'Save to Journal'}
          </button>
        </div>
      </div>
    </div>
  );
}
