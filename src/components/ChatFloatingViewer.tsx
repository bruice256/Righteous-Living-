import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  FileText,
  GripHorizontal,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Scaling,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { clampPiPRect, type PiPRect } from './FloatingPiPFrame';

export type FloatingMediaKind = 'video' | 'audio' | 'image' | 'embed' | 'document';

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
}

type AspectPreset = 'auto' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16' | 'doc';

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

function computeInitialRect(item: ChatFloatingMediaItem, ratio: number, sizeStep: 0 | 1 | 2): PiPRect {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? Math.min(2.4, Math.max(0.45, ratio)) : 16 / 9;

  if (item.kind === 'audio') {
    const w = Math.min(vw - EDGE_PAD * 2, sizeStep === 0 ? 250 : sizeStep === 2 ? 360 : 300);
    const h = sizeStep === 0 ? 112 : sizeStep === 2 ? 156 : 132;
    return clampPiPRect({ x: vw - w - 14, y: vh - h - (vw < 768 ? 82 : 24), width: w, height: h }, 220, 96);
  }

  if (item.kind === 'document') {
    const scale = sizeStep === 0 ? 0.62 : sizeStep === 2 ? 0.92 : 0.78;
    const maxW = Math.min(vw - EDGE_PAD * 2, vw < 768 ? Math.round(vw * scale) : Math.round(Math.min(540, vw * 0.5)));
    const maxH = Math.min(vh - EDGE_PAD * 2 - 48, Math.round(vh * (sizeStep === 0 ? 0.48 : sizeStep === 2 ? 0.8 : 0.66)));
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

  // Video / Image / Embed across 16:9, 4:3, 1:1, 3:4, 9:16
  const scale = sizeStep === 0 ? 0.54 : sizeStep === 2 ? 0.92 : 0.74;
  const maxW = Math.min(vw - EDGE_PAD * 2, vw < 768 ? Math.round(vw * scale) : Math.round(Math.min(580, vw * (sizeStep === 2 ? 0.64 : sizeStep === 0 ? 0.34 : 0.48))));
  const maxH = Math.min(vh - EDGE_PAD * 2 - 54, Math.round(vh * (sizeStep === 0 ? 0.36 : sizeStep === 2 ? 0.76 : 0.56)));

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
 * Movable, resizable floating viewer for Chat videos, audios, images, embeds, PDFs, and Office docs.
 * - Supports 16:9, 4:3, 1:1, 3:4, 9:16, and portrait document ratios.
 * - Defaults video embeds to highest quality.
 * - Auto-hides controls after 4 seconds; single tap reveals them again.
 */
export function ChatFloatingViewer({ item, onClose }: ChatFloatingViewerProps) {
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

  const [sizeStep, setSizeStep] = useState<0 | 1 | 2>(1);
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>('auto');
  const [naturalAspect, setNaturalAspect] = useState<number>(16 / 9);
  const [rect, setRect] = useState<PiPRect>(() =>
    item ? computeInitialRect(item, item.kind === 'document' ? 0.72 : 16 / 9, 1) : { x: 16, y: 120, width: 320, height: 200 },
  );
  const [controlsVisible, setControlsVisible] = useState(true);
  const [useAltEmbed, setUseAltEmbed] = useState(false);
  const [nativeFailed, setNativeFailed] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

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

  // Reset layout whenever a new item is opened
  useEffect(() => {
    if (!item) return;
    const defaultRatio =
      item.kind === 'document'
        ? 0.72
        : item.provider === 'SoundCloud' || item.provider === 'Spotify'
          ? 2.0
          : 16 / 9;
    setAspectPreset(item.kind === 'document' ? 'doc' : 'auto');
    setNaturalAspect(defaultRatio);
    setSizeStep(1);
    setUseAltEmbed(false);
    setNativeFailed(false);
    setControlsVisible(true);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(item.kind === 'video' || item.kind === 'audio');
    setRect(computeInitialRect(item, defaultRatio, 1));
  }, [item]);

  // Keep within viewport on screen rotation / resize
  useEffect(() => {
    if (!item) return;
    const onResize = () => {
      setRect((prev) => clampPiPRect(prev, item.kind === 'audio' ? 220 : 180, item.kind === 'audio' ? 96 : 120));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [item]);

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
    if (controlsVisible) {
      scheduleHide();
    } else {
      clearHideTimer();
    }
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
    const nextRect = computeInitialRect(item, nextRatio, sizeStep);
    setRect((prev) => clampPiPRect({ ...nextRect, x: prev.x, y: prev.y }, 180, 120));
    revealControls();
  };

  const handleCycleSize = () => {
    if (!item) return;
    const nextStep: 0 | 1 | 2 = sizeStep === 0 ? 1 : sizeStep === 1 ? 2 : 0;
    setSizeStep(nextStep);
    const nextRect = computeInitialRect(item, activeAspect, nextStep);
    setRect((prev) => clampPiPRect({ ...nextRect, x: prev.x, y: prev.y }, item.kind === 'audio' ? 220 : 180, item.kind === 'audio' ? 96 : 120));
    revealControls();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>, mode: 'move' | 'resize') => {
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
          item.kind === 'audio' ? 220 : 180,
          item.kind === 'audio' ? 96 : 120,
        ),
      );
    } else if (item.kind === 'audio' || item.kind === 'document') {
      setRect(
        clampPiPRect(
          { x: st.origin.x, y: st.origin.y, width: st.origin.width + dx, height: st.origin.height + dy },
          item.kind === 'audio' ? 220 : 200,
          item.kind === 'audio' ? 96 : 180,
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
    if (wasTap) {
      toggleControls();
    } else if (controlsVisible) {
      scheduleHide();
    }
  };

  const activeMediaEl = () => (item?.kind === 'audio' ? audioRef.current : videoRef.current);

  const togglePlay = () => {
    const el = activeMediaEl();
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
    revealControls();
  };

  const toggleMute = () => {
    const el = activeMediaEl();
    if (!el) return;
    el.muted = !el.muted;
    setIsMuted(el.muted);
    revealControls();
  };

  const seekBy = (delta: number) => {
    const el = activeMediaEl();
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(el.duration || Infinity, el.currentTime + delta));
    revealControls();
  };

  if (!item) return null;

  const iframeSrc =
    item.kind === 'video' && nativeFailed
      ? item.drivePreviewUrl || ''
      : useAltEmbed && item.altEmbedUrl
        ? item.altEmbedUrl
        : item.embedUrl || item.src;

  const hasAltDocViewer = item.kind === 'document' && Boolean(item.altEmbedUrl);
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      style={{
        left: 0,
        top: 0,
        transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        willChange: 'transform',
      }}
      onPointerDown={(e) => handlePointerDown(e, 'move')}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      role="dialog"
      aria-label={`Floating viewer: ${item.title}`}
      className="fixed z-[95] rounded-2xl overflow-hidden bg-slate-950 shadow-[0_20px_54px_rgba(0,0,0,0.58)] ring-2 ring-white/25 select-none touch-none"
    >
      {/* Media Surface */}
      <div className="relative w-full h-full flex items-center justify-center bg-black">
        {item.kind === 'image' && (
          <img
            src={item.src}
            alt={item.title}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                const ratio = img.naturalWidth / img.naturalHeight;
                setNaturalAspect(ratio);
                setRect(computeInitialRect(item, ratio, sizeStep));
              }
            }}
            className="w-full h-full object-contain pointer-events-none"
          />
        )}

        {item.kind === 'video' && !nativeFailed && (
          <video
            ref={videoRef}
            src={item.src}
            autoPlay
            playsInline
            preload="auto"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setDuration(Number.isFinite(v.duration) ? v.duration : 0);
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                const ratio = v.videoWidth / v.videoHeight;
                setNaturalAspect(ratio);
                setRect((prev) => clampPiPRect({ ...computeInitialRect(item, ratio, sizeStep), x: prev.x, y: prev.y }, 180, 120));
              }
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

        {item.kind === 'audio' && (
          <div className="w-full h-full px-3.5 py-3 flex flex-col justify-center gap-2 bg-gradient-to-br from-[#0f2b26] via-[#111b21] to-[#1a222c] text-white">
            <div className="flex items-center gap-2.5 min-w-0 pr-16">
              <div className="h-9 w-9 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                <Headphones className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">{item.title}</p>
                <p className="text-[10px] text-white/60 truncate tabular-nums">
                  {formatClock(currentTime)} / {formatClock(duration)}
                </p>
              </div>
            </div>
            <audio
              ref={audioRef}
              src={item.src}
              autoPlay
              onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              className="hidden"
            />
          </div>
        )}

        {isIframeMode && iframeSrc && (
          <iframe
            src={iframeSrc}
            title={item.title}
            className={`w-full h-full border-0 ${item.kind === 'document' ? 'bg-white' : 'bg-black'}`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
          />
        )}
      </div>

      {/* Slim always-available drag/reveal strip for iframe content so users can drag or tap once anytime */}
      {isIframeMode && !controlsVisible && (
        <button
          type="button"
          onPointerDown={(e) => handlePointerDown(e, 'move')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-label="Show floating controls or drag window"
          className="absolute inset-x-0 top-0 h-5 z-30 flex items-center justify-center bg-black/25 hover:bg-black/45 transition-colors cursor-grab active:cursor-grabbing"
        >
          <span className="h-1 w-9 rounded-full bg-white/75" />
        </button>
      )}

      {/* Progress hairline for native audio/video */}
      {(item.kind === 'video' && !nativeFailed) || item.kind === 'audio' ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-white/15 z-20">
          <div
            className="h-full transition-[width] duration-150"
            style={{
              width: `${progressPct}%`,
              backgroundImage: 'linear-gradient(90deg, #10b981, #0ea5e9, #8b5cf6)',
            }}
          />
        </div>
      ) : null}

      {/* Auto-hiding Controls Overlay (4s timeout, single tap to reveal) */}
      <div
        className={`absolute inset-0 z-30 flex flex-col justify-between transition-opacity duration-200 ${
          controlsVisible
            ? isIframeMode
              ? 'opacity-100 pointer-events-none'
              : 'opacity-100 pointer-events-auto bg-gradient-to-b from-black/70 via-black/15 to-black/75'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Top Controls Bar */}
        <div className="flex items-center justify-between gap-1 px-2 pt-1.5 pb-1 bg-gradient-to-b from-black/80 to-black/25 pointer-events-auto">
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <GripHorizontal className="h-3.5 w-3.5 text-white/80 shrink-0" />
            {item.kind === 'document' && <FileText className="h-3 w-3 text-rose-300 shrink-0" />}
            <span className="text-[10.5px] font-semibold text-white truncate drop-shadow">
              {item.title}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {item.kind !== 'audio' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCycleAspect();
                }}
                className="flex h-6 items-center justify-center rounded-full bg-black/55 hover:bg-white/25 px-1.5 text-[9.5px] font-bold text-white uppercase"
                title="Switch aspect ratio (16:9, 4:3, 1:1, 3:4, 9:16, Doc)"
              >
                {aspectPreset === 'auto' ? 'Auto' : aspectPreset}
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleCycleSize();
              }}
              className="flex h-6 items-center justify-center gap-0.5 rounded-full bg-black/55 hover:bg-white/25 px-1.5 text-[9.5px] font-bold text-white"
              title="Resize floating window"
            >
              <Scaling className="h-2.5 w-2.5" />
              {sizeStep === 0 ? 'S' : sizeStep === 2 ? 'L' : 'M'}
            </button>
            <a
              href={item.openHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-black/55 hover:bg-white/25 text-white"
              title="Open externally"
              aria-label="Open externally"
            >
              <ExternalLink className="h-3 w-3" />
            </a>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-black/55 hover:bg-red-500/85 text-white"
              title="Close floating window"
              aria-label="Close floating window"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Center Native Playback Controls */}
        {((item.kind === 'video' && !nativeFailed) || item.kind === 'audio') && (
          <div className="flex items-center justify-center gap-2.5 pointer-events-auto">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                seekBy(-10);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 hover:bg-white/25 text-white"
              aria-label="Back 10 seconds"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePlay();
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-950 shadow-lg"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                seekBy(10);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 hover:bg-white/25 text-white"
              aria-label="Forward 10 seconds"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Bottom Controls Bar */}
        <div className="flex items-center justify-between gap-2 px-2 pb-1.5 pt-1 bg-gradient-to-t from-black/75 to-transparent pointer-events-auto">
          <div className="flex items-center gap-1.5 min-w-0">
            {((item.kind === 'video' && !nativeFailed) || item.kind === 'audio') && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleMute();
                  }}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-black/55 hover:bg-white/25 text-white"
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                </button>
                <span className="text-[10px] font-medium text-white/90 tabular-nums drop-shadow">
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
                className="rounded-full bg-black/60 hover:bg-white/25 px-2.5 py-1 text-[10px] font-semibold text-white"
              >
                {useAltEmbed ? 'Office Viewer' : 'Docs Viewer'}
              </button>
            )}
          </div>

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
        </div>
      </div>
    </div>
  );
}
