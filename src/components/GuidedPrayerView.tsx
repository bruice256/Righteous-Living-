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
  RotateCcw,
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
import { importSubtitleFileContent, findActiveCueIndex } from '../lib/transcriptParser';
import {
  isFirestoreMediaUrl,
  loadFirestoreMediaBlob,
  probeMediaDuration,
  uploadMediaToFirestore,
} from '../lib/firestoreMedia';
import { ensureFreshAuthToken, extractFriendlyErrorMessage } from '../lib/firebase';
import { resolveMediaLink } from '../lib/mediaLinkResolver';
import { ScriptureText } from './ScriptureText';
import type { BibleRefTarget } from '../lib/bibleRefParser';

const PRAYER_STAGE_DEFS = [
  { id: 'worship', label: '1. Worship Song', shortLabel: 'Worship Song', subtitle: 'Opening Praise' },
  { id: 'reading', label: '2. Reading', shortLabel: 'Reading', subtitle: 'Scripture Reading' },
  { id: 'meditation', label: '3. Meditation', shortLabel: 'Meditation', subtitle: 'On the Word' },
  { id: 'prayer', label: '4. Prayer', shortLabel: 'Prayer', subtitle: 'Response & Intercession' },
  { id: 'contemplation', label: '5. Contemplation', shortLabel: 'Contemplation', subtitle: 'Stillness with God' },
  { id: 'action', label: '6. Action', shortLabel: 'Action', subtitle: 'Live the Word Today' },
] as const;

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

interface GuidedPrayerViewProps {
  items: ContentItem[];
  isOwner: boolean;
  currentUid?: string;
  onSaveItem: (item: Omit<ContentItem, 'createdAt' | 'updatedAt'>, isNew: boolean) => Promise<void>;
  onDeleteItem: (item: ContentItem) => Promise<void>;
  onSaveToJournal: (note: string, mood: JournalMood) => Promise<void>;
  onOpenBibleRef?: (target: BibleRefTarget) => void;
}

