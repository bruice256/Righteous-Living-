import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileText,
  GripHorizontal,
  Headphones,
  Maximize,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Scaling,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { clampPiPRect, type PiPRect } from './FloatingPiPFrame';

export type FloatingMediaKind = 'video' | 'audio' | 'image' | 'embed' | 'document';
export type AspectPreset = 'auto' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16' | 'doc';

export interface ChatFloatingMediaItem {
  id: string;
  kind: FloatingMediaKind;
  title: string;
  src: string;
  openHref: string;
  embedUrl?: string;
  altEmbedUrl?: string;
  drivePreviewUrl?: string;
  provider?: string;
  isOfficeDoc?: boolean;
  isPdf?: boolean;
  isVertical?: boolean;
  isAudioEmbed?: boolean;
  initialFullscreen?: boolean;
  initialAudioOnly?: boolean;
  initialAspect?: AspectPreset;
  startTimeSec?: number;
}

const ASPECT_ORDER: AspectPreset[] = ['auto', '16:9', '4:3', '1:1', '3:4', '9:16', 'doc'];

const ASPECT_VALUE: Record<Exclude<AspectPreset, 'auto'>, number> = {
  '16:9': 16 / 9,
  '4:3': 4 / 3,
  '1:1': 1,
  '3:4': 3 / 4,
  '9:16': 9 / 16,
  doc: 0.72,
};

const CONTROLS_HIDE_MS = 4000;
const EDGE_PAD = 10;

