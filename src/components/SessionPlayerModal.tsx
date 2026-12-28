import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  ChevronDown,
  Bookmark,
  BookmarkCheck,
  Download,
  CheckCircle2,
  Volume2,
  VolumeX,
  Timer,
  Repeat,
  FileDown,
  PenLine,
  Wind,
  X,
  AlignCenter,
  WifiOff,
  ExternalLink,
  SkipBack,
  SkipForward,
  Mic,
  Maximize2,
  Minimize2,
  Quote,
  Copy,
  ListMusic,
  Check,
  PictureInPicture2,
  Captions,
  FileText,
  Settings2,
} from 'lucide-react';
import type {
  ContentItem,
  JournalMood,
  MediaType,
  SavedQuote,
  UserPreferences,
} from '../types';
import {
  CATEGORY_MAP,
  formatBytes,
  formatDisplayDate,
  formatTime,
  isValidSafeHref,
  normalizeContentCategory,
  resolveMediaUrl,
} from '../types';
import {
  exportCuesToLrc,
  exportCuesToSrt,
  exportCuesToTxt,
  findActiveCueIndex,
  triggerTextDownload,
} from '../lib/transcriptParser';
import {
  isFirestoreMediaUrl,
  loadFirestoreMediaBlob,
  triggerBlobDownload,
} from '../lib/firestoreMedia';
import { SafeImage } from './SafeImage';
import { ScriptureText } from './ScriptureText';
import type { BibleRefTarget } from '../lib/bibleRefParser';
import { buildPhraseSegments, findActivePhraseIndex } from '../lib/phraseHighlight';
import { getOfflineMediaBlob } from '../lib/offlineCache';
import { resolveMediaLink, applyEmbedQuality, type VideoQualityChoice } from '../lib/mediaLinkResolver';
import {
  FloatingPiPFrame,
  clampPiPRect,
  computeDefaultPiPRect,
  type PiPRect,
} from './FloatingPiPFrame';

interface SessionPlayerModalProps {
  item: ContentItem;
  queueItems: ContentItem[];
  onSelectQueueItem: (item: ContentItem) => void;
  isOpen: boolean;
  onMinimize: () => void;
  onExpand?: () => void;
  onClose: () => void;
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  isBookmarked: boolean;
  onToggleBookmark: (item: ContentItem) => void;
  isSavedOffline: boolean;
  onToggleOffline: (item: ContentItem) => void;
  isCompleted: boolean;
  initialPositionSec: number;
  onSaveProgress: (item: ContentItem, positionSec: number, durationSec: number, completed: boolean) => void;
  onSaveJournal: (item: ContentItem, note: string, mood: JournalMood) => Promise<void>;
  onSaveQuote: (quote: Omit<SavedQuote, 'id' | 'savedAt'>) => void;
  onNext?: () => void;
  onPrev?: () => void;
  isSignedIn: boolean;
  onRequestSignIn: () => void;
  onPlaybackMeta?: (state: { isPlaying: boolean; currentTime: number; duration: number }) => void;
  externalToggleSignal?: number;
  onOpenBibleRef?: (target: BibleRefTarget) => void;
}

const SPEEDS = [0.75, 0.9, 1, 1.25, 1.5, 2];
const SLEEP_OPTIONS = [
  { label: 'Off', value: 0 },
  { label: '5 min', value: 5 },
  { label: '10 min', value: 10 },
  { label: '15 min', value: 15 },
  { label: '30 min', value: 30 },
  { label: 'End of session', value: -1 },
];