export function GuidedPrayerView({
  items,
  isOwner,
  currentUid,
  onSaveItem,
  onDeleteItem,
  onSaveToJournal,
  onOpenBibleRef,
}: GuidedPrayerViewProps) {
  const [selectedDate, setSelectedDate] = useState(getTodayIsoDate());
  const [stageIdx, setStageIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [instrumentalPreset, setInstrumentalPreset] = useState<AmbientPreset>('warm_pad');
  const [instrumentalVol, setInstrumentalVol] = useState(0.28);
  const [resolvedAudioUrl, setResolvedAudioUrl] = useState('');
  const [audioError, setAudioError] = useState('');

  // Journal note
  const [note, setNote] = useState('');
  const [showNotes, setShowNotes] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  // Owner empty-template editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [edTitle, setEdTitle] = useState('');
  const [edScripture, setEdScripture] = useState('');
  const [edWorshipTitle, setEdWorshipTitle] = useState('');
  const [edStageTexts, setEdStageTexts] = useState<string[]>(() => PRAYER_STAGE_DEFS.map(() => ''));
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
  const [edWorshipUrl, setEdWorshipUrl] = useState('');
  const [worshipUploading, setWorshipUploading] = useState(false);
  const [worshipUploadPct, setWorshipUploadPct] = useState<number | null>(null);
  const [resolvedWorshipUrl, setResolvedWorshipUrl] = useState('');
  const [edSaving, setEdSaving] = useState(false);
  const [edError, setEdError] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const cueListRef = useRef<HTMLDivElement | null>(null);
  const cueRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rafRef = useRef<number | null>(null);

  // Match uploaded daily prayer entry for selected date (strictly owner-uploaded — NO hardcoded content!)
  const prayerItem = useMemo(() => {
    const expectedId = `daily_prayer_${selectedDate}`;
    return (
      items.find((i) => i.id === expectedId) ||
      items.find(
        (i) =>
          i.category === 'prayer' &&
          i.publishDate === selectedDate &&
          !i.isBuiltInOffline &&
          i.id !== 'tmpl_daily_prayer',
      ) ||
      null
    );
  }, [items, selectedDate]);

  const cues = useMemo(() => prayerItem?.cues || [], [prayerItem]);

  // Resolve firestore:// or HTTPS audio for the uploaded entry
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(prayerItem?.durationSec || 0);
    setAudioError('');
    setResolvedAudioUrl('');
    setInstrumentalPreset(prayerItem?.ambientPreset || 'warm_pad');

    const url = prayerItem?.mediaUrl || '';
    if (!url) return;

    if (isFirestoreMediaUrl(url)) {
      void loadFirestoreMediaBlob(url, prayerItem?.mimeType)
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
  }, [prayerItem]);

  // Available Songs from Library for quick selection as Opening Worship Song
  const librarySongs = useMemo(
    () => items.filter((i) => i.category === 'song' && i.mediaUrl && !i.isBuiltInOffline),
    [items],
  );

  // Separate Worship Song URL stored cleanly in downloadUrl when distinct from main prayer mediaUrl
  const worshipSongRawUrl = useMemo(() => {
    if (!prayerItem?.downloadUrl) return '';
    if (prayerItem.downloadUrl === prayerItem.mediaUrl) return '';
    return prayerItem.downloadUrl;
  }, [prayerItem]);

  const worshipSongLinkInfo = useMemo(
    () => (worshipSongRawUrl && !isFirestoreMediaUrl(worshipSongRawUrl) ? resolveMediaLink(worshipSongRawUrl) : null),
    [worshipSongRawUrl],
  );

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setResolvedWorshipUrl('');
    if (!worshipSongRawUrl) return;
    if (isFirestoreMediaUrl(worshipSongRawUrl)) {
      void loadFirestoreMediaBlob(worshipSongRawUrl)
        .then(({ blob }) => {
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setResolvedWorshipUrl(objectUrl);
        })
        .catch(() => undefined);
    } else if (worshipSongLinkInfo?.mode === 'direct' && isValidSafeHref(worshipSongLinkInfo.url)) {
      setResolvedWorshipUrl(worshipSongLinkInfo.url);
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [worshipSongRawUrl, worshipSongLinkInfo]);

  // Smooth continuous background instrumental playback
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

  // 60fps clock sync when audio plays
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

  const activeCueIdx = useMemo(
    () => (cues.length > 0 ? findActiveCueIndex(cues, currentTime) : -1),
    [cues, currentTime],
  );

  // Keep active highlighted cue comfortably near upper-middle inside container
  useEffect(() => {
    if (!isPlaying || activeCueIdx < 0) return;
    const container = cueListRef.current;
    const el = cueRefs.current[activeCueIdx];
    if (!container || !el) return;
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const anchor = Math.min(container.clientHeight * 0.26, 100);
    container.scrollTo({
      top: Math.max(0, container.scrollTop + (eRect.top - cRect.top) - anchor),
      behavior: 'smooth',
    });
  }, [activeCueIdx, isPlaying]);

  // Helper to get stage text from an uploaded prayerItem (supports 6-stage cues or .srt cues)
  const getStageContent = (idx: number): string => {
    if (!prayerItem || cues.length === 0) return '';
    if (idx < cues.length && cues.length === 6) return cues[idx].text;
    const def = PRAYER_STAGE_DEFS[idx];
    const match = cues.find((c) => c.label && c.label.toLowerCase().includes(def.shortLabel.toLowerCase()));
    return match?.text || '';
  };

  const hasCustomTimedCues = cues.length > 6;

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
    setStageIdx(0);
    setEditorOpen(false);
    setEdError('');
    setIsPlaying(false);
    setCurrentTime(0);
  };

  const openEditor = () => {
    setEdError('');
    if (prayerItem) {
      setEdTitle(prayerItem.title || '');
      setEdScripture(prayerItem.scriptureRef || '');
      setEdWorshipTitle(prayerItem.subtitle || '');
      setEdStageTexts(
        PRAYER_STAGE_DEFS.map((def, i) => {
          const cs = prayerItem.cues || [];
          const found = cs.find((c) => c.label && c.label.toLowerCase().includes(def.shortLabel.toLowerCase()));
          if (found) return found.text;
          return cs.length === 6 && cs[i] ? cs[i].text : '';
        }),
      );
      setEdCues(prayerItem.cues && prayerItem.cues.length > 6 ? prayerItem.cues.map((c) => ({ ...c })) : []);
      setEdMediaUrl(prayerItem.mediaUrl || '');
      setEdWorshipUrl(
        prayerItem.downloadUrl && prayerItem.downloadUrl !== prayerItem.mediaUrl
          ? prayerItem.downloadUrl
          : '',
      );
      setEdFileName(prayerItem.fileName || '');
      setEdFileSize(prayerItem.fileSizeBytes || 0);
      setEdMimeType(prayerItem.mimeType || '');
      setEdChunkCount(prayerItem.chunkCount || 0);
      setEdDurationSec(prayerItem.durationSec || 0);
      setEdAmbient(prayerItem.ambientPreset || 'warm_pad');
    } else {
      setEdTitle('');
      setEdScripture('');
      setEdWorshipTitle('');
      setEdStageTexts(PRAYER_STAGE_DEFS.map(() => ''));
      setEdCues([]);
      setEdMediaUrl('');
      setEdWorshipUrl('');
      setEdFileName('');
      setEdFileSize(0);
      setEdMimeType('');
      setEdChunkCount(0);
      setEdDurationSec(0);
      setEdAmbient('warm_pad');
    }
    setEditorOpen(true);
  };

  const handleWorshipSongFile = async (file: File | undefined) => {
    if (!file) return;
    setEdError('');
    setWorshipUploading(true);
    setWorshipUploadPct(1);
    try {
      const uploaded = await uploadMediaToFirestore(file, (pct) => setWorshipUploadPct(pct));
      setEdWorshipUrl(uploaded.mediaUrl);
      if (!edWorshipTitle.trim()) {
        setEdWorshipTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 120));
      }
    } catch (err) {
      setEdError(extractFriendlyErrorMessage(err, 'Worship song upload failed.'));
    } finally {
      setWorshipUploading(false);
      setWorshipUploadPct(null);
    }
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
    const maxEnd = Math.ceil(parsed[parsed.length - 1].endSec);
    if (maxEnd > edDurationSec) setEdDurationSec(maxEnd);
  };

  const handleSaveUpload = async () => {
    const cleanTitle = edTitle.trim() || `Daily Prayer · ${formatDisplayDate(selectedDate)}`;
    setEdSaving(true);
    setEdError('');
    try {
      await ensureFreshAuthToken(false);

      let finalCues: TranscriptCue[];
      if (edCues.length > 0) {
        finalCues = edCues.slice(0, 200);
      } else {
        const total = edDurationSec > 0 ? edDurationSec : 120;
        const slot = total / PRAYER_STAGE_DEFS.length;
        finalCues = PRAYER_STAGE_DEFS.map((def, i) => ({
          id: `st_${i + 1}`,
          startSec: Number((i * slot).toFixed(2)),
          endSec: Number(((i + 1) * slot).toFixed(2)),
          label: def.label,
          text: (edStageTexts[i] || '').trim(),
        })).filter((c) => c.text.length > 0);
      }

      const id = prayerItem?.id || `daily_prayer_${selectedDate}`;
      const isNew = !prayerItem;
      const payload: Omit<ContentItem, 'createdAt' | 'updatedAt'> = {
        id,
        title: cleanTitle.slice(0, 140),
        subtitle: edWorshipTitle.trim().slice(0, 240),
        category: 'prayer',
        publishDate: selectedDate,
        speaker: 'Daily Guided Prayer',
        scriptureRef: edScripture.trim().slice(0, 120),
        summary: edStageTexts.find((t) => t.trim())?.trim().slice(0, 1400) || '',
        durationSec: Math.max(0, edDurationSec),
        mediaType: 'audio',
        mediaUrl: edMediaUrl.trim(),
        downloadUrl: edWorshipUrl.trim() || edMediaUrl.trim(),
        coverImageUrl: prayerItem?.coverImageUrl || GENERATED_IMAGES.hero,
        fileName: edFileName,
        fileSizeBytes: edFileSize,
        mimeType: edMimeType,
        chunkCount: edChunkCount,
        cues: finalCues,
        ambientPreset: edAmbient,
        published: true,
        featured: Boolean(prayerItem?.featured),
        createdBy: prayerItem?.createdBy || currentUid || '',
      };

      await onSaveItem(payload, isNew);
      setEditorOpen(false);
    } catch (err) {
      setEdError(extractFriendlyErrorMessage(err, 'Could not save Daily Prayer.'));
    } finally {
      setEdSaving(false);
    }
  };

  const handleSaveNote = async () => {
    if (!note.trim()) return;
    setSavingNote(true);
    try {
      await onSaveToJournal(
        `Daily Prayer (${formatDisplayDate(selectedDate)}) — ${PRAYER_STAGE_DEFS[stageIdx].shortLabel}\n\n${note.trim()}`,
        'peaceful',
      );
      setNote('');
      setNoteSaved(true);
      setTimeout(() => setNoteSaved(false), 3000);
    } finally {
      setSavingNote(false);
    }
  };

  const activeDef = PRAYER_STAGE_DEFS[stageIdx] || PRAYER_STAGE_DEFS[0];
  const currentStageText = getStageContent(stageIdx);
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="max-w-3xl mx-auto space-y-4">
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
        <div className="flex items-center justify-between gap-3 flex-wrap">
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
              aria-label="Select prayer date"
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
                {prayerItem ? <Edit3 className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}
                {prayerItem ? 'Edit Upload' : 'Upload Prayer'}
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
                {prayerItem ? 'Edit Daily Prayer' : 'Upload Daily Prayer'} · {formatDisplayDate(selectedDate)}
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
                placeholder="Prayer title for this day"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1d24] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
              />
              <input
                type="text"
                maxLength={120}
                value={edScripture}
                onChange={(e) => setEdScripture(e.target.value)}
                placeholder="Scripture ref (e.g. John 1:1-18)"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1d24] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            {/* Stage 1: Opening Worship Song (Audio Song — NOT text) */}
            <div className="space-y-2.5 rounded-xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-700 p-3.5">
              <p className="text-xs font-semibold flex items-center gap-1.5 text-[var(--accent)]">
                <Music className="h-3.5 w-3.5" />
                1. Opening Worship Song (Audio)
              </p>
              <input
                type="text"
                maxLength={240}
                value={edWorshipTitle}
                onChange={(e) => setEdWorshipTitle(e.target.value)}
                placeholder="Worship song title"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs focus:border-[var(--accent)] focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-2">
                {worshipUploading && worshipUploadPct !== null ? (
                  <div className="flex items-center gap-2.5 flex-1 min-w-[140px] py-1">
                    <div className="h-2.5 flex-1 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-150 ease-out rounded-full"
                        style={{ width: `${Math.max(1, Math.min(100, worshipUploadPct))}%` }}
                      />
                    </div>
                    <span className="text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {Math.max(1, Math.min(100, worshipUploadPct))}%
                    </span>
                  </div>
                ) : (
                  <label className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-3.5 py-1.5 text-xs font-medium cursor-pointer">
                    <Upload className="h-3.5 w-3.5" />
                    {edWorshipUrl ? 'Replace Worship Song' : 'Upload Worship Song'}
                    <input
                      type="file"
                      accept="audio/*,.mp3,.m4a,.wav,.ogg"
                      className="hidden"
                      disabled={worshipUploading}
                      onChange={(e) => {
                        const input = e.currentTarget;
                        const picked = input.files?.[0];
                        void handleWorshipSongFile(picked).finally(() => {
                          input.value = '';
                        });
                      }}
                    />
                  </label>
                )}
                {edWorshipUrl && !worshipUploading && (
                  <button
                    type="button"
                    onClick={() => setEdWorshipUrl('')}
                    className="text-xs text-red-600 hover:underline px-1"
                  >
                    Remove song
                  </button>
                )}
              </div>
              {librarySongs.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    const picked = librarySongs.find((s) => s.id === e.target.value);
                    if (picked && picked.mediaUrl) {
                      setEdWorshipUrl(picked.mediaUrl);
                      if (!edWorshipTitle.trim()) setEdWorshipTitle(picked.title);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs"
                >
                  <option value="" className="bg-white dark:bg-[#1a1d24]">
                    Or pick an uploaded song from Library…
                  </option>
                  {librarySongs.map((s) => (
                    <option key={s.id} value={s.id} className="bg-white dark:bg-[#1a1d24]">
                      {s.title}
                    </option>
                  ))}
                </select>
              )}
              <input
                type="url"
                value={edWorshipUrl.startsWith('http') ? edWorshipUrl : ''}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  const resolved = resolveMediaLink(val);
                  setEdWorshipUrl(resolved.mode === 'direct' ? resolved.url : val);
                }}
                placeholder="Or paste worship song link (Internet Archive, Drive, Dropbox, YouTube, SoundCloud…)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs focus:border-[var(--accent)] focus:outline-none"
              />
              {edWorshipUrl && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 truncate">
                  Worship song attached ({edWorshipUrl.startsWith('firestore://') ? 'uploaded audio' : resolveMediaLink(edWorshipUrl).provider})
                </p>
              )}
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

            {/* Stage 2–6 Text Inputs (Stage 1 is now the audio Worship Song above) */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Daily Prayer Text (Stages 2–6 — optional if using .SRT above)
              </p>
              {PRAYER_STAGE_DEFS.map((def, idx) =>
                idx === 0 ? null : (
                  <div key={def.id} className="space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--accent)]">
                      {def.label} · {def.subtitle}
                    </label>
                    <textarea
                      rows={2}
                      value={edStageTexts[idx] || ''}
                      onChange={(e) => {
                        const next = [...edStageTexts];
                        next[idx] = e.target.value;
                        setEdStageTexts(next);
                      }}
                      placeholder={`Enter ${def.shortLabel.toLowerCase()} text...`}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1d24] px-3 py-2 text-xs sm:text-sm focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                ),
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              {prayerItem ? (
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteItem(prayerItem);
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
            {/* Title & Clickable Scripture */}
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight leading-snug">
                {prayerItem ? prayerItem.title : 'Daily Prayer'}
              </h2>
              {prayerItem ? (
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {prayerItem.scriptureRef && (
                    <ScriptureText text={prayerItem.scriptureRef} onOpenBibleRef={onOpenBibleRef} />
                  )}
                  {prayerItem.scriptureRef && prayerItem.subtitle ? ' · ' : ''}
                  {prayerItem.subtitle ? `Worship: ${prayerItem.subtitle}` : ''}
                </p>
              ) : (
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Empty daily template · Worship Song · Reading · Meditation · Prayer · Contemplation · Action
                </p>
              )}
            </div>

            {/* Audio Player Bar */}
            <div className="rounded-2xl bg-[var(--surface-tint)]/80 dark:bg-[#131720] border border-slate-200/70 dark:border-slate-800 p-4 space-y-3">
              <div className="flex items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => void togglePlay()}
                  disabled={!resolvedAudioUrl}
                  className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm disabled:opacity-40 hover:bg-[var(--accent-hover)] transition-colors shrink-0"
                  aria-label={isPlaying ? 'Pause prayer audio' : 'Play prayer audio'}
                >
                  {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current ml-0.5" />}
                </button>

                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--accent)]">
                    Today’s Prayer Audio
                  </p>
                  <p className="font-display text-sm sm:text-base font-semibold truncate">
                    {resolvedAudioUrl
                      ? prayerItem?.title || activeDef.shortLabel
                      : 'No audio uploaded for this date yet'}
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">{formatTime(currentTime)}</span>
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
                      aria-label="Prayer audio progress"
                    />
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">{formatTime(duration)}</span>
                  </div>
                </div>
              </div>

              {audioError && <p className="text-xs text-red-600 dark:text-red-400">{audioError}</p>}

              <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-slate-200/60 dark:border-slate-800/80">
                <select
                  value={instrumentalPreset}
                  onChange={(e) => {
                    const next = e.target.value as AmbientPreset;
                    setInstrumentalPreset(next);
                    if (next === 'none') ambientEngine.stop();
                    else if (isPlaying) ambientEngine.start(next, instrumentalVol);
                  }}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1d24] px-2.5 py-1.5 text-xs"
                >
                  {AMBIENT_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      Background: {p.label}
                    </option>
                  ))}
                </select>
                {instrumentalPreset !== 'none' && (
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span>Music vol</span>
                    <input
                      type="range"
                      min={0.05}
                      max={0.65}
                      step={0.05}
                      value={instrumentalVol}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setInstrumentalVol(v);
                        ambientEngine.setVolume(v);
                      }}
                      className="md-slider w-24"
                      aria-label="Instrumental volume"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* If uploaded with timed .SRT cues (>6), show auto-scrolling synced transcript */}
            {hasCustomTimedCues ? (
              <div
                ref={cueListRef}
                className="max-h-[46vh] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131720] p-4 sm:p-5 space-y-2"
              >
                <div className="space-y-2 pb-28">
                  {cues.map((cue, idx) => {
                    const isActive = idx === activeCueIdx && (isPlaying || currentTime > 0);
                    return (
                      <button
                        key={cue.id}
                        ref={(el) => {
                          cueRefs.current[idx] = el;
                        }}
                        type="button"
                        onClick={() => seekTo(cue.startSec)}
                        className={`w-full text-left rounded-xl px-3.5 py-2.5 transition-all font-reading-serif text-[17px] leading-[1.8] ${
                          isActive
                            ? 'bg-white dark:bg-[#1d2330] text-[#111827] dark:text-white shadow-sm ring-1 ring-[var(--accent-ring)]'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-white/5'
                        }`}
                      >
                        <ScriptureText text={cue.text} onOpenBibleRef={onOpenBibleRef} />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                {/* 6 Empty Stage Selector Strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {PRAYER_STAGE_DEFS.map((st, idx) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStageIdx(idx)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        idx === stageIdx
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                {/* Active Stage Empty/Uploaded Card */}
                <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#131720] p-5 sm:p-6 space-y-3 min-h-[180px] flex flex-col justify-center">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
                    {activeDef.label} · {activeDef.subtitle}
                  </p>
                  {stageIdx === 0 ? (
                    resolvedWorshipUrl ? (
                      <div className="space-y-2.5">
                        <p className="text-sm font-semibold flex items-center gap-2">
                          <Music className="h-4 w-4 text-[var(--accent)] shrink-0" />
                          <span>{prayerItem?.subtitle || 'Opening Worship Song'}</span>
                        </p>
                        <audio controls src={resolvedWorshipUrl} className="w-full" preload="metadata" />
                      </div>
                    ) : worshipSongLinkInfo?.mode === 'embed' && worshipSongLinkInfo.embedUrl ? (
                      <div className="space-y-2">
                        <p className="text-sm font-semibold flex items-center gap-2">
                          <Music className="h-4 w-4 text-[var(--accent)] shrink-0" />
                          <span>{prayerItem?.subtitle || 'Opening Worship Song'}</span>
                        </p>
                        <div className="w-full h-44 rounded-xl overflow-hidden bg-black">
                          <iframe
                            src={worshipSongLinkInfo.embedUrl}
                            title={prayerItem?.subtitle || 'Opening Worship Song'}
                            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                            className="w-full h-full border-0"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="text-sm text-slate-500 dark:text-slate-400 space-y-2">
                        <p>No worship song uploaded for {formatDisplayDate(selectedDate)} yet.</p>
                        {isOwner && (
                          <button
                            type="button"
                            onClick={openEditor}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            Upload Opening Worship Song
                          </button>
                        )}
                      </div>
                    )
                  ) : currentStageText ? (
                    <p className="font-reading-serif text-[17.5px] sm:text-[19px] leading-[1.82] text-[#1f1f1f] dark:text-slate-100 whitespace-pre-wrap">
                      <ScriptureText text={currentStageText} onOpenBibleRef={onOpenBibleRef} />
                    </p>
                  ) : (
                    <div className="text-sm text-slate-500 dark:text-slate-400 space-y-2">
                      <p>No {activeDef.shortLabel.toLowerCase()} text uploaded for {formatDisplayDate(selectedDate)} yet.</p>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={openEditor}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          Upload today&apos;s Daily Prayer text &amp; audio
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Bottom Progress Dots & Prev/Next Arrows */}
                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setStageIdx((i) => Math.max(0, i - 1))}
                    disabled={stageIdx === 0}
                    className="inline-flex items-center gap-1 rounded-full px-4 py-2 text-xs sm:text-sm font-medium bg-slate-100 dark:bg-slate-800 disabled:opacity-35 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Previous
                  </button>

                  <div className="flex items-center gap-1.5" aria-label="Prayer stages">
                    {PRAYER_STAGE_DEFS.map((st, idx) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setStageIdx(idx)}
                        aria-label={`Go to ${st.shortLabel}`}
                        className={`h-2 rounded-full transition-all ${
                          idx === stageIdx ? 'w-6 bg-[var(--accent)]' : 'w-2 bg-slate-300 dark:bg-slate-700'
                        }`}
                      />
                    ))}
                  </div>

                  {stageIdx < PRAYER_STAGE_DEFS.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => setStageIdx((i) => Math.min(PRAYER_STAGE_DEFS.length - 1, i + 1))}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-4 py-2 text-xs sm:text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] transition-colors"
                    >
                      Next
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setStageIdx(0)}
                      className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-medium hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restart
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* Collapsible Note Action */}
      <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <button
          type="button"
          onClick={() => setShowNotes((v) => !v)}
          className="w-full flex items-center justify-between text-left"
        >
          <div>
            <p className="font-display text-sm font-semibold">Notes</p>
            <p className="text-xs text-slate-500">Add a personal reflection for {formatDisplayDate(selectedDate)}</p>
          </div>
          <span className="text-xs font-medium text-[var(--accent)]">
            {showNotes ? 'Hide' : 'Add note'}
          </span>
        </button>

        {showNotes && (
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Write your reflection..."
              className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#14171d] px-4 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              {noteSaved ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5" />
                  Saved to your journal
                </span>
              ) : (
                <span className="text-xs text-slate-500">Private · Offline ready</span>
              )}
              <button
                type="button"
                onClick={() => void handleSaveNote()}
                disabled={savingNote || !note.trim()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-1.5 text-xs font-medium text-[var(--accent-fg)] disabled:opacity-45"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {savingNote ? 'Saving...' : 'Save Note'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