function withAutoplay(rawUrl: string | undefined, provider?: string): string | undefined {
  if (!rawUrl) return rawUrl;
  try {
    const u = new URL(rawUrl);
    if (provider === 'YouTube') {
      u.searchParams.set('autoplay', '1');
      u.searchParams.set('playsinline', '1');
      u.searchParams.set('fs', '0');
      u.searchParams.set('vq', 'hd1080');
      return u.toString();
    }
    if (provider === 'Vimeo' || provider === 'Dailymotion') {
      u.searchParams.set('autoplay', '1');
      return u.toString();
    }
    if (provider === 'SoundCloud') {
      u.searchParams.set('auto_play', 'true');
      return u.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

function computeInitialRect(
  item: ChatFloatingMediaItem,
  ratio: number,
  sizeStep: 0 | 1 | 2,
  audioOnly: boolean,
): PiPRect {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? Math.min(2.4, Math.max(0.45, ratio)) : 16 / 9;

  if (item.kind === 'audio' || audioOnly) {
    const w = Math.min(vw - EDGE_PAD * 2, sizeStep === 0 ? 256 : sizeStep === 2 ? 360 : 308);
    const h = sizeStep === 0 ? 114 : sizeStep === 2 ? 148 : 128;
    return clampPiPRect({ x: vw - w - 14, y: vh - h - (vw < 768 ? 82 : 24), width: w, height: h }, 220, 96);
  }

  if (item.kind === 'document') {
    const scale = sizeStep === 0 ? 0.64 : sizeStep === 2 ? 0.94 : 0.82;
    const maxW = Math.min(vw - EDGE_PAD * 2, vw < 768 ? Math.round(vw * scale) : Math.round(Math.min(560, vw * 0.54)));
    const maxH = Math.min(vh - EDGE_PAD * 2 - 48, Math.round(vh * (sizeStep === 0 ? 0.5 : sizeStep === 2 ? 0.82 : 0.68)));
    let width = maxW;
    let height = width / safeRatio;
    if (height > maxH) {
      height = maxH;
      width = height * safeRatio;
    }
    return clampPiPRect(
      { x: Math.round((vw - width) / 2), y: Math.max(EDGE_PAD + 20, Math.round((vh - height) / 2)), width, height },
      220,
      200,
    );
  }

  const scale = sizeStep === 0 ? 0.56 : sizeStep === 2 ? 0.92 : 0.76;
  const maxW = Math.min(
    vw - EDGE_PAD * 2,
    vw < 768 ? Math.round(vw * scale) : Math.round(Math.min(580, vw * (sizeStep === 2 ? 0.64 : sizeStep === 0 ? 0.34 : 0.48))),
  );
  const maxH = Math.min(vh - EDGE_PAD * 2 - 54, Math.round(vh * (sizeStep === 0 ? 0.38 : sizeStep === 2 ? 0.78 : 0.6)));

  let width = maxW;
  let height = width / safeRatio;
  if (height > maxH) {
    height = maxH;
    width = height * safeRatio;
  }
  const minW = Math.min(180, vw - EDGE_PAD * 2);
  if (width < minW) {
    width = minW;
    height = Math.min(maxH, width / safeRatio);
  }

  return clampPiPRect(
    {
      x: Math.max(EDGE_PAD, vw - width - 14),
      y: Math.max(EDGE_PAD + 16, vh - height - (vw < 768 ? 82 : 28)),
      width,
      height,
    },
    180,
    120,
  );
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface ChatFloatingViewerProps {
  item: ChatFloatingMediaItem | null;
  onClose: () => void;
}

/**
 * Unified in-app Fullscreen + Draggable Floating Viewer for Chat media & documents.
 * - Keeps YouTube, Google Drive, and embeds strictly inside the app (no popups / external buttons).
 * - Supports horizontal (16:9), vertical (9:16), 4:3, 1:1, 3:4, and document portrait aspect ratios.
 * - Play-as-Audio toggle collapses any video (native or embed) cleanly into audio-only playback.
 * - Auto-hides controls after 4 seconds; tap once to reveal.
 */
export function ChatFloatingViewer({ item, onClose }: ChatFloatingViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origin: PiPRect;
    moved: boolean;
  } | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(Boolean(item?.initialFullscreen));
  const [audioOnly, setAudioOnly] = useState(Boolean(item?.initialAudioOnly));
  const [sizeStep, setSizeStep] = useState<0 | 1 | 2>(1);
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>(item?.initialAspect || 'auto');
  const [naturalAspect, setNaturalAspect] = useState<number>(item?.isVertical ? 9 / 16 : 16 / 9);
  const [rect, setRect] = useState<PiPRect>(() =>
    item
      ? computeInitialRect(item, item.kind === 'document' ? 0.72 : item.isVertical ? 9 / 16 : 16 / 9, 1, Boolean(item.initialAudioOnly))
      : { x: 16, y: 120, width: 320, height: 200 },
  );
  const [controlsVisible, setControlsVisible] = useState(true);
  const [useAltEmbed, setUseAltEmbed] = useState(false);
  const [nativeFailed, setNativeFailed] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const userPausedRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);

  const activeAspect =
    aspectPreset === 'auto'
      ? item?.kind === 'document'
        ? 0.72
        : naturalAspect
      : ASPECT_VALUE[aspectPreset];

  const isIframeMode = Boolean(
    item &&
      (item.kind === 'embed' ||
        item.kind === 'document' ||
        (item.kind === 'video' && nativeFailed && item.drivePreviewUrl)),
  );
  const isVideoCapable = Boolean(
    item && (item.kind === 'video' || (item.kind === 'embed' && !item.isAudioEmbed)),
  );

  // Reset layout whenever a new item is opened
  useEffect(() => {
    if (!item) return;
    const defaultRatio =
      item.kind === 'document'
        ? 0.72
        : item.isAudioEmbed
          ? 2.1
          : item.isVertical
            ? 9 / 16
            : 16 / 9;
    const nextAudioOnly = Boolean(item.initialAudioOnly);
    const nextFs = nextAudioOnly ? false : Boolean(item.initialFullscreen);
    setIsFullscreen(nextFs);
    setAudioOnly(nextAudioOnly);
    setAspectPreset(item.initialAspect || (item.kind === 'document' ? 'doc' : item.isVertical ? '9:16' : 'auto'));
    setNaturalAspect(defaultRatio);
    setSizeStep(1);
    setUseAltEmbed(false);
    setNativeFailed(false);
    setControlsVisible(true);
    setCurrentTime(item.startTimeSec || 0);
    pendingSeekRef.current = item.startTimeSec && item.startTimeSec > 0 ? item.startTimeSec : null;
    userPausedRef.current = false;
    setDuration(0);
    setIsPlaying(item.kind === 'video' || item.kind === 'audio' || item.kind === 'embed');
    setRect(computeInitialRect(item, defaultRatio, 1, nextAudioOnly));
  }, [item]);

  // Keep native HTML fullscreen in sync cleanly when exiting via device Back / Esc
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && isFullscreen) {
        // Keep in-app fullscreen active unless user clicked minimize/close
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [isFullscreen]);

  // Cleanly exit native fullscreen when closing viewer
  const handleClose = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    onClose();
  }, [onClose]);

  const toggleFullscreenMode = useCallback(() => {
    if (!item) return;
    const next = !isFullscreen;
    setIsFullscreen(next);
    if (next) {
      setAudioOnly(false);
      const el = containerRef.current;
      if (el?.requestFullscreen) {
        void el.requestFullscreen().catch(() => {});
      }
    } else {
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      setRect(computeInitialRect(item, activeAspect, sizeStep, audioOnly));
    }
    setControlsVisible(true);
  }, [item, isFullscreen, activeAspect, sizeStep, audioOnly]);

  const toggleAudioOnly = useCallback(() => {
    if (!item || !isVideoCapable) return;
    const prevEl = audioOnly ? audioRef.current : videoRef.current;
    if (prevEl && Number.isFinite(prevEl.currentTime) && prevEl.currentTime > 0) {
      pendingSeekRef.current = prevEl.currentTime;
      setCurrentTime(prevEl.currentTime);
    }
    const next = !audioOnly;
    setAudioOnly(next);
    if (next && isFullscreen) {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    }
    setRect(computeInitialRect(item, activeAspect, sizeStep, next));
    setControlsVisible(true);
  }, [item, isVideoCapable, audioOnly, isFullscreen, activeAspect, sizeStep]);

  // Keep floating window inside viewport on rotation / resize
  useEffect(() => {
    if (!item || isFullscreen) return;
    const onResize = () => {
      setRect((prev) =>
        clampPiPRect(prev, item.kind === 'audio' || audioOnly ? 220 : 180, item.kind === 'audio' || audioOnly ? 96 : 120),
      );
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [item, isFullscreen, audioOnly]);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, CONTROLS_HIDE_MS);
  }, [clearHideTimer]);

  // Auto-hide controls after 4 seconds
  useEffect(() => {
    if (!item) return;
    if (controlsVisible) scheduleHide();
    else clearHideTimer();
    return clearHideTimer;
  }, [item, controlsVisible, scheduleHide, clearHideTimer]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  const toggleControls = useCallback(() => {
    setControlsVisible((prev) => {
      const next = !prev;
      if (next) scheduleHide();
      else clearHideTimer();
      return next;
    });
  }, [scheduleHide, clearHideTimer]);

  const handleCycleAspect = () => {
    if (!item) return;
    const idx = ASPECT_ORDER.indexOf(aspectPreset);
    const next = ASPECT_ORDER[(idx + 1) % ASPECT_ORDER.length];
    setAspectPreset(next);
    const nextRatio = next === 'auto' ? (item.kind === 'document' ? 0.72 : naturalAspect) : ASPECT_VALUE[next];
    if (!isFullscreen) {
      const nextRect = computeInitialRect(item, nextRatio, sizeStep, audioOnly);
      setRect((prev) => clampPiPRect({ ...nextRect, x: prev.x, y: prev.y }, 180, 120));
    }
    revealControls();
  };

  const handleCycleSize = () => {
    if (!item || isFullscreen) return;
    const nextStep: 0 | 1 | 2 = sizeStep === 0 ? 1 : sizeStep === 1 ? 2 : 0;
    setSizeStep(nextStep);
    const nextRect = computeInitialRect(item, activeAspect, nextStep, audioOnly);
    setRect((prev) =>
      clampPiPRect(
        { ...nextRect, x: prev.x, y: prev.y },
        item.kind === 'audio' || audioOnly ? 220 : 180,
        item.kind === 'audio' || audioOnly ? 96 : 120,
      ),
    );
    revealControls();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>, mode: 'move' | 'resize') => {
    if (isFullscreen) return;
    const target = e.target as HTMLElement;
    if (mode === 'move' && target.closest('button, a, input')) return;
    if (mode === 'resize') e.stopPropagation();
    dragRef.current = {
      pointerId: e.pointerId,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origin: rect,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (isFullscreen) return;
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId || !item) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (Math.hypot(dx, dy) > 5) st.moved = true;
    if (!st.moved) return;

    if (st.mode === 'move') {
      setRect(
        clampPiPRect(
          { ...st.origin, x: st.origin.x + dx, y: st.origin.y + dy },
          item.kind === 'audio' || audioOnly ? 220 : 180,
          item.kind === 'audio' || audioOnly ? 96 : 120,
        ),
      );
    } else if (item.kind === 'audio' || audioOnly || item.kind === 'document') {
      setRect(
        clampPiPRect(
          { x: st.origin.x, y: st.origin.y, width: st.origin.width + dx, height: st.origin.height + dy },
          item.kind === 'audio' || audioOnly ? 220 : 200,
          item.kind === 'audio' || audioOnly ? 96 : 180,
        ),
      );
    } else {
      const nextW = Math.max(180, st.origin.width + dx);
      const nextH = nextW / Math.max(0.45, Math.min(2.4, activeAspect));
      setRect(clampPiPRect({ x: st.origin.x, y: st.origin.y, width: nextW, height: nextH }, 180, 120));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const wasTap = !st.moved && st.mode === 'move';
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore release errors
    }
    if (wasTap) toggleControls();
    else if (controlsVisible) scheduleHide();
  };

  const useNativeAudioEl = Boolean(item && !nativeFailed && (item.kind === 'audio' || (item.kind === 'video' && audioOnly)));

  const activeMediaEl = useCallback(
    () => (useNativeAudioEl ? audioRef.current : videoRef.current),
    [useNativeAudioEl],
  );

  const togglePlay = useCallback(() => {
    const el = activeMediaEl();
    if (!el) return;
    if (el.paused) {
      userPausedRef.current = false;
      void el.play().catch(() => {});
    } else {
      userPausedRef.current = true;
      el.pause();
    }
    revealControls();
  }, [activeMediaEl, revealControls]);

  const toggleMute = () => {
    const el = activeMediaEl();
    if (!el) return;
    el.muted = !el.muted;
    setIsMuted(el.muted);
    revealControls();
  };

  const seekBy = useCallback(
    (delta: number) => {
      const el = activeMediaEl();
      if (!el) return;
      el.currentTime = Math.max(0, Math.min(el.duration || Infinity, el.currentTime + delta));
      revealControls();
    },
    [activeMediaEl, revealControls],
  );

  // Register Media Session controls + keep background audio playing when leaving the app
  useEffect(() => {
    if (!item || isIframeMode) return;
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const ms = nav && 'mediaSession' in nav ? nav.mediaSession : undefined;
    if (ms) {
      try {
        ms.metadata = new MediaMetadata({
          title: item.title || 'Righteous Living Audio',
          artist: item.provider || 'Righteous Living',
          album: audioOnly || item.kind === 'audio' ? 'Audio Mode' : 'Righteous Living',
        });
        ms.setActionHandler('play', () => {
          userPausedRef.current = false;
          void activeMediaEl()?.play().catch(() => {});
        });
        ms.setActionHandler('pause', () => {
          userPausedRef.current = true;
          activeMediaEl()?.pause();
        });
        ms.setActionHandler('seekbackward', () => seekBy(-10));
        ms.setActionHandler('seekforward', () => seekBy(10));
      } catch {
        // Ignore unsupported Media Session API quirks
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && (item.kind === 'audio' || audioOnly) && !userPausedRef.current) {
        const el = activeMediaEl();
        if (el && el.paused) {
          void el.play().catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (ms) {
        try {
          ms.setActionHandler('play', null);
          ms.setActionHandler('pause', null);
          ms.setActionHandler('seekbackward', null);
          ms.setActionHandler('seekforward', null);
        } catch {
          // ignore
        }
      }
    };
  }, [item, isIframeMode, audioOnly, activeMediaEl, seekBy]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || isIframeMode) return;
    try {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {
      // ignore
    }
  }, [isPlaying, isIframeMode]);

  if (!item) return null;

  const baseIframeSrc =
    item.kind === 'video' && nativeFailed
      ? item.drivePreviewUrl || ''
      : useAltEmbed && item.altEmbedUrl
        ? item.altEmbedUrl
        : item.embedUrl || item.src;

  const iframeSrc = item.kind === 'document' ? baseIframeSrc : withAutoplay(baseIframeSrc, item.provider) || baseIframeSrc;
  const hasAltDocViewer = item.kind === 'document' && Boolean(item.altEmbedUrl);
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const sandboxAttr =
    item.kind === 'document'
      ? 'allow-scripts allow-same-origin allow-forms'
      : 'allow-scripts allow-same-origin allow-presentation allow-forms';

  const containerStyle = isFullscreen
    ? undefined
    : {
        left: 0,
        top: 0,
        transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        willChange: 'transform' as const,
      };

  const fsAspectStyle =
    isFullscreen && !audioOnly && item.kind !== 'document'
      ? {
          aspectRatio: String(Math.max(0.45, Math.min(2.4, activeAspect))),
          maxWidth: '100vw',
          maxHeight: '100vh',
          width: activeAspect >= 1 ? '100%' : 'auto',
          height: activeAspect < 1 ? '100%' : 'auto',
        }
      : undefined;

  return (
    <div
      ref={containerRef}
      style={containerStyle}
      onClick={isFullscreen && !isIframeMode ? toggleControls : undefined}
      onPointerDown={(e) => handlePointerDown(e, 'move')}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      role="dialog"
      aria-label={`${isFullscreen ? 'Fullscreen' : 'Floating'} viewer: ${item.title}`}
      className={
        isFullscreen
          ? 'fixed inset-0 z-[100] bg-black flex items-center justify-center select-none'
          : 'fixed z-[95] rounded-2xl overflow-hidden bg-slate-950 shadow-[0_20px_54px_rgba(0,0,0,0.58)] ring-2 ring-white/25 select-none touch-none'
      }
    >
      {/* Media Surface */}
      <div
        style={fsAspectStyle}
        className={`relative flex items-center justify-center bg-black ${
          isFullscreen && (item.kind === 'document' || audioOnly)
            ? 'w-full h-full'
            : isFullscreen
              ? 'mx-auto my-auto'
              : 'w-full h-full'
        }`}
      >
        {item.kind === 'image' && (
          <img
            src={item.src}
            alt={item.title}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                const ratio = img.naturalWidth / img.naturalHeight;
                setNaturalAspect(ratio);
                if (!isFullscreen) setRect(computeInitialRect(item, ratio, sizeStep, false));
              }
            }}
            className="w-full h-full object-contain pointer-events-none"
          />
        )}

        {/* Native Video (switches to a true <audio> element when audioOnly is active for reliable background audio) */}
        {item.kind === 'video' && !nativeFailed && !audioOnly && (
          <video
            ref={videoRef}
            src={item.src}
            autoPlay
            playsInline
            muted={isMuted}
            preload="auto"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setDuration(Number.isFinite(v.duration) ? v.duration : 0);
              const resumeAt = pendingSeekRef.current ?? item.startTimeSec ?? 0;
              if (resumeAt > 0 && Math.abs(v.currentTime - resumeAt) > 1) {
                try {
                  v.currentTime = resumeAt;
                } catch {
                  // ignore
                }
              }
              pendingSeekRef.current = null;
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                const ratio = v.videoWidth / v.videoHeight;
                setNaturalAspect(ratio);
                if (!isFullscreen) {
                  setRect((prev) =>
                    clampPiPRect({ ...computeInitialRect(item, ratio, sizeStep, false), x: prev.x, y: prev.y }, 180, 120),
                  );
                }
              }
              if (!userPausedRef.current) void v.play().catch(() => {});
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onError={() => {
              if (item.drivePreviewUrl) setNativeFailed(true);
            }}
            className="w-full h-full object-contain bg-black"
          />
        )}

        {/* Audio-Only Backdrop */}
        {(item.kind === 'audio' || audioOnly) && (
          <div className="w-full h-full px-3.5 py-3 flex flex-col justify-center gap-2 bg-gradient-to-br from-[#0f2b26] via-[#111b21] to-[#1a222c] text-white">
            <div className="flex items-center gap-2.5 min-w-0 pr-20">
              <div className="h-9 w-9 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                <Headphones className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">{item.title}</p>
                <p className="text-[10px] text-emerald-300/90 truncate tabular-nums">
                  Audio Mode
                  {duration > 0 ? ` · ${formatClock(currentTime)} / ${formatClock(duration)}` : ''}
                </p>
              </div>
            </div>
            {useNativeAudioEl && (
              <audio
                ref={audioRef}
                src={item.src}
                autoPlay
                muted={isMuted}
                preload="auto"
                onLoadedMetadata={(e) => {
                  const a = e.currentTarget;
                  setDuration(Number.isFinite(a.duration) ? a.duration : 0);
                  const resumeAt = pendingSeekRef.current ?? 0;
                  if (resumeAt > 0 && Math.abs(a.currentTime - resumeAt) > 1) {
                    try {
                      a.currentTime = resumeAt;
                    } catch {
                      // ignore
                    }
                  }
                  pendingSeekRef.current = null;
                  if (!userPausedRef.current) void a.play().catch(() => {});
                }}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                className="hidden"
              />
            )}
          </div>
        )}

        {/* Sandboxed Embed / Document / Drive Fallback Iframe (no allow-popups so taps stay inside app!) */}
        {isIframeMode && iframeSrc && (
          <iframe
            src={iframeSrc}
            title={item.title}
            sandbox={sandboxAttr}
            className={
              audioOnly
                ? 'w-px h-px opacity-0 pointer-events-none absolute'
                : `w-full h-full border-0 ${item.kind === 'document' ? 'bg-white' : 'bg-black'}`
            }
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
          />
        )}
      </div>

      {/* Bottom-middle handle for iframes so user can drag or tap once anytime */}
      {isIframeMode && !controlsVisible && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            revealControls();
          }}
          onPointerDown={(e) => handlePointerDown(e, 'move')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-label="Show controls"
          className="absolute inset-x-0 bottom-0 h-8 z-30 flex items-center justify-center bg-gradient-to-t from-black/55 to-transparent hover:from-black/75 transition-colors cursor-grab active:cursor-grabbing"
        >
          <span className="h-1.5 w-16 rounded-full bg-white/90 shadow-sm" />
        </button>
      )}

      {/* Progress hairline for native audio/video */}
      {((item.kind === 'video' && !nativeFailed) || item.kind === 'audio') && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-white/15 z-20">
          <div
            className="h-full transition-[width] duration-150"
            style={{
              width: `${progressPct}%`,
              backgroundImage: 'linear-gradient(90deg, #10b981, #0ea5e9, #8b5cf6)',
            }}
          />
        </div>
      )}

      {/* Auto-hiding Controls Overlay (4s timeout, single tap to reveal) */}
      <div
        className={`absolute inset-0 z-30 flex flex-col justify-between transition-opacity duration-200 ${
          controlsVisible
            ? isIframeMode && !audioOnly
              ? 'opacity-100 pointer-events-none'
              : 'opacity-100 pointer-events-auto bg-gradient-to-b from-black/75 via-black/10 to-black/75'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Top Controls Bar */}
        <div className="flex items-center justify-between gap-1.5 px-2.5 pt-2 pb-1.5 bg-gradient-to-b from-black/85 to-black/25 pointer-events-auto">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {!isFullscreen && <GripHorizontal className="h-3.5 w-3.5 text-white/80 shrink-0" />}
            {item.kind === 'document' && <FileText className="h-3.5 w-3.5 text-rose-300 shrink-0" />}
            <span className="text-[11px] font-semibold text-white truncate drop-shadow">
              {item.title}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Play as Audio / Back to Video toggle */}
            {isVideoCapable && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleAudioOnly();
                }}
                className={`flex h-7 items-center justify-center gap-1 rounded-full px-2 text-[10px] font-semibold text-white ${
                  audioOnly ? 'bg-emerald-600' : 'bg-black/60 hover:bg-white/25'
                }`}
                title={audioOnly ? 'Show video' : 'Play as audio only'}
                aria-label={audioOnly ? 'Show video' : 'Play as audio only'}
              >
                {audioOnly ? <Video className="h-3 w-3" /> : <Headphones className="h-3 w-3" />}
                {isFullscreen && <span>{audioOnly ? 'Video' : 'Audio'}</span>}
              </button>
            )}

            {/* Aspect Ratio Switcher */}
            {!audioOnly && item.kind !== 'audio' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCycleAspect();
                }}
                className="flex h-7 items-center justify-center rounded-full bg-black/60 hover:bg-white/25 px-2 text-[9.5px] font-bold text-white uppercase"
                title="Switch aspect ratio (16:9, 4:3, 1:1, 3:4, 9:16, Doc)"
              >
                {aspectPreset === 'auto' ? 'Auto' : aspectPreset}
              </button>
            )}

            {/* Size S/M/L (when floating) */}
            {!isFullscreen && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCycleSize();
                }}
                className="flex h-7 items-center justify-center gap-0.5 rounded-full bg-black/60 hover:bg-white/25 px-2 text-[9.5px] font-bold text-white"
                title="Resize floating window"
              >
                <Scaling className="h-2.5 w-2.5" />
                {sizeStep === 0 ? 'S' : sizeStep === 2 ? 'L' : 'M'}
              </button>
            )}

            {/* Fullscreen <-> Floating PiP Window toggle */}
            {!audioOnly && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFullscreenMode();
                }}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 hover:bg-white/25 text-white"
                title={isFullscreen ? 'Switch to floating window' : 'Fullscreen'}
                aria-label={isFullscreen ? 'Switch to floating window' : 'Fullscreen'}
              >
                {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
              </button>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleClose();
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 hover:bg-red-500/85 text-white"
              title="Close player"
              aria-label="Close player"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Center Native Playback Controls */}
        {((item.kind === 'video' && !nativeFailed) || item.kind === 'audio') && (
          <div className="flex items-center justify-center gap-3 pointer-events-auto">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                seekBy(-10);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 hover:bg-white/25 text-white"
              aria-label="Back 10 seconds"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePlay();
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-950 shadow-lg"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="h-4.5 w-4.5 fill-current" /> : <Play className="h-4.5 w-4.5 fill-current ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                seekBy(10);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 hover:bg-white/25 text-white"
              aria-label="Forward 10 seconds"
            >
              <RotateCw className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Bottom Controls Bar */}
        <div className="flex items-center justify-between gap-2 px-2.5 pb-2 pt-1.5 bg-gradient-to-t from-black/75 to-transparent pointer-events-auto">
          <div className="flex items-center gap-1.5 min-w-0">
            {((item.kind === 'video' && !nativeFailed) || item.kind === 'audio') && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleMute();
                  }}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-black/60 hover:bg-white/25 text-white"
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                </button>
                <span className="text-[10.5px] font-medium text-white/90 tabular-nums drop-shadow">
                  {formatClock(currentTime)} / {formatClock(duration)}
                </span>
              </>
            )}

            {hasAltDocViewer && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setUseAltEmbed((p) => !p);
                  revealControls();
                }}
                className="rounded-full bg-black/65 hover:bg-white/25 px-2.5 py-1 text-[10px] font-semibold text-white"
              >
                {useAltEmbed ? 'Office Viewer' : 'Docs Viewer'}
              </button>
            )}
          </div>

          {!isFullscreen && (
            <button
              type="button"
              onPointerDown={(e) => handlePointerDown(e, 'resize')}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              title="Drag to resize"
              aria-label="Drag to resize"
              className="flex h-6 w-6 items-center justify-center rounded-full bg-white/25 hover:bg-white/40 text-white cursor-nwse-resize touch-none"
            >
              <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M10.5 3.5L3.5 10.5M10.5 7.5L7.5 10.5" />
              </svg>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