export function SessionPlayerModal({
  item,
  queueItems,
  onSelectQueueItem,
  isOpen,
  onMinimize,
  onExpand,
  onClose,
  prefs,
  onUpdatePrefs,
  isBookmarked,
  onToggleBookmark,
  isSavedOffline,
  onToggleOffline,
  isCompleted,
  initialPositionSec,
  onSaveProgress,
  onSaveJournal,
  onSaveQuote,
  onNext,
  onPrev,
  isSignedIn,
  onRequestSignIn,
  onPlaybackMeta,
  externalToggleSignal = 0,
  onOpenBibleRef,
}: SessionPlayerModalProps) {
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const cueRefs = useRef<Array<HTMLDivElement | null>>([]);
  const transcriptContainerRef = useRef<HTMLDivElement | null>(null);
  const autoScrollLockRef = useRef(false);
  const manualScrollResumeTimerRef = useRef<number | null>(null);
  const lastSavedRef = useRef(0);
  const synthTimerRef = useRef<number | null>(null);
  const smoothRafRef = useRef<number | null>(null);
  const lastSpokenCueRef = useRef(-1);

  const cues = useMemo(() => item.cues || [], [item.cues]);
  const isChunkedMedia = isFirestoreMediaUrl(item.mediaUrl);
  const [chunkBlobUrl, setChunkBlobUrl] = useState('');
  const [chunkBlob, setChunkBlob] = useState<Blob | null>(null);
  const [chunkLoadingPct, setChunkLoadingPct] = useState<number | null>(null);
  const [offlineBlobUrl, setOfflineBlobUrl] = useState('');

  // Resolve smart link info (Google Drive, Dropbox, GitHub, YouTube, Vimeo, SoundCloud, Spotify, MEGA, etc.)
  const linkInfo = useMemo(() => {
    if (isChunkedMedia) return null;
    const raw = resolveMediaUrl(item.mediaUrl, prefs.backendBaseUrl);
    return resolveMediaLink(raw);
  }, [isChunkedMedia, item.mediaUrl, prefs.backendBaseUrl]);

  // Check IndexedDB offline cache for external HTTPS sessions saved offline
  useEffect(() => {
    let active = true;
    let createdUrl = '';
    setOfflineBlobUrl('');
    if (isChunkedMedia || !item.id) return;
    void getOfflineMediaBlob(item.id).then((blob) => {
      if (!active || !blob || blob.size === 0) return;
      createdUrl = URL.createObjectURL(blob);
      setOfflineBlobUrl(createdUrl);
    });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [isChunkedMedia, item.id]);

  useEffect(() => {
    let active = true;
    let createdUrl = '';
    setChunkBlob(null);
    setChunkBlobUrl('');
    setChunkLoadingPct(null);
    if (!isChunkedMedia || !item.mediaUrl) return;
    setChunkLoadingPct(0);
    void loadFirestoreMediaBlob(item.mediaUrl, item.mimeType, (pct) => {
      if (active) setChunkLoadingPct(pct);
    })
      .then(({ blob }) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setChunkBlob(blob);
        setChunkBlobUrl(createdUrl);
        setChunkLoadingPct(null);
      })
      .catch(() => {
        if (active) {
          setChunkLoadingPct(null);
          setMediaError('Could not load this session audio. Check your internet connection.');
        }
      });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [isChunkedMedia, item.mediaUrl, item.mimeType]);

  const [proxyFallbackToEmbed, setProxyFallbackToEmbed] = useState(false);
  const [driveAttemptStage, setDriveAttemptStage] = useState<'proxy' | 'usercontent' | 'uc' | 'embed'>('proxy');
  const [proxyRetryCount, setProxyRetryCount] = useState(0);
  const driveStageHandledRef = useRef<string>('');
  const [probedMediaType, setProbedMediaType] = useState<'audio' | 'video' | null>(null);
  const [forceProxyStream, setForceProxyStream] = useState(false);
  const [selectedQuality, setSelectedQuality] = useState<VideoQualityChoice>('max');
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
  const [nativeResLabel, setNativeResLabel] = useState<string>('');
  const [qualityOptions, setQualityOptions] = useState<{ id: string; label: string; height: number; sizeBytes: number; url: string }[]>([]);
  const pendingQualityRestoreRef = useRef<{ time: number; shouldPlay: boolean } | null>(null);

  // Detect standalone Capacitor Android APK (https://localhost with no port and no configured backendBaseUrl)
  const isStandaloneApkNoServer = Boolean(
    typeof window !== 'undefined' &&
      !prefs.backendBaseUrl?.trim() &&
      ((window.location.hostname === 'localhost' && window.location.port === '') ||
        window.location.protocol === 'capacitor:' ||
        window.location.protocol === 'file:'),
  );

  // Extract Google Drive file ID so we can cleanly try proxy -> drive.usercontent -> drive.google.com/uc before ever falling back to iframe
  const googleDriveFileId = useMemo(() => {
    if (linkInfo?.provider !== 'Google Drive' || !linkInfo.originalUrl) return '';
    const m =
      linkInfo.originalUrl.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/) ||
      linkInfo.originalUrl.match(/\/d\/([a-zA-Z0-9_-]{10,})/) ||
      linkInfo.originalUrl.match(/[?&]id=([a-zA-Z0-9_-]{10,})/) ||
      linkInfo.url?.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
    return m?.[1] || '';
  }, [linkInfo?.provider, linkInfo?.originalUrl, linkInfo?.url]);

  const effectiveDriveStage: 'proxy' | 'usercontent' | 'uc' | 'embed' =
    linkInfo?.provider === 'Google Drive'
      ? driveAttemptStage === 'proxy' && isStandaloneApkNoServer
        ? 'usercontent'
        : driveAttemptStage
      : 'proxy';

  // Google Drive & Internet Archive /details/ stream natively through /api/media-proxy with HTTP Range support
  // If proxy fails (e.g. standalone APK without backend server or network blip), Google Drive tries usercontent & uc BEFORE iframe preview!
  const isServerExtractedCandidate = Boolean(
    !isChunkedMedia &&
      !offlineBlobUrl &&
      !isStandaloneApkNoServer &&
      linkInfo?.url &&
      /^https?:\/\//i.test(linkInfo.url) &&
      ((linkInfo.provider === 'Google Drive' && effectiveDriveStage === 'proxy') ||
        (linkInfo.provider === 'Internet Archive' && linkInfo.originalUrl.includes('/details/'))) &&
      !proxyFallbackToEmbed,
  );

  // Auto-detect real Google Drive video files that were accidentally saved as mediaType='audio'
  // (because Google Drive share links have no .mp4 extension!)
  useEffect(() => {
    let active = true;
    setProbedMediaType(null);
    if (
      item.mediaType !== 'audio' ||
      isChunkedMedia ||
      offlineBlobUrl ||
      isStandaloneApkNoServer ||
      linkInfo?.provider !== 'Google Drive' ||
      !linkInfo.url
    ) {
      return;
    }
    const probeUrl = resolveMediaUrl(`/api/media-probe?url=${encodeURIComponent(linkInfo.url)}`, prefs.backendBaseUrl);
    void fetch(probeUrl)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { mediaType?: 'video' | 'audio' | 'document' | null } | null) => {
        if (!active || !data) return;
        if (data.mediaType === 'video') {
          setProbedMediaType('video');
          setPipRect((curr) => ({
            ...computeDefaultPiPRect(16 / 9, true, 0),
            x: curr.x,
            y: curr.y,
          }));
        }
      })
      .catch(() => {
        // Leave original mediaType on probe failure
      });
    return () => {
      active = false;
    };
  }, [item.id, item.mediaType, isChunkedMedia, offlineBlobUrl, isStandaloneApkNoServer, linkInfo?.provider, linkInfo?.url, prefs.backendBaseUrl]);

  const effectiveMediaType: MediaType =
    item.mediaType === 'audio' && probedMediaType === 'video' ? 'video' : item.mediaType;

  // Fetch available real video resolutions for multi-resolution webpage links (e.g. Internet Archive)
  useEffect(() => {
    let active = true;
    setQualityOptions([]);
    if (
      effectiveMediaType !== 'video' ||
      isChunkedMedia ||
      offlineBlobUrl ||
      isStandaloneApkNoServer ||
      !linkInfo?.originalUrl ||
      !(linkInfo.provider === 'Internet Archive' && linkInfo.originalUrl.includes('/details/'))
    ) {
      return;
    }
    const qUrl = resolveMediaUrl(`/api/media-qualities?url=${encodeURIComponent(linkInfo.originalUrl)}`, prefs.backendBaseUrl);
    void fetch(qUrl)
      .then((r) => (r.ok ? r.json() : { options: [] }))
      .then((data: { options?: { id: string; label: string; height: number; sizeBytes: number; url: string }[] }) => {
        if (!active || !Array.isArray(data.options)) return;
        setQualityOptions(data.options);
      })
      .catch(() => {
        // Ignore quality probe errors; stream still defaults to highest quality
      });
    return () => {
      active = false;
    };
  }, [effectiveMediaType, isChunkedMedia, offlineBlobUrl, isStandaloneApkNoServer, linkInfo?.provider, linkInfo?.originalUrl, prefs.backendBaseUrl]);

  const isExternalDirectUrl = Boolean(
    !isChunkedMedia &&
      !offlineBlobUrl &&
      !isStandaloneApkNoServer &&
      linkInfo?.mode === 'direct' &&
      linkInfo?.url &&
      /^https?:\/\//i.test(linkInfo.url) &&
      !linkInfo.url.startsWith(typeof window !== 'undefined' ? window.location.origin : ''),
  );

  const shouldUseMediaProxy = Boolean(isServerExtractedCandidate || (forceProxyStream && isExternalDirectUrl));

  const [resolvedEmbedOverride, setResolvedEmbedOverride] = useState<string>('');

  // Resolve SoundCloud (incl. on.soundcloud.com short links) via official oEmbed so the widget never refuses
  useEffect(() => {
    let active = true;
    setResolvedEmbedOverride('');
    if (isChunkedMedia || offlineBlobUrl || isStandaloneApkNoServer || linkInfo?.provider !== 'SoundCloud' || !linkInfo?.originalUrl) {
      return;
    }
    const embedApi = resolveMediaUrl(`/api/resolve-embed?url=${encodeURIComponent(linkInfo.originalUrl)}`, prefs.backendBaseUrl);
    void fetch(embedApi)
      .then((r) => (r.ok ? r.json() : { embedUrl: '' }))
      .then((data: { embedUrl?: string }) => {
        if (active && data.embedUrl) {
          setResolvedEmbedOverride(data.embedUrl);
        }
      })
      .catch(() => {
        // Keep default embed URL fallback
      });
    return () => {
      active = false;
    };
  }, [isChunkedMedia, offlineBlobUrl, isStandaloneApkNoServer, linkInfo?.provider, linkInfo?.originalUrl, prefs.backendBaseUrl]);

  const resolvedMediaUrl = useMemo(() => {
    if (isChunkedMedia) return chunkBlobUrl;
    if (offlineBlobUrl) return offlineBlobUrl;
    if (shouldUseMediaProxy && linkInfo?.url) {
      const qParam = effectiveMediaType === 'video' && selectedQuality !== 'max' ? `&quality=${encodeURIComponent(selectedQuality)}` : '&quality=max';
      const hintParam = `&hint=${encodeURIComponent(effectiveMediaType)}`;
      const retryParam = proxyRetryCount > 0 ? `&_r=${proxyRetryCount}` : '';
      return resolveMediaUrl(`/api/media-proxy?url=${encodeURIComponent(linkInfo.url)}${qParam}${hintParam}${retryParam}`, prefs.backendBaseUrl);
    }
    if (linkInfo?.provider === 'Google Drive' && googleDriveFileId) {
      if (effectiveDriveStage === 'uc') {
        return `https://drive.google.com/uc?export=download&confirm=t&id=${encodeURIComponent(googleDriveFileId)}`;
      }
      if (effectiveDriveStage === 'usercontent') {
        return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(googleDriveFileId)}&export=download&confirm=t`;
      }
    }
    return linkInfo?.url || resolveMediaUrl(item.mediaUrl, prefs.backendBaseUrl);
  }, [isChunkedMedia, chunkBlobUrl, offlineBlobUrl, shouldUseMediaProxy, linkInfo, googleDriveFileId, effectiveDriveStage, effectiveMediaType, item.mediaUrl, prefs.backendBaseUrl, selectedQuality, proxyRetryCount]);

  const activeEmbedUrl = useMemo(() => {
    const baseEmbed = resolvedEmbedOverride || linkInfo?.embedUrl;
    if (!baseEmbed) return undefined;
    return effectiveMediaType === 'video'
      ? applyEmbedQuality(baseEmbed, linkInfo?.provider, selectedQuality)
      : baseEmbed;
  }, [resolvedEmbedOverride, linkInfo?.embedUrl, linkInfo?.provider, effectiveMediaType, selectedQuality]);

  const resolvedDownloadUrl = useMemo(() => {
    if (isChunkedMedia) return chunkBlobUrl;
    if (offlineBlobUrl) return offlineBlobUrl;
    return resolveMediaUrl(item.downloadUrl, prefs.backendBaseUrl);
  }, [isChunkedMedia, chunkBlobUrl, offlineBlobUrl, item.downloadUrl, prefs.backendBaseUrl]);

  const isEmbedMode = Boolean(
    !isChunkedMedia &&
      !offlineBlobUrl &&
      !isServerExtractedCandidate &&
      (proxyFallbackToEmbed || linkInfo?.mode === 'embed') &&
      activeEmbedUrl,
  );
  const isBrowserOnlyLink = Boolean(!isChunkedMedia && !offlineBlobUrl && (linkInfo?.mode === 'mega' || linkInfo?.mode === 'browser'));

  const hasRealMedia = Boolean(
    isChunkedMedia
      ? chunkBlobUrl
      : offlineBlobUrl
        ? true
        : !isEmbedMode && !isBrowserOnlyLink && resolvedMediaUrl && (isValidSafeHref(resolvedMediaUrl) || resolvedMediaUrl.includes('/api/media-proxy')),
  );
  const isVideo = effectiveMediaType === 'video' && hasRealMedia;
  const isVideoEmbed = effectiveMediaType === 'video' && isEmbedMode && Boolean(activeEmbedUrl);
  const isGoogleDriveProxyCandidate = isServerExtractedCandidate;
  const isAudio = effectiveMediaType === 'audio' && hasRealMedia;
  const isDocument = effectiveMediaType === 'document';
  const isTemplatePreview = !hasRealMedia && !isEmbedMode && !isBrowserOnlyLink && !isChunkedMedia && !isDocument && cues.length > 0;

  // Atomic Google Drive fallback guard so <source onError> and <video onError> can never double-fire and skip stages
  const advanceGoogleDriveStage = useCallback(
    (failedStage: 'proxy' | 'usercontent' | 'uc', isTransientNetworkError = false): boolean => {
      if (linkInfo?.provider !== 'Google Drive' || isChunkedMedia || offlineBlobUrl) return false;
      const stageToken = `${item.id}:${failedStage}:${proxyRetryCount}`;
      if (driveStageHandledRef.current === stageToken) return true;
      driveStageHandledRef.current = stageToken;

      if (failedStage === 'proxy') {
        if (proxyRetryCount < 1 && (isTransientNetworkError || !isStandaloneApkNoServer)) {
          setProxyRetryCount((c) => c + 1);
          setMediaError('');
          return true;
        }
        setDriveAttemptStage('usercontent');
        setMediaError('');
        return true;
      }
      if (failedStage === 'usercontent' && googleDriveFileId) {
        setDriveAttemptStage('uc');
        setMediaError('');
        return true;
      }
      if (linkInfo.embedUrl && !proxyFallbackToEmbed) {
        setDriveAttemptStage('embed');
        setProxyFallbackToEmbed(true);
        setMediaError('');
        return true;
      }
      return false;
    },
    [linkInfo?.provider, linkInfo?.embedUrl, isChunkedMedia, offlineBlobUrl, item.id, proxyRetryCount, isStandaloneApkNoServer, googleDriveFileId, proxyFallbackToEmbed],
  );

  const estimatedDuration = useMemo(() => {
    if (item.durationSec > 0) return item.durationSec;
    if (cues.length > 0) return cues[cues.length - 1].endSec;
    return 0;
  }, [item.durationSec, cues]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(Math.min(initialPositionSec, estimatedDuration || initialPositionSec));
  const [duration, setDuration] = useState(estimatedDuration);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [loop, setLoop] = useState(false);
  const [followScroll, setFollowScroll] = useState(prefs.autoScroll);
  const [focusMode, setFocusMode] = useState(false);
  const [sleepMinutes, setSleepMinutes] = useState(0);
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [useSpeechPreview, setUseSpeechPreview] = useState(false);
  const [panel, setPanel] = useState<'none' | 'sleep' | 'export' | 'journal' | 'queue'>('none');
  const [journalNote, setJournalNote] = useState('');
  const [journalMood, setJournalMood] = useState<JournalMood>('peaceful');
  const [journalSaving, setJournalSaving] = useState(false);
  const [journalSavedBanner, setJournalSavedBanner] = useState(false);
  const [copiedCueId, setCopiedCueId] = useState<string | null>(null);
  const [savedCueId, setSavedCueId] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState('');
  const videoSlotRef = useRef<HTMLDivElement | null>(null);
  const [videoAspect, setVideoAspect] = useState(16 / 9);
  const [slotBox, setSlotBox] = useState<PiPRect | null>(null);
  const [pipSizeStep, setPipSizeStep] = useState<0 | 1 | 2>(1);
  const [pipRect, setPipRect] = useState<PiPRect>(() => computeDefaultPiPRect(16 / 9, item.mediaType === 'video', 1));
  const [isNativePiP, setIsNativePiP] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [showCaptions, setShowCaptions] = useState(true);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const hideControlsTimerRef = useRef<number | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);

  const canNativePiP =
    typeof document !== 'undefined' &&
    (Boolean((document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled) ||
      (typeof HTMLVideoElement !== 'undefined' &&
        'webkitSetPresentationMode' in HTMLVideoElement.prototype));

  const clearHideControlsTimer = useCallback(() => {
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  }, []);

  const revealControlsTemporarily = useCallback(
    (forceShow = true) => {
      clearHideControlsTimer();
      if (forceShow) setControlsVisible(true);
      hideControlsTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 4000);
    },
    [clearHideControlsTimer],
  );

  useEffect(() => {
    if (!isVideo || !isPlaying || qualityMenuOpen) {
      clearHideControlsTimer();
      setControlsVisible(true);
      return;
    }
    revealControlsTemporarily(true);
    return () => clearHideControlsTimer();
  }, [isVideo, isPlaying, qualityMenuOpen, clearHideControlsTimer, revealControlsTemporarily]);

  useEffect(() => {
    setIsPlaying(false);
    setMediaError('');
    setProxyFallbackToEmbed(false);
    setDriveAttemptStage('proxy');
    setProxyRetryCount(0);
    driveStageHandledRef.current = '';
    setProbedMediaType(null);
    setForceProxyStream(false);
    setSelectedQuality('max');
    setQualityMenuOpen(false);
    setNativeResLabel('');
    pendingQualityRestoreRef.current = null;
    setControlsVisible(true);
    setTranscriptOpen(false);
    setVideoAspect(16 / 9);
    setSlotBox(null);
    setPipRect(computeDefaultPiPRect(16 / 9, item.mediaType === 'video', pipSizeStep));
    const startPos = isCompleted ? 0 : Math.min(initialPositionSec, Math.max(0, estimatedDuration - 2));
    setCurrentTime(startPos);
    setDuration(estimatedDuration);
    lastSpokenCueRef.current = -1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, [item.id]);

  // Keep the single <video> element aligned pixel-for-pixel over its full-player slot
  useEffect(() => {
    if (!isVideo || !isOpen || focusMode) {
      setSlotBox(null);
      return;
    }
    const updateSlot = () => {
      const el = videoSlotRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width > 10 && r.height > 10) {
        setSlotBox({
          x: Math.round(r.left),
          y: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
        });
      }
    };
    updateSlot();
    const raf1 = requestAnimationFrame(updateSlot);
    const t1 = window.setTimeout(updateSlot, 120);
    const t2 = window.setTimeout(updateSlot, 320);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSlot) : null;
    const scrollParent = videoSlotRef.current?.closest('.overflow-y-auto') || null;
    if (ro && videoSlotRef.current) ro.observe(videoSlotRef.current);
    window.addEventListener('resize', updateSlot);
    scrollParent?.addEventListener('scroll', updateSlot, { passive: true });
    return () => {
      cancelAnimationFrame(raf1);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      ro?.disconnect();
      window.removeEventListener('resize', updateSlot);
      scrollParent?.removeEventListener('scroll', updateSlot);
    };
  }, [isVideo, isOpen, focusMode, videoAspect, panel, transcriptOpen]);

  const handleCyclePiPSize = useCallback(() => {
    setPipSizeStep((prev) => {
      const next = ((prev + 1) % 3) as 0 | 1 | 2;
      setPipRect((curr) => {
        const sized = computeDefaultPiPRect(videoAspect, isVideo, next);
        return clampPiPRect({ x: curr.x + curr.width - sized.width, y: curr.y + curr.height - sized.height, width: sized.width, height: sized.height }, isVideo ? 148 : 200, isVideo ? 88 : 82);
      });
      return next;
    });
  }, [videoAspect, isVideo]);

  const handleToggleNativePiP = useCallback(async () => {
    const videoEl = mediaRef.current;
    if (!isVideo || !videoEl || !(videoEl instanceof HTMLVideoElement)) return;
    try {
      const doc = document as Document & {
        pictureInPictureElement?: Element | null;
        exitPictureInPicture?: () => Promise<void>;
      };
      if (doc.pictureInPictureElement === videoEl) {
        await doc.exitPictureInPicture?.();
      } else if (typeof videoEl.requestPictureInPicture === 'function') {
        await videoEl.requestPictureInPicture();
      } else {
        const safariVideo = videoEl as HTMLVideoElement & {
          webkitPresentationMode?: string;
          webkitSetPresentationMode?: (mode: string) => void;
        };
        if (typeof safariVideo.webkitSetPresentationMode === 'function') {
          safariVideo.webkitSetPresentationMode(
            safariVideo.webkitPresentationMode === 'picture-in-picture'
              ? 'inline'
              : 'picture-in-picture',
          );
        }
      }
    } catch {
      // Ignore browser-blocked PiP requests when gesture is required
    }
  }, [isVideo]);

  const showFloatingPiP = !isOpen || (isVideo && focusMode);
  const dockVideoInModal = isVideo && isOpen && !focusMode;

  useEffect(() => {
    const el = mediaRef.current;
    if (!isVideo || !(el instanceof HTMLVideoElement)) return;
    // Hint Chrome / Android Chrome to allow automatic system PiP when leaving the app
    try {
      (el as HTMLVideoElement & { autoPictureInPicture?: boolean }).autoPictureInPicture = true;
    } catch {
      // Ignore unsupported browsers
    }
    const onEnter = () => setIsNativePiP(true);
    const onLeave = () => setIsNativePiP(false);
    el.addEventListener('enterpictureinpicture', onEnter);
    el.addEventListener('leavepictureinpicture', onLeave);

    // Best-effort automatic OS Picture-in-Picture when user leaves the app while video is playing
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && !el.paused && !document.pictureInPictureElement) {
        if (typeof el.requestPictureInPicture === 'function') {
          void el.requestPictureInPicture().catch(() => undefined);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Register Chromium automatic enterpictureinpicture MediaSession handler (triggers when pressing Home/switching apps)
    try {
      if ('mediaSession' in navigator) {
        navigator.mediaSession.setActionHandler('enterpictureinpicture' as MediaSessionAction, () => {
          if (typeof el.requestPictureInPicture === 'function' && !document.pictureInPictureElement) {
            void el.requestPictureInPicture().catch(() => undefined);
          }
        });
      }
    } catch {
      // Unsupported MediaSession action
    }

    return () => {
      el.removeEventListener('enterpictureinpicture', onEnter);
      el.removeEventListener('leavepictureinpicture', onLeave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      try {
        if ('mediaSession' in navigator) {
          navigator.mediaSession.setActionHandler('enterpictureinpicture' as MediaSessionAction, null);
        }
      } catch {
        // Ignore
      }
    };
  }, [isVideo, resolvedMediaUrl]);

  useEffect(() => {
    if (mediaRef.current) {
      mediaRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    return () => {
      if (synthTimerRef.current) window.clearInterval(synthTimerRef.current);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (sleepMinutes <= 0) {
      setSleepEndsAt(null);
      return;
    }
    const endAt = Date.now() + sleepMinutes * 60 * 1000;
    setSleepEndsAt(endAt);
    const id = window.setInterval(() => {
      if (Date.now() >= endAt) {
        setIsPlaying(false);
        mediaRef.current?.pause();
        setSleepMinutes(0);
        setSleepEndsAt(null);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepMinutes]);

  useEffect(() => {
    onPlaybackMeta?.({ isPlaying, currentTime, duration });
  }, [isPlaying, currentTime, duration, onPlaybackMeta]);

  const speakCue = useCallback((idx: number) => {
    if (!useSpeechPreview || !isTemplatePreview || idx < 0 || idx >= cues.length) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (lastSpokenCueRef.current === idx) return;
    lastSpokenCueRef.current = idx;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(cues[idx].text);
    utter.rate = Math.min(1.5, Math.max(0.75, playbackRate * 0.94));
    utter.volume = isMuted ? 0 : 0.95;
    window.speechSynthesis.speak(utter);
  }, [useSpeechPreview, isTemplatePreview, cues, playbackRate, isMuted]);

  useEffect(() => {
    if (!isTemplatePreview || !isPlaying) {
      if (synthTimerRef.current) {
        window.clearInterval(synthTimerRef.current);
        synthTimerRef.current = null;
      }
      if (!isPlaying && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      return;
    }

    const activeIdx = findActiveCueIndex(cues, currentTime);
    speakCue(activeIdx);

    synthTimerRef.current = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = prev + 0.1 * playbackRate;
        const maxDur = duration || estimatedDuration || 60;
        const nextCueIdx = findActiveCueIndex(cues, next);
        if (nextCueIdx !== lastSpokenCueRef.current) {
          speakCue(nextCueIdx);
        }
        if (next >= maxDur) {
          onSaveProgress(item, maxDur, maxDur, true);
          if (loop) {
            lastSpokenCueRef.current = -1;
            return 0;
          }
          setIsPlaying(false);
          if (prefs.autoAdvance && onNext && sleepMinutes !== -1) {
            setTimeout(() => onNext(), 900);
          }
          return maxDur;
        }
        return next;
      });
    }, 100);

    return () => {
      if (synthTimerRef.current) {
        window.clearInterval(synthTimerRef.current);
        synthTimerRef.current = null;
      }
    };
  }, [isTemplatePreview, isPlaying, playbackRate, duration, estimatedDuration, loop, cues, speakCue, item, onSaveProgress, prefs.autoAdvance, onNext, sleepMinutes]);

  // 60fps requestAnimationFrame clock for flawless gliding word-by-word highlight on real audio/video
  useEffect(() => {
    if (!hasRealMedia || !isPlaying) {
      if (smoothRafRef.current) {
        cancelAnimationFrame(smoothRafRef.current);
        smoothRafRef.current = null;
      }
      return;
    }
    const tick = () => {
      if (mediaRef.current && !mediaRef.current.paused) {
        setCurrentTime(mediaRef.current.currentTime);
      }
      smoothRafRef.current = requestAnimationFrame(tick);
    };
    smoothRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (smoothRafRef.current) {
        cancelAnimationFrame(smoothRafRef.current);
        smoothRafRef.current = null;
      }
    };
  }, [hasRealMedia, isPlaying]);

  const activeCueIndex = useMemo(() => findActiveCueIndex(cues, currentTime), [cues, currentTime]);

  const scrollCueIntoView = useCallback(
    (idx: number, instant = false) => {
      const container = transcriptContainerRef.current;
      const el = cueRefs.current[idx];
      if (!container || !el) return;
      const cRect = container.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      // Keep the active highlighted paragraph comfortably in the upper-middle (~26% from top)
      // so the previous context line stays visible above and upcoming lines remain visible below.
      const anchorOffset = Math.min(container.clientHeight * 0.26, 130);
      const targetTop = container.scrollTop + (eRect.top - cRect.top) - anchorOffset;
      container.scrollTo({
        top: Math.max(0, targetTop),
        behavior: instant || !prefs.animationsEnabled ? 'auto' : 'smooth',
      });
    },
    [prefs.animationsEnabled],
  );

  const scheduleAutoFollowResume = useCallback(() => {
    if (manualScrollResumeTimerRef.current !== null) {
      window.clearTimeout(manualScrollResumeTimerRef.current);
    }
    manualScrollResumeTimerRef.current = window.setTimeout(() => {
      autoScrollLockRef.current = false;
      setFollowScroll(true);
      manualScrollResumeTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (manualScrollResumeTimerRef.current !== null) {
        window.clearTimeout(manualScrollResumeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen || !followScroll || autoScrollLockRef.current) return;
    if (activeCueIndex < 0) return;
    const raf = requestAnimationFrame(() => {
      scrollCueIntoView(activeCueIndex, false);
    });
    return () => cancelAnimationFrame(raf);
  }, [activeCueIndex, isOpen, followScroll, focusMode, isPlaying, scrollCueIntoView]);

  useEffect(() => {
    if (currentTime <= 1) return;
    if (Math.abs(currentTime - lastSavedRef.current) >= 10) {
      lastSavedRef.current = currentTime;
      const done = duration > 0 && currentTime >= duration * 0.92;
      onSaveProgress(item, currentTime, duration, done);
    }
  }, [currentTime, duration, item, onSaveProgress]);

  const togglePlay = useCallback(async () => {
    if (isDocument && !hasRealMedia) return;
    if (hasRealMedia && mediaRef.current) {
      if (isPlaying) {
        mediaRef.current.pause();
        setIsPlaying(false);
      } else {
        try {
          await mediaRef.current.play();
          setIsPlaying(true);
          setMediaError('');
        } catch {
          if (resolvedMediaUrl.startsWith('/api/')) {
            setMediaError('This audio is stored on the web server. Add your live server URL in Settings → Remote Media Server, or use a direct HTTPS link in Owner Studio.');
          } else {
            setMediaError('Could not stream audio. Check your connection or save it offline.');
          }
        }
      }
    } else if (isTemplatePreview) {
      if (!isPlaying && currentTime >= (duration || estimatedDuration) - 0.5) {
        setCurrentTime(0);
        lastSpokenCueRef.current = -1;
      }
      setIsPlaying((p) => !p);
    }
  }, [isDocument, hasRealMedia, isPlaying, currentTime, isTemplatePreview, duration, estimatedDuration]);

  const prevSignalRef = useRef(externalToggleSignal);
  useEffect(() => {
    if (externalToggleSignal !== prevSignalRef.current) {
      prevSignalRef.current = externalToggleSignal;
      void togglePlay();
    }
  }, [externalToggleSignal, togglePlay]);

  const seekTo = useCallback((sec: number) => {
    const maxD = duration || estimatedDuration || 0;
    const clamped = Math.max(0, maxD > 0 ? Math.min(maxD, sec) : sec);
    setCurrentTime(clamped);
    lastSpokenCueRef.current = -1;
    autoScrollLockRef.current = false;
    setFollowScroll(true);
    if (hasRealMedia && mediaRef.current) {
      mediaRef.current.currentTime = clamped;
    }
  }, [duration, estimatedDuration, hasRealMedia]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    try {
      const safeCat = CATEGORY_MAP[normalizeContentCategory(item.category)];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: item.title,
        artist: item.speaker || safeCat.label,
        album: safeCat.label,
        artwork: item.coverImageUrl
          ? [{ src: item.coverImageUrl, sizes: '512x512', type: 'image/jpeg' }]
          : [{ src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' }],
      });
      navigator.mediaSession.setActionHandler('play', () => void togglePlay());
      navigator.mediaSession.setActionHandler('pause', () => void togglePlay());
      navigator.mediaSession.setActionHandler('seekbackward', () => seekTo(currentTime - 15));
      navigator.mediaSession.setActionHandler('seekforward', () => seekTo(currentTime + 15));
      if (onNext) navigator.mediaSession.setActionHandler('nexttrack', onNext);
      if (onPrev) navigator.mediaSession.setActionHandler('previoustrack', onPrev);
    } catch {
      // Ignore partial MediaSession support
    }
  }, [item, togglePlay, seekTo, currentTime, onNext, onPrev]);

  const handleSelectQuality = useCallback(
    (next: VideoQualityChoice) => {
      if (next !== selectedQuality && mediaRef.current && hasRealMedia && qualityOptions.length > 1) {
        pendingQualityRestoreRef.current = {
          time: mediaRef.current.currentTime || currentTime,
          shouldPlay: isPlaying,
        };
      }
      setSelectedQuality(next);
      setQualityMenuOpen(false);
      revealControlsTemporarily(true);
    },
    [selectedQuality, hasRealMedia, qualityOptions.length, currentTime, isPlaying, revealControlsTemporarily],
  );

  const activeQualityBadge = useMemo(() => {
    if (selectedQuality === 'max') {
      if (qualityOptions.length > 0 && qualityOptions[0].label) return qualityOptions[0].label;
      if (nativeResLabel) return nativeResLabel;
      return 'HD';
    }
    return selectedQuality === '2160' ? '4K' : `${selectedQuality}p`;
  }, [selectedQuality, qualityOptions, nativeResLabel]);

  const handleMediaTimeUpdate = () => {
    if (!mediaRef.current) return;
    setCurrentTime(mediaRef.current.currentTime);
    if (Number.isFinite(mediaRef.current.duration) && mediaRef.current.duration > 0) {
      setDuration(mediaRef.current.duration);
    }
    if (mediaRef.current instanceof HTMLVideoElement && mediaRef.current.videoWidth > 0 && mediaRef.current.videoHeight > 0) {
      const vw = mediaRef.current.videoWidth;
      const vh = mediaRef.current.videoHeight;
      const shortSide = Math.min(vw, vh);
      const resLabel = shortSide >= 2160 ? '4K' : shortSide >= 1440 ? '1440p' : shortSide >= 1000 ? '1080p' : shortSide >= 700 ? '720p' : shortSide >= 460 ? '480p' : shortSide >= 340 ? '360p' : `${shortSide}p`;
      setNativeResLabel((prev) => (prev === resLabel ? prev : resLabel));
      const nextRatio = Math.min(2.6, Math.max(0.42, vw / vh));
      setVideoAspect((prev) => {
        if (Math.abs(prev - nextRatio) < 0.02) return prev;
        setPipRect(computeDefaultPiPRect(nextRatio, true, pipSizeStep));
        return nextRatio;
      });
    }
    if (pendingQualityRestoreRef.current && mediaRef.current.readyState >= 1) {
      const restore = pendingQualityRestoreRef.current;
      pendingQualityRestoreRef.current = null;
      try {
        mediaRef.current.currentTime = restore.time;
      } catch {
        // Ignore seek errors before buffer ready
      }
      if (restore.shouldPlay) {
        void mediaRef.current.play().catch(() => {});
      }
    }
  };

  const handleMediaEnded = () => {
    setIsPlaying(false);
    onSaveProgress(item, duration, duration, true);
    if (loop && mediaRef.current) {
      mediaRef.current.currentTime = 0;
      void mediaRef.current.play().catch(() => {});
      setIsPlaying(true);
      return;
    }
    if (sleepMinutes === -1) {
      setSleepMinutes(0);
      return;
    }
    if (prefs.autoAdvance && onNext) {
      setTimeout(() => onNext(), 800);
    }
  };

  const handleJournalSubmit = async () => {
    if (!journalNote.trim()) return;
    setJournalSaving(true);
    try {
      await onSaveJournal(item, journalNote.trim(), journalMood);
      setJournalNote('');
      setJournalSavedBanner(true);
      setTimeout(() => setJournalSavedBanner(false), 3000);
    } finally {
      setJournalSaving(false);
    }
  };

  const handleCopyCue = async (cueId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(
        `${text}${item.scriptureRef ? ` — ${item.scriptureRef}` : ''}`,
      );
      setCopiedCueId(cueId);
      setTimeout(() => setCopiedCueId(null), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleSaveCueQuote = (cueId: string, text: string, label?: string) => {
    onSaveQuote({
      text,
      label,
      sourceTitle: item.title,
      scriptureRef: item.scriptureRef,
    });
    setSavedCueId(cueId);
    setTimeout(() => setSavedCueId(null), 1800);
  };

  const cat = CATEGORY_MAP[normalizeContentCategory(item.category)];
  const readingFontClass = prefs.fontFamily === 'serif' ? 'font-reading-serif' : 'font-reading-sans';
  const readingSizeClass =
    prefs.fontSize === 'sm'
      ? 'text-[16px] leading-[1.75]'
      : prefs.fontSize === 'lg'
        ? 'text-[21px] leading-[1.82]'
        : prefs.fontSize === 'xl'
          ? 'text-[25px] leading-[1.78]'
          : 'text-[18.5px] leading-[1.8]';

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <>
      {isAudio && (
        <audio
          key={`audio-${item.id}-${effectiveDriveStage}-${proxyRetryCount}-${forceProxyStream ? 'p' : 'd'}`}
          ref={(el) => {
            if (!isVideo) mediaRef.current = el;
          }}
          src={resolvedMediaUrl}
          preload="metadata"
          muted={isMuted}
          loop={loop}
          onTimeUpdate={handleMediaTimeUpdate}
          onLoadedMetadata={handleMediaTimeUpdate}
          onEnded={handleMediaEnded}
          onError={(e) => {
            // Never fall back on benign browser abort (MEDIA_ERR_ABORTED === 1)
            const errCode = e.currentTarget.error?.code;
            if (errCode === 1) return;
            if (effectiveDriveStage !== 'embed' && advanceGoogleDriveStage(effectiveDriveStage, errCode === 2)) {
              return;
            }
            if (isGoogleDriveProxyCandidate && linkInfo?.embedUrl) {
              setProxyFallbackToEmbed(true);
              setMediaError('');
              return;
            }
            if (!forceProxyStream && isExternalDirectUrl) {
              setForceProxyStream(true);
              setMediaError('');
              return;
            }
            if (linkInfo?.originalUrl && /^https?:\/\//i.test(linkInfo.originalUrl) && !proxyFallbackToEmbed && !isStandaloneApkNoServer) {
              const api = resolveMediaUrl(`/api/resolve-embed?url=${encodeURIComponent(linkInfo.originalUrl)}`, prefs.backendBaseUrl);
              void fetch(api)
                .then((r) => (r.ok ? r.json() : { embedUrl: '' }))
                .then((data: { embedUrl?: string }) => {
                  if (data.embedUrl) {
                    setResolvedEmbedOverride(data.embedUrl);
                    setProxyFallbackToEmbed(true);
                    setMediaError('');
                  } else {
                    setMediaError('This link blocked direct audio streaming. Use Open Source Link below or choose a direct MP3/Google Drive/Archive.org link.');
                  }
                })
                .catch(() => setMediaError('Audio file could not be loaded.'));
              return;
            }
            setMediaError('Audio file could not be loaded.');
          }}
        />
      )}

      {/* Single persistent <video> element: docked inside full player OR floating seamlessly in PiP (supports 1:1, 16:9, 3:4, 4:3, 9:16 & all ratios) */}
      {isVideo && (
        <div
          ref={videoContainerRef}
          style={
            dockVideoInModal
              ? slotBox
                ? {
                    position: 'fixed',
                    left: 0,
                    top: 0,
                    transform: `translate3d(${slotBox.x}px, ${slotBox.y}px, 0)`,
                    width: `${slotBox.width}px`,
                    height: `${slotBox.height}px`,
                    zIndex: 55,
                    willChange: 'transform',
                  }
                : {
                    position: 'fixed',
                    left: '-9999px',
                    top: '-9999px',
                    width: '1px',
                    height: '1px',
                  }
              : {
                  position: 'fixed',
                  left: 0,
                  top: 0,
                  transform: `translate3d(${pipRect.x}px, ${pipRect.y}px, 0)`,
                  width: `${pipRect.width}px`,
                  height: `${pipRect.height}px`,
                  zIndex: 59,
                  willChange: 'transform',
                }
          }
          className={`overflow-hidden bg-black select-none ${
            dockVideoInModal ? 'rounded-2xl shadow-lg' : 'rounded-2xl shadow-2xl pointer-events-none'
          }`}
        >
          <video
            key={`video-${item.id}-${effectiveDriveStage}-${proxyRetryCount}-${forceProxyStream ? 'p' : 'd'}`}
            ref={(el) => {
              mediaRef.current = el;
            }}
            src={effectiveDriveStage === 'usercontent' || effectiveDriveStage === 'uc' ? undefined : resolvedMediaUrl}
            poster={item.coverImageUrl || cat.defaultCover}
            controls={false}
            playsInline
            preload="metadata"
            muted={isMuted}
            loop={loop}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onTimeUpdate={handleMediaTimeUpdate}
            onLoadedMetadata={handleMediaTimeUpdate}
            onEnded={handleMediaEnded}
            onError={(e) => {
              // Never fall back on benign browser abort (MEDIA_ERR_ABORTED === 1)
              const errCode = e.currentTarget.error?.code;
              if (errCode === 1) return;
              if (effectiveDriveStage !== 'embed' && advanceGoogleDriveStage(effectiveDriveStage, errCode === 2)) {
                return;
              }
              if (isGoogleDriveProxyCandidate && linkInfo?.embedUrl) {
                setProxyFallbackToEmbed(true);
                setMediaError('');
                return;
              }
              if (!forceProxyStream && isExternalDirectUrl) {
                setForceProxyStream(true);
                setMediaError('');
                return;
              }
              if (linkInfo?.originalUrl && /^https?:\/\//i.test(linkInfo.originalUrl) && !proxyFallbackToEmbed && !isStandaloneApkNoServer) {
                const api = resolveMediaUrl(`/api/resolve-embed?url=${encodeURIComponent(linkInfo.originalUrl)}`, prefs.backendBaseUrl);
                void fetch(api)
                  .then((r) => (r.ok ? r.json() : { embedUrl: '' }))
                  .then((data: { embedUrl?: string }) => {
                    if (data.embedUrl) {
                      setResolvedEmbedOverride(data.embedUrl);
                      setProxyFallbackToEmbed(true);
                      setMediaError('');
                    } else {
                      setMediaError('This link blocked direct video streaming. Use Open Source Link below or choose a direct MP4/Google Drive/YouTube/Archive.org link.');
                    }
                  })
                  .catch(() => setMediaError('Video file could not be loaded.'));
                return;
              }
              setMediaError('Video file could not be loaded.');
            }}
            className="w-full h-full object-contain bg-black"
          >
            {(effectiveDriveStage === 'usercontent' || effectiveDriveStage === 'uc') && (
              <source
                src={resolvedMediaUrl}
                type="video/mp4"
                onError={() => {
                  advanceGoogleDriveStage(effectiveDriveStage, false);
                }}
              />
            )}
          </video>

          {/* Tap-to-toggle overlay + custom auto-hiding controls (4s) */}
          {dockVideoInModal && (
            <>
              <button
                type="button"
                aria-label={controlsVisible ? 'Hide video controls' : 'Show video controls'}
                onClick={() => {
                  if (qualityMenuOpen) {
                    setQualityMenuOpen(false);
                    revealControlsTemporarily(true);
                    return;
                  }
                  if (controlsVisible && isPlaying) {
                    clearHideControlsTimer();
                    setControlsVisible(false);
                  } else {
                    revealControlsTemporarily(true);
                  }
                }}
                className="absolute inset-0 z-10 w-full h-full cursor-pointer bg-transparent"
              />

              {/* Bottom Synchronized Caption Overlay (stays visible even when controls auto-hide!) */}
              {showCaptions && cues.length > 0 && activeCueIndex >= 0 && cues[activeCueIndex] && (
                <div
                  className={`pointer-events-none absolute left-2.5 right-2.5 z-20 flex justify-center transition-all duration-300 ${
                    controlsVisible ? 'bottom-16' : 'bottom-3'
                  }`}
                >
                  <div className="max-w-[95%] rounded-xl bg-black/75 backdrop-blur-sm px-3.5 py-1.5 text-center shadow-lg">
                    <p className="text-xs sm:text-sm font-medium leading-snug text-white">
                      {(() => {
                        const activeCue = cues[activeCueIndex];
                        const cueDur = Math.max(0.5, activeCue.endSec - activeCue.startSec);
                        const cuePct = Math.max(0, Math.min(100, ((currentTime - activeCue.startSec) / cueDur) * 100));
                        const phrases = buildPhraseSegments(activeCue.text);
                        if (phrases.length <= 1) return activeCue.text;
                        const activePhraseIdx = findActivePhraseIndex(phrases, cuePct);
                        return phrases.map((ph, pi) => (
                          <span
                            key={pi}
                            className={
                              pi === activePhraseIdx
                                ? 'text-amber-300 font-semibold'
                                : pi < activePhraseIdx
                                  ? 'text-white'
                                  : 'text-white/75'
                            }
                          >
                            {ph.text}
                            {pi < phrases.length - 1 ? ' ' : ''}
                          </span>
                        ));
                      })()}
                    </p>
                  </div>
                </div>
              )}

              {/* Auto-hiding Controls Layer */}
              <div
                className={`absolute inset-0 z-30 flex flex-col justify-between bg-gradient-to-t from-black/80 via-black/15 to-black/45 p-3 transition-opacity duration-300 ${
                  controlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
                }`}
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    if (qualityMenuOpen) {
                      setQualityMenuOpen(false);
                      revealControlsTemporarily(true);
                      return;
                    }
                    if (isPlaying) {
                      clearHideControlsTimer();
                      setControlsVisible(false);
                    } else {
                      revealControlsTemporarily(true);
                    }
                  }
                }}
              >
                {/* Top tiny status row */}
                <div className="flex items-center justify-between gap-2 text-white/90">
                  <span className="text-[11px] font-medium truncate drop-shadow">
                    {isGoogleDriveProxyCandidate || (linkInfo?.provider === 'Google Drive' && !isEmbedMode) ? 'Direct Stream' : item.title}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {cues.length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowCaptions((c) => !c);
                          revealControlsTemporarily(true);
                        }}
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                          showCaptions ? 'bg-[var(--accent)] text-white' : 'bg-black/45 text-white/80'
                        }`}
                        aria-label="Toggle captions"
                        title={showCaptions ? 'Hide captions' : 'Show captions'}
                      >
                        <Captions className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {canNativePiP && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleNativePiP();
                          revealControlsTemporarily(true);
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/70"
                        aria-label="Picture in Picture"
                      >
                        <PictureInPicture2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Center Transport */}
                <div className="flex items-center justify-center gap-5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      seekTo(currentTime - 10);
                      revealControlsTemporarily(true);
                    }}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/75 active:scale-95 transition"
                    aria-label="Back 10 seconds"
                  >
                    <RotateCcw className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void togglePlay();
                      revealControlsTemporarily(true);
                    }}
                    className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-white/95 text-slate-900 shadow-lg hover:bg-white active:scale-95 transition"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? (
                      <Pause className="h-7 w-7 fill-current" />
                    ) : (
                      <Play className="h-7 w-7 fill-current ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      seekTo(currentTime + 10);
                      revealControlsTemporarily(true);
                    }}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/75 active:scale-95 transition"
                    aria-label="Forward 10 seconds"
                  >
                    <RotateCw className="h-5 w-5" />
                  </button>
                </div>

                {/* Bottom Seek Bar & Controls */}
                <div className="space-y-1">
                  <input
                    type="range"
                    min={0}
                    max={Math.max(1, duration || estimatedDuration || 1)}
                    step={0.1}
                    value={Math.min(currentTime, Math.max(1, duration || estimatedDuration || 1))}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      seekTo(Number(e.target.value));
                      revealControlsTemporarily(true);
                    }}
                    className="w-full h-1.5 accent-[var(--accent)] cursor-pointer"
                    aria-label="Video progress"
                  />
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-white/90">
                    <span>
                      {formatTime(currentTime)} / {formatTime(duration || estimatedDuration)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsMuted((m) => !m);
                          revealControlsTemporarily(true);
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/15"
                        aria-label={isMuted ? 'Unmute' : 'Mute'}
                      >
                        {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const rates = [0.75, 1, 1.25, 1.5, 2];
                          const next = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
                          setPlaybackRate(next);
                          revealControlsTemporarily(true);
                        }}
                        className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold hover:bg-white/25"
                        aria-label="Playback speed"
                      >
                        {playbackRate}×
                      </button>
                      <div className="relative">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setQualityMenuOpen((open) => !open);
                          }}
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                            qualityMenuOpen ? 'bg-[var(--accent)] text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                          }`}
                          aria-label="Video quality"
                          title="Video quality (defaults to highest)"
                        >
                          <Settings2 className="h-3 w-3" />
                          <span>{activeQualityBadge}</span>
                        </button>
                        {qualityMenuOpen && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 bottom-8 z-40 min-w-[168px] rounded-2xl bg-slate-950/95 border border-white/15 p-1.5 shadow-2xl backdrop-blur-md text-left"
                          >
                            <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white/55">
                              Video Quality
                            </p>
                            <button
                              type="button"
                              onClick={() => handleSelectQuality('max')}
                              className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                                selectedQuality === 'max' ? 'bg-[var(--accent)] text-white' : 'text-white/90 hover:bg-white/10'
                              }`}
                            >
                              <span>
                                Highest{nativeResLabel ? ` (${nativeResLabel})` : qualityOptions[0]?.label ? ` (${qualityOptions[0].label})` : ''}
                              </span>
                              {selectedQuality === 'max' && <Check className="h-3 w-3 shrink-0" />}
                            </button>
                            {qualityOptions.length > 1 ? (
                              qualityOptions
                                .filter((opt, idx) => idx > 0 && ['2160', '1440', '1080', '720', '480', '360'].includes(opt.id))
                                .map((opt) => {
                                  const qId = opt.id as VideoQualityChoice;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => handleSelectQuality(qId)}
                                      className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                                        selectedQuality === qId ? 'bg-[var(--accent)] text-white' : 'text-white/90 hover:bg-white/10'
                                      }`}
                                    >
                                      <span>{opt.label}{opt.sizeBytes > 0 ? ` · ${formatBytes(opt.sizeBytes)}` : ''}</span>
                                      {selectedQuality === qId && <Check className="h-3 w-3 shrink-0" />}
                                    </button>
                                  );
                                })
                            ) : (
                              <p className="px-2.5 py-1.5 text-[10px] leading-snug text-white/60">
                                Playing original full quality{nativeResLabel ? ` (${nativeResLabel})` : ''} directly from source with zero downscaling.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const container = videoContainerRef.current;
                          const vid = mediaRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
                          if (document.fullscreenElement) {
                            void document.exitFullscreen?.();
                          } else if (container?.requestFullscreen) {
                            void container.requestFullscreen().catch(() => {
                              vid?.webkitEnterFullscreen?.();
                            });
                          } else {
                            vid?.webkitEnterFullscreen?.();
                          }
                          revealControlsTemporarily(true);
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/15"
                        aria-label="Fullscreen"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {isNativePiP && !dockVideoInModal && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-950/85 text-[11px] font-medium text-white/90 text-center px-3">
              Playing in system Picture-in-Picture
            </div>
          )}
        </div>
      )}

      {/* Draggable, Resizable Floating PiP Controls Window (Video, Audio, or Embed Video — keeps captions visible!) */}
      {showFloatingPiP && (() => {
        const activeCue = activeCueIndex >= 0 ? cues[activeCueIndex] : undefined;
        let pipCaptionHighlight: { text: string; active: boolean; spoken: boolean }[] | undefined;
        if (activeCue) {
          const cueDur = Math.max(0.5, activeCue.endSec - activeCue.startSec);
          const cuePct = Math.max(0, Math.min(100, ((currentTime - activeCue.startSec) / cueDur) * 100));
          const phrases = buildPhraseSegments(activeCue.text);
          if (phrases.length > 1) {
            const activePhraseIdx = findActivePhraseIndex(phrases, cuePct);
            pipCaptionHighlight = phrases.map((ph, pi) => ({
              text: ph.text,
              active: pi === activePhraseIdx,
              spoken: pi < activePhraseIdx,
            }));
          }
        }
        return (
          <FloatingPiPFrame
            title={item.title}
            isVideo={isVideo || isVideoEmbed}
            isPlaying={isPlaying}
            isMuted={isMuted}
            currentTime={currentTime}
            duration={duration || estimatedDuration}
            aspectRatio={videoAspect}
            canNativePiP={canNativePiP && isVideo}
            sizeStep={pipSizeStep}
            rect={pipRect}
            onChangeRect={setPipRect}
            onCycleSize={handleCyclePiPSize}
            onTogglePlay={() => void togglePlay()}
            onToggleMute={() => setIsMuted((m) => !m)}
            onSeekDelta={(delta) => seekTo(currentTime + delta)}
            onNativePiP={() => void handleToggleNativePiP()}
            showCaptions={showCaptions}
            captionText={activeCue?.text}
            captionHighlight={pipCaptionHighlight}
            onExpand={() => {
              if (isOpen && focusMode) {
                setFocusMode(false);
              } else {
                onSaveProgress(item, currentTime, duration || estimatedDuration, false);
                if (onExpand) onExpand();
              }
            }}
            onClose={onClose}
          >
            {isVideo ? (
              <div className="h-full w-full bg-transparent" />
            ) : isVideoEmbed && activeEmbedUrl ? (
              <iframe
                src={activeEmbedUrl}
                title={item.title}
                allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media"
                sandbox="allow-scripts allow-same-origin allow-forms allow-presentation allow-popups"
                className="h-full w-full border-0 bg-black"
              />
            ) : (
              <div className="relative h-full w-full flex items-center gap-2.5 px-3 bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950">
                <div className="relative h-12 w-12 shrink-0 rounded-xl overflow-hidden ring-1 ring-white/25 shadow-md">
                  <SafeImage
                    src={item.coverImageUrl || cat.defaultCover}
                    alt={item.title}
                    category={item.category}
                    className="h-full w-full object-cover"
                  />
                  {isPlaying && (
                    <span className="absolute bottom-1 right-1 flex items-end gap-[2px] h-3 bg-black/55 px-1 py-0.5 rounded" aria-hidden="true">
                      <span className="w-[2px] h-full rounded-full bg-amber-300 eq-bar" />
                      <span className="w-[2px] h-full rounded-full bg-emerald-300 eq-bar eq-bar-2" />
                      <span className="w-[2px] h-full rounded-full bg-sky-300 eq-bar eq-bar-3" />
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1 pr-1">
                  <p className="text-xs font-semibold text-white truncate">{item.title}</p>
                  <p className="text-[10px] text-sky-200/85 truncate">{cat.label}</p>
                  <p className="mt-0.5 text-[10px] font-mono tabular-nums text-white/75">
                    {formatTime(currentTime)} / {formatTime(duration || estimatedDuration)}
                  </p>
                </div>
              </div>
            )}
          </FloatingPiPFrame>
        );
      })()}

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 z-50 flex flex-col bg-[#f8fafd] dark:bg-[#0f1115] text-[#1f1f1f] dark:text-[#e8eaed] pt-safe"
          >
            {/* Top Bar */}
            <header className="flex items-center justify-between gap-4 px-4 sm:px-6 h-14 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-[#14171d]/90 backdrop-blur-md shrink-0">
              <button
                onClick={onMinimize}
                className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Minimize player"
                title="Minimize"
              >
                <ChevronDown className="h-5 w-5" />
              </button>

              <div className="min-w-0 text-center flex-1">
                <p className="text-xs font-medium text-[var(--accent)] truncate">
                  {cat.label}
                  {item.scriptureRef && (
                    <>
                      {' · '}
                      <ScriptureText
                        text={item.scriptureRef}
                        onOpenBibleRef={onOpenBibleRef ? (t) => { onMinimize(); onOpenBibleRef(t); } : undefined}
                        linkClassName="underline decoration-[var(--accent)]/60 underline-offset-2 font-semibold hover:opacity-80 cursor-pointer"
                      />
                    </>
                  )}
                  {item.isBuiltInOffline ? ' · Offline Built-in' : ''}
                </p>
                <h2 className="text-sm font-semibold truncate">{item.title}</h2>
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  onClick={onMinimize}
                  className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  aria-label="Float in Picture-in-Picture window"
                  title="Float window (Picture-in-Picture)"
                >
                  <PictureInPicture2 className="h-4 w-4 text-[var(--accent)]" />
                </button>
                <button
                  onClick={() => setFocusMode((f) => !f)}
                  className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                    focusMode
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  aria-label={focusMode ? 'Exit focus mode' : 'Focus reading mode'}
                  title={focusMode ? 'Show artwork & controls' : 'Expand synced text'}
                >
                  {focusMode ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </button>
                <button
                  onClick={() => onToggleBookmark(item)}
                  className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  aria-label={isBookmarked ? 'Remove bookmark' : 'Save bookmark'}
                >
                  {isBookmarked ? (
                    <BookmarkCheck className="h-5 w-5 text-[var(--accent)]" />
                  ) : (
                    <Bookmark className="h-5 w-5" />
                  )}
                </button>
                <button
                  onClick={onClose}
                  className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  aria-label="Close session"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </header>

            {/* Body */}
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
              {/* Left Column — perfectly centered left/right on mobile and expands cleanly when transcript drawer is closed */}
              {!focusMode && (
                <div
                  className={`lg:w-[44%] xl:w-[40%] shrink-0 overflow-y-auto px-3 sm:px-6 py-3 lg:py-8 border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-slate-800/80 bg-white/50 dark:bg-[#13161c]/50 lg:max-h-none ${
                    !transcriptOpen && !isDocument ? 'flex-1 lg:flex-initial flex flex-col justify-center' : 'max-h-[55vh]'
                  }`}
                >
                  <div className="w-full max-w-xl mx-auto">
                    {isVideo ? (
                      <div className="w-full flex items-center justify-center">
                        <div
                          ref={videoSlotRef}
                          style={{
                            aspectRatio: `${videoAspect}`,
                            maxHeight: transcriptOpen ? '42vh' : '64vh',
                          }}
                          className="w-full max-w-full mx-auto rounded-2xl bg-black/95 overflow-hidden shadow-sm lg:!max-h-[64vh]"
                        />
                      </div>
                    ) : isEmbedMode && activeEmbedUrl ? (
                      <div className="w-full flex flex-col items-center space-y-2">
                        <div
                          className={`relative w-full max-w-full mx-auto overflow-hidden rounded-2xl bg-black shadow-sm ${
                            effectiveMediaType === 'audio' ? 'h-44' : 'aspect-video max-h-[64vh]'
                          }`}
                        >
                          <iframe
                            key={activeEmbedUrl}
                            src={activeEmbedUrl}
                            title={item.title}
                            allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media"
                            sandbox="allow-scripts allow-same-origin allow-forms allow-presentation allow-popups allow-popups-to-escape-sandbox"
                            className="block h-full w-full border-0"
                          />
                          {showCaptions && cues.length > 0 && activeCueIndex >= 0 && cues[activeCueIndex] && (
                            <div className="pointer-events-none absolute left-2.5 right-2.5 bottom-3 z-20 flex justify-center">
                              <div className="max-w-[95%] rounded-xl bg-black/75 backdrop-blur-sm px-3.5 py-1.5 text-center shadow-lg">
                                <p className="text-xs sm:text-sm font-medium leading-snug text-white">
                                  {cues[activeCueIndex].text}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 text-center">
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            <span>Streaming from {linkInfo?.provider}</span>
                            {effectiveMediaType === 'video' && ['YouTube', 'Vimeo', 'Dailymotion'].includes(linkInfo?.provider || '') && (
                              <div className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 dark:bg-slate-800/80 px-1.5 py-0.5">
                                <Settings2 className="h-3 w-3 opacity-75" />
                                {(['max', '1080', '720', '480', '360'] as VideoQualityChoice[]).map((q) => (
                                  <button
                                    key={q}
                                    type="button"
                                    onClick={() => handleSelectQuality(q)}
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                      selectedQuality === q
                                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                        : 'text-slate-600 dark:text-slate-300 hover:bg-black/10 dark:hover:bg-white/10'
                                    }`}
                                  >
                                    {q === 'max' ? 'Highest' : `${q}p`}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          {linkInfo?.provider === 'Spotify' && (
                            <span className="text-[10px] opacity-80">
                              Spotify plays 30-sec previews unless signed into Spotify in this player. For full songs, use a direct MP3, Google Drive, or Internet Archive link.
                            </span>
                          )}
                          {linkInfo?.provider === 'Google Drive' && (
                            <span className="inline-flex flex-wrap items-center justify-center gap-2 text-[10px] opacity-85">
                              <span>
                                Using Google Drive preview fallback — ensure sharing is &ldquo;Anyone with the link&rdquo; for native controls &amp; bottom timeline.
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  driveStageHandledRef.current = '';
                                  setProxyRetryCount(0);
                                  setProxyFallbackToEmbed(false);
                                  setDriveAttemptStage('proxy');
                                  setMediaError('');
                                }}
                                className="rounded-full bg-slate-200/80 dark:bg-slate-800 px-2.5 py-0.5 font-semibold text-[var(--accent)] hover:opacity-90"
                              >
                                Retry Native Player
                              </button>
                            </span>
                          )}
                        </div>
                      </div>
                    ) : isBrowserOnlyLink && linkInfo?.originalUrl ? (
                      <div className="rounded-2xl bg-[var(--surface-tint)] p-4 space-y-2.5 text-center">
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {linkInfo.note || `This ${linkInfo.provider} file is encrypted and cannot stream directly. Use Internet Archive, Dropbox, or Google Drive for direct in-app playback.`}
                        </p>
                        <a
                          href={linkInfo.originalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open Source Link
                        </a>
                      </div>
                    ) : (
                      <>
                        {/* Compact mobile header (thumbnail + title side-by-side) */}
                        <div className="flex lg:hidden items-center gap-3">
                          <div className="relative overflow-hidden rounded-2xl h-16 w-16 shrink-0 bg-slate-200 dark:bg-slate-800 shadow-sm">
                            <SafeImage
                              src={item.coverImageUrl || cat.defaultCover}
                              alt={item.title}
                              category={item.category}
                              className="w-full h-full object-cover"
                            />
                            {isPlaying && (
                              <span className="absolute bottom-1.5 right-1.5 flex items-end gap-[2px] h-3 bg-black/50 px-1 py-0.5 rounded" aria-hidden="true">
                                <span className="w-[2px] h-full rounded-full bg-white eq-bar" />
                                <span className="w-[2px] h-full rounded-full bg-white eq-bar eq-bar-2" />
                                <span className="w-[2px] h-full rounded-full bg-white eq-bar eq-bar-3" />
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <h1 className="font-display text-base font-semibold tracking-tight leading-snug truncate">
                              {item.title}
                            </h1>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {item.subtitle || `${formatDisplayDate(item.publishDate)}${item.speaker ? ` · ${item.speaker}` : ''}`}
                            </p>
                            {isTemplatePreview && (
                              <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-[var(--accent)]">
                                <Mic className="h-2.5 w-2.5" />
                                Offline preview
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Full desktop artwork */}
                        <div className="hidden lg:block relative overflow-hidden rounded-3xl aspect-[4/3] bg-slate-200 dark:bg-slate-800 shadow-sm">
                          <SafeImage
                            src={item.coverImageUrl || cat.defaultCover}
                            alt={item.title}
                            category={item.category}
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/68 via-black/15 to-transparent" />
                          <div className="absolute bottom-4 left-4 right-4 text-white">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs opacity-90 truncate">
                                {formatDisplayDate(item.publishDate)}
                                {item.speaker ? ` · ${item.speaker}` : ''}
                              </p>
                              {isPlaying && (
                                <span className="flex items-end gap-[3px] h-3.5 shrink-0" aria-hidden="true">
                                  <span className="w-[3px] h-full rounded-full bg-white eq-bar" />
                                  <span className="w-[3px] h-full rounded-full bg-white eq-bar eq-bar-2" />
                                  <span className="w-[3px] h-full rounded-full bg-white eq-bar eq-bar-3" />
                                </span>
                              )}
                            </div>
                            {isTemplatePreview && (
                              <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] bg-black/45 backdrop-blur-sm px-2.5 py-1 rounded-full">
                                <Mic className="h-3 w-3" />
                                Built-in offline preview · Replace anytime in Studio
                              </p>
                            )}
                          </div>
                        </div>
                      </>
                    )}

                    <div className={`${isVideo ? 'mt-3' : 'hidden lg:block mt-5'}`}>
                      <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight leading-snug text-balance">
                        {item.title}
                      </h1>
                      {item.subtitle && (
                        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                          {item.subtitle}
                        </p>
                      )}
                      {item.summary && (
                        <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300 hidden sm:block">
                          <ScriptureText
                            text={item.summary}
                            onOpenBibleRef={onOpenBibleRef ? (t) => { onMinimize(); onOpenBibleRef(t); } : undefined}
                          />
                        </p>
                      )}
                    </div>

                    {/* Bottom live caption strip for audio / preview sessions */}
                    {!isVideo && showCaptions && cues.length > 0 && activeCueIndex >= 0 && cues[activeCueIndex] && !transcriptOpen && (
                      <div className="mt-4 lg:hidden rounded-2xl bg-slate-900/90 dark:bg-black/80 px-4 py-3 text-center shadow-md">
                        <p className="text-[10px] uppercase tracking-wider text-amber-300/90 mb-1">
                          {cues[activeCueIndex].label || `Caption ${activeCueIndex + 1}`}
                        </p>
                        <p className="text-sm font-medium leading-relaxed text-white">
                          {cues[activeCueIndex].text}
                        </p>
                      </div>
                    )}

                    {/* Quick Action Bar (single scrollable row on mobile) */}
                    <div className="mt-3 lg:mt-5 flex items-center gap-2 overflow-x-auto no-scrollbar lg:flex-wrap lg:overflow-visible pb-0.5">
                      {!isDocument && (
                        <button
                          type="button"
                          onClick={() => setTranscriptOpen((t) => !t)}
                          className={`lg:hidden inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            transcriptOpen
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                              : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          <FileText className="h-3.5 w-3.5" />
                          {transcriptOpen ? 'Hide Text' : cues.length > 0 ? `Transcript (${cues.length})` : 'Summary'}
                        </button>
                      )}

                      {cues.length > 0 && !isDocument && (
                        <button
                          type="button"
                          onClick={() => setShowCaptions((c) => !c)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            showCaptions
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                              : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          <Captions className="h-3.5 w-3.5" />
                          Captions {showCaptions ? 'On' : 'Off'}
                        </button>
                      )}

                      <button
                        onClick={() => onToggleOffline(item)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          isSavedOffline
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                            : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {isSavedOffline ? <CheckCircle2 className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                        {isSavedOffline ? 'Saved Offline' : 'Save Offline'}
                      </button>

                      {isChunkedMedia && chunkLoadingPct !== null && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 tabular-nums">
                          Loading audio {chunkLoadingPct}%
                        </span>
                      )}

                      {isChunkedMedia && chunkBlob && (
                        <button
                          onClick={() => triggerBlobDownload(chunkBlob, item.fileName || `${item.title}.mp3`)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download{item.fileSizeBytes ? ` (${formatBytes(item.fileSizeBytes)})` : ''}
                        </button>
                      )}

                      {!isChunkedMedia && resolvedDownloadUrl && isValidSafeHref(resolvedDownloadUrl) && (
                        <a
                          href={resolvedDownloadUrl}
                          download={item.fileName || undefined}
                          className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download{item.fileSizeBytes ? ` (${formatBytes(item.fileSizeBytes)})` : ''}
                        </a>
                      )}

                      {cues.length > 0 && (
                        <button
                          onClick={() => setPanel(panel === 'export' ? 'none' : 'export')}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            panel === 'export'
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                              : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          <FileDown className="h-3.5 w-3.5" />
                          Export
                        </button>
                      )}

                      <button
                        onClick={() => setPanel(panel === 'journal' ? 'none' : 'journal')}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          panel === 'journal'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                            : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <PenLine className="h-3.5 w-3.5" />
                        Reflect
                      </button>

                      <button
                        onClick={() => setPanel(panel === 'queue' ? 'none' : 'queue')}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          panel === 'queue'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                            : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <ListMusic className="h-3.5 w-3.5" />
                        Queue
                      </button>

                      <button
                        onClick={() => onSaveProgress(item, duration, duration, !isCompleted)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          isCompleted
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {isCompleted ? 'Completed' : 'Mark Done'}
                      </button>
                    </div>

                    {isTemplatePreview && (
                      <div className="mt-2.5 lg:mt-4 flex items-center justify-between rounded-2xl bg-[var(--surface-tint)] px-3.5 py-2 lg:px-4 lg:py-3 text-xs">
                        <span className="text-slate-600 dark:text-slate-300">
                          Playback: <strong className="font-semibold text-[#1f1f1f] dark:text-white">{useSpeechPreview ? 'Read-Aloud Voice' : 'Timed Visual Sync'}</strong>
                        </span>
                        <button
                          onClick={() => {
                            setUseSpeechPreview((v) => !v);
                            lastSpokenCueRef.current = -1;
                          }}
                          className="font-medium text-[var(--accent)] hover:underline whitespace-nowrap shrink-0 ml-2"
                        >
                          {useSpeechPreview ? 'Silent timer' : 'Voice preview'}
                        </button>
                      </div>
                    )}

                    {isDocument && resolvedMediaUrl && isValidSafeHref(resolvedMediaUrl) && (
                      <div className="mt-4 flex items-center justify-between rounded-2xl bg-[var(--surface-tint)] px-4 py-3 text-sm">
                        <span className="truncate font-medium">{item.fileName || 'Attached Resource'}</span>
                        <a
                          href={resolvedMediaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[var(--accent)] font-medium text-xs whitespace-nowrap ml-3"
                        >
                          Open
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    )}

                    <AnimatePresence>
                      {panel === 'export' && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="mt-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191d24] p-4">
                            <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-3">
                              Download aligned text or lyrics
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <button
                                onClick={() => triggerTextDownload(exportCuesToSrt(cues), `${item.id}.srt`)}
                                className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3.5 py-2 text-xs font-medium hover:bg-[var(--accent-soft)] hover:text-[var(--accent-soft-fg)] transition-colors"
                              >
                                Subtitles (.srt)
                              </button>
                              <button
                                onClick={() => triggerTextDownload(exportCuesToLrc(cues, item.title), `${item.id}.lrc`)}
                                className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3.5 py-2 text-xs font-medium hover:bg-[var(--accent-soft)] hover:text-[var(--accent-soft-fg)] transition-colors"
                              >
                                Lyrics (.lrc)
                              </button>
                              <button
                                onClick={() => triggerTextDownload(exportCuesToTxt(cues, item.title, item.scriptureRef), `${item.id}.txt`)}
                                className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3.5 py-2 text-xs font-medium hover:bg-[var(--accent-soft)] hover:text-[var(--accent-soft-fg)] transition-colors"
                              >
                                Plain Text (.txt)
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      )}

                      {panel === 'journal' && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="mt-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191d24] p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                              <p className="text-xs font-semibold">
                                {isSignedIn ? 'Private Prayer Note (Synced)' : 'Offline Local Note'}
                              </p>
                              <div className="flex flex-wrap gap-1">
                                {(['peaceful', 'grateful', 'hopeful', 'seeking', 'heavy'] as JournalMood[]).map((m) => (
                                  <button
                                    key={m}
                                    onClick={() => setJournalMood(m)}
                                    className={`px-2 py-0.5 rounded-md text-[11px] capitalize transition-colors ${
                                      journalMood === m
                                        ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] font-medium'
                                        : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    {m}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <textarea
                              rows={3}
                              value={journalNote}
                              onChange={(e) => setJournalNote(e.target.value)}
                              placeholder="Write a word, phrase, or prayer that stood out to you..."
                              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
                            />
                            <div className="mt-2.5 flex items-center justify-between">
                              <span className="text-xs text-emerald-600 dark:text-emerald-400">
                                {journalSavedBanner ? 'Saved to your journal' : !isSignedIn ? 'Saved offline on device' : ''}
                              </span>
                              <button
                                onClick={() => void handleJournalSubmit()}
                                disabled={journalSaving || !journalNote.trim()}
                                className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-xs font-medium text-[var(--accent-fg)] disabled:opacity-45 hover:bg-[var(--accent-hover)] transition-colors"
                              >
                                {journalSaving ? 'Saving...' : 'Save Note'}
                              </button>
                            </div>
                            {!isSignedIn && (
                              <button
                                onClick={onRequestSignIn}
                                className="mt-2 text-[11px] text-[var(--accent)] hover:underline"
                              >
                                Sign in to sync notes across devices
                              </button>
                            )}
                          </div>
                        </motion.div>
                      )}

                      {panel === 'queue' && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="mt-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191d24] p-3 max-h-60 overflow-y-auto space-y-1">
                            {queueItems.map((q) => (
                              <button
                                key={q.id}
                                onClick={() => {
                                  onSelectQueueItem(q);
                                  setPanel('none');
                                }}
                                className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs transition-colors ${
                                  q.id === item.id
                                    ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] font-semibold'
                                    : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                <span className="truncate">{q.title}</span>
                                <span className="font-mono tabular-nums opacity-70 shrink-0">
                                  {q.durationSec > 0 ? formatTime(q.durationSec) : 'Doc'}
                                </span>
                              </button>
                            ))}
                          </div>
                        </motion.div>
                      )}

                      {panel === 'sleep' && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="mt-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191d24] p-4">
                            <p className="text-xs font-semibold mb-3">
                              Sleep Timer
                              {sleepEndsAt && (
                                <span className="ml-2 font-normal text-slate-500 tabular-nums">
                                  ({Math.max(1, Math.ceil((sleepEndsAt - Date.now()) / 60000))}m left)
                                </span>
                              )}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {SLEEP_OPTIONS.map((opt) => (
                                <button
                                  key={opt.value}
                                  onClick={() => {
                                    setSleepMinutes(opt.value);
                                    setPanel('none');
                                  }}
                                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                                    sleepMinutes === opt.value
                                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {mediaError && (
                      <div className="mt-3 rounded-2xl bg-red-50/80 dark:bg-red-950/30 border border-red-200/70 dark:border-red-900/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-red-700 dark:text-red-300 flex-1 min-w-0">{mediaError}</p>
                        {linkInfo?.originalUrl && isValidSafeHref(linkInfo.originalUrl) && (
                          <a
                            href={linkInfo.originalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1 text-[11px] font-medium text-[var(--accent-fg)] shrink-0"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open Source Link
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Right Column: Synchronized Text-Audio Stream (collapsed on mobile by default so playback fills screen; always visible on desktop lg+) */}
              <div
                className={`${
                  focusMode || transcriptOpen || isDocument ? 'flex' : 'hidden lg:flex'
                } flex-1 min-h-0 flex-col relative bg-[#f8fafd] dark:bg-[#0f1115]`}
              >
                <div className="flex items-center justify-between px-5 sm:px-8 py-3 border-b border-slate-200/70 dark:border-slate-800/70 shrink-0">
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {cues.length > 0
                      ? `Synced text · ${cues.length} lines · Tap any line to jump`
                      : 'Session text'}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => onUpdatePrefs({ fontFamily: prefs.fontFamily === 'serif' ? 'sans' : 'serif' })}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                    >
                      {prefs.fontFamily === 'serif' ? 'Serif' : 'Sans'}
                    </button>
                    {cues.length > 0 && (
                      <button
                        onClick={() => {
                          if (manualScrollResumeTimerRef.current !== null) {
                            window.clearTimeout(manualScrollResumeTimerRef.current);
                            manualScrollResumeTimerRef.current = null;
                          }
                          setFollowScroll(true);
                          autoScrollLockRef.current = false;
                          scrollCueIntoView(Math.max(0, activeCueIndex), false);
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          followScroll
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        <AlignCenter className="h-3.5 w-3.5" />
                        Follow
                      </button>
                    )}
                  </div>
                </div>

                <div
                  ref={transcriptContainerRef}
                  onWheel={() => {
                    if (followScroll) {
                      autoScrollLockRef.current = true;
                      setFollowScroll(false);
                    }
                    if (isPlaying) scheduleAutoFollowResume();
                  }}
                  onTouchMove={() => {
                    if (followScroll) {
                      autoScrollLockRef.current = true;
                      setFollowScroll(false);
                    }
                    if (isPlaying) scheduleAutoFollowResume();
                  }}
                  className="flex-1 overflow-y-auto overscroll-contain relative px-4 sm:px-10 lg:px-14 py-5 sm:py-8"
                >
                  {cues.length > 0 ? (
                    <div className={`${focusMode ? 'max-w-3xl' : 'max-w-2xl'} mx-auto space-y-3 pt-2 pb-[55vh]`}>
                      {cues.map((cue, idx) => {
                        const isActive = idx === activeCueIndex && (isPlaying || currentTime > 0);
                        const isPast = idx < activeCueIndex;
                        const cueDur = Math.max(0.5, cue.endSec - cue.startSec);
                        const cueProgress = isActive
                          ? Math.max(0, Math.min(100, ((currentTime - cue.startSec) / cueDur) * 100))
                          : 0;

                        return (
                          <div
                            key={cue.id}
                            ref={(el) => {
                              cueRefs.current[idx] = el;
                            }}
                            className={`group relative w-full rounded-2xl transition-all duration-200 overflow-hidden ${
                              isActive
                                ? 'bg-white dark:bg-[#1a1f28] shadow-sm ring-1 ring-[var(--accent-ring)] text-[#111827] dark:text-white'
                                : isPast
                                  ? 'text-slate-500 dark:text-slate-500 hover:bg-white/70 dark:hover:bg-white/5'
                                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-white/5'
                            }`}
                          >
                            {isActive && (
                              <div
                                className="absolute top-0 left-0 h-[3px] bg-[var(--accent)] transition-[width] duration-150"
                                style={{ width: `${cueProgress}%` }}
                              />
                            )}
                            <button
                              onClick={() => seekTo(cue.startSec)}
                              className="w-full text-left px-5 pt-4 pb-2"
                            >
                              <div className="flex items-center justify-between gap-3 mb-1.5">
                                <span
                                  className={`text-xs font-medium inline-flex items-center gap-2 ${
                                    isActive ? 'text-[var(--accent)]' : 'text-slate-400 dark:text-slate-500'
                                  }`}
                                >
                                  {cue.label || `Line ${idx + 1}`}
                                  {isActive && isPlaying && (
                                    <span className="inline-flex items-end gap-[2px] h-2.5" aria-hidden="true">
                                      <span className="w-[2px] h-full rounded-full bg-[var(--accent)] eq-bar" />
                                      <span className="w-[2px] h-full rounded-full bg-[var(--accent)] eq-bar eq-bar-2" />
                                      <span className="w-[2px] h-full rounded-full bg-[var(--accent)] eq-bar eq-bar-3" />
                                    </span>
                                  )}
                                </span>
                                <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                                  {formatTime(cue.startSec)}
                                </span>
                              </div>
                              <p className={`${readingFontClass} ${readingSizeClass} font-normal`}>
                                {isActive
                                  ? (() => {
                                      const phrases = buildPhraseSegments(cue.text);
                                      if (phrases.length <= 1) {
                                        return (
                                          <span className="text-[#111827] dark:text-white">
                                            <ScriptureText
                                              text={cue.text}
                                              onOpenBibleRef={onOpenBibleRef ? (t) => { onMinimize(); onOpenBibleRef(t); } : undefined}
                                            />
                                          </span>
                                        );
                                      }
                                      const activePhraseIdx = findActivePhraseIndex(phrases, cueProgress);
                                      return phrases.map((phrase, pi) => {
                                        const isCurrent = pi === activePhraseIdx;
                                        const isSpoken = pi < activePhraseIdx;
                                        return (
                                          <span
                                            key={pi}
                                            className={`transition-colors duration-300 ${
                                              isCurrent
                                                ? 'px-1 -mx-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] font-medium [box-decoration-break:clone]'
                                                : isSpoken
                                                  ? 'text-[#111827] dark:text-white'
                                                  : 'text-slate-500/80 dark:text-slate-400/75'
                                            }`}
                                          >
                                            {phrase.text}
                                            {pi < phrases.length - 1 ? ' ' : ''}
                                          </span>
                                        );
                                      });
                                    })()
                                  : (
                                    <ScriptureText
                                      text={cue.text}
                                      onOpenBibleRef={onOpenBibleRef ? (t) => { onMinimize(); onOpenBibleRef(t); } : undefined}
                                    />
                                  )}
                              </p>
                            </button>

                            <div className={`flex items-center justify-end gap-1 px-4 pb-2.5 transition-opacity ${isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}`}>
                              <button
                                onClick={() => handleSaveCueQuote(cue.id, cue.text, cue.label)}
                                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-slate-500 hover:text-[var(--accent)] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                title="Save to favorite quotes"
                              >
                                {savedCueId === cue.id ? <Check className="h-3 w-3 text-emerald-600" /> : <Quote className="h-3 w-3" />}
                                {savedCueId === cue.id ? 'Saved' : 'Save Quote'}
                              </button>
                              <button
                                onClick={() => void handleCopyCue(cue.id, cue.text)}
                                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-slate-500 hover:text-[var(--accent)] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                title="Copy verse/line"
                              >
                                {copiedCueId === cue.id ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                {copiedCueId === cue.id ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="max-w-xl mx-auto py-12 text-center">
                      <p className={`${readingFontClass} ${readingSizeClass} text-slate-600 dark:text-slate-300`}>
                        <ScriptureText
                          text={item.summary || 'No synchronized text cues have been added to this session yet.'}
                          onOpenBibleRef={onOpenBibleRef ? (t) => { onMinimize(); onOpenBibleRef(t); } : undefined}
                        />
                      </p>
                    </div>
                  )}
                </div>

                {!followScroll && cues.length > 0 && isPlaying && (
                  <button
                    onClick={() => {
                      if (manualScrollResumeTimerRef.current !== null) {
                        window.clearTimeout(manualScrollResumeTimerRef.current);
                        manualScrollResumeTimerRef.current = null;
                      }
                      setFollowScroll(true);
                      autoScrollLockRef.current = false;
                      scrollCueIntoView(Math.max(0, activeCueIndex), false);
                    }}
                    className="absolute bottom-3 right-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-[11px] font-medium text-[var(--accent-fg)] shadow-lg hover:bg-[var(--accent-hover)] transition-colors"
                  >
                    <AlignCenter className="h-3 w-3" />
                    Re-sync
                  </button>
                )}
              </div>
            </div>

            {/* Bottom Transport Dock (hidden on documents & iframe embeds whose player owns transport) */}
            {!isDocument && !isEmbedMode && (
              <footer className="shrink-0 border-t border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-[#14171d]/95 backdrop-blur-md px-4 sm:px-8 pt-3 pb-safe">
                <div className="max-w-4xl mx-auto">
                  <div className="flex items-center gap-3">
                    <span className="w-10 text-right text-xs font-mono tabular-nums text-slate-500">
                      {formatTime(currentTime)}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, duration || estimatedDuration || 1)}
                      step={0.1}
                      value={Math.min(currentTime, Math.max(1, duration || estimatedDuration || 1))}
                      onChange={(e) => seekTo(Number(e.target.value))}
                      className="md-slider flex-1"
                      style={{
                        background: `linear-gradient(to right, var(--accent) ${progressPct}%, rgba(120,130,145,0.28) ${progressPct}%)`,
                      }}
                      aria-label="Seek timeline"
                    />
                    <span className="w-10 text-xs font-mono tabular-nums text-slate-500">
                      {formatTime(duration || estimatedDuration)}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-2 pb-1">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          const nextIdx = (SPEEDS.indexOf(playbackRate) + 1) % SPEEDS.length;
                          setPlaybackRate(SPEEDS[nextIdx]);
                        }}
                        className="h-10 min-w-[46px] rounded-full px-2 text-xs font-semibold tabular-nums hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        title="Playback speed"
                      >
                        {playbackRate}x
                      </button>
                    </div>

                    <div className="flex items-center gap-1 sm:gap-2.5">
                      {onPrev && (
                        <button
                          onClick={onPrev}
                          className="hidden sm:flex h-10 w-10 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          aria-label="Previous session"
                        >
                          <SkipBack className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        onClick={() => seekTo(currentTime - 15)}
                        className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        aria-label="Back 15 seconds"
                      >
                        <RotateCcw className="h-5 w-5" />
                      </button>
                      <button
                        onClick={() => void togglePlay()}
                        className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-md hover:bg-[var(--accent-hover)] active:scale-95 transition-all"
                        aria-label={isPlaying ? 'Pause' : 'Play'}
                      >
                        {isPlaying ? (
                          <Pause className="h-6 w-6 fill-current" />
                        ) : (
                          <Play className="h-6 w-6 fill-current ml-0.5" />
                        )}
                      </button>
                      <button
                        onClick={() => seekTo(currentTime + 15)}
                        className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        aria-label="Forward 15 seconds"
                      >
                        <RotateCw className="h-5 w-5" />
                      </button>
                      {onNext && (
                        <button
                          onClick={onNext}
                          className="hidden sm:flex h-10 w-10 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          aria-label="Next session"
                        >
                          <SkipForward className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          if (focusMode) setFocusMode(false);
                          setPanel(panel === 'sleep' ? 'none' : 'sleep');
                        }}
                        className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                          sleepMinutes !== 0 || panel === 'sleep'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                        title="Sleep timer"
                        aria-label="Sleep timer"
                      >
                        <Timer className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => setLoop((l) => !l)}
                        className={`hidden sm:flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                          loop ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]' : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                        title="Repeat session"
                        aria-label="Repeat session"
                      >
                        <Repeat className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => setIsMuted((m) => !m)}
                        className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        title={isMuted ? 'Unmute' : 'Mute'}
                        aria-label={isMuted ? 'Unmute' : 'Mute'}
                      >
                        {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </footer>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
