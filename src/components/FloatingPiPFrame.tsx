import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Play,
  Pause,
  Maximize2,
  X,
  Volume2,
  VolumeX,
  PictureInPicture2,
  RotateCcw,
  RotateCw,
  Scaling,
  GripHorizontal,
} from 'lucide-react';

export interface PiPRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const CONTROLS_AUTO_HIDE_MS = 3000;
const EDGE_MARGIN = 10;

function getViewportBounds() {
  if (typeof window === 'undefined') return { vw: 390, vh: 844 };
  return { vw: window.innerWidth, vh: window.innerHeight };
}

export function computeDefaultPiPRect(
  aspectRatio: number,
  isVideo: boolean,
  sizeStep: 0 | 1 | 2 = 1,
): PiPRect {
  const { vw, vh } = getViewportBounds();
  const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? Math.min(2.6, Math.max(0.42, aspectRatio)) : 16 / 9;

  if (!isVideo) {
    const baseW = sizeStep === 0 ? 228 : sizeStep === 2 ? Math.min(360, vw - EDGE_MARGIN * 2) : Math.min(288, vw - EDGE_MARGIN * 2);
    const height = sizeStep === 0 ? 86 : sizeStep === 2 ? 128 : 104;
    const width = Math.max(200, Math.min(baseW, vw - EDGE_MARGIN * 2));
    return {
      x: Math.max(EDGE_MARGIN, vw - width - 14),
      y: Math.max(EDGE_MARGIN, vh - height - (vw < 768 ? 78 : 22)),
      width,
      height,
    };
  }

  // Adaptive sizing for ANY video aspect ratio: 16:9, 4:3, 1:1, 3:4, 9:16, etc.
  const sizeScale = sizeStep === 0 ? 0.42 : sizeStep === 2 ? 0.82 : 0.6;
  const maxW = Math.min(vw - EDGE_MARGIN * 2, Math.max(200, vw * (vw < 768 ? sizeScale + 0.14 : Math.min(0.46, sizeScale * 0.56))));
  const maxH = Math.min(vh - EDGE_MARGIN * 2 - 70, vh * (sizeStep === 0 ? 0.28 : sizeStep === 2 ? 0.58 : 0.42));

  let width = maxW;
  let height = width / safeAspect;
  if (height > maxH) {
    height = maxH;
    width = height * safeAspect;
  }
  const minW = Math.min(148, vw - EDGE_MARGIN * 2);
  if (width < minW) {
    width = minW;
    height = Math.min(maxH, width / safeAspect);
  }

  width = Math.round(width);
  height = Math.round(height);
  return {
    x: Math.max(EDGE_MARGIN, vw - width - 14),
    y: Math.max(EDGE_MARGIN, vh - height - (vw < 768 ? 82 : 24)),
    width,
    height,
  };
}

export function clampPiPRect(rect: PiPRect, minW = 148, minH = 78): PiPRect {
  const { vw, vh } = getViewportBounds();
  const maxW = Math.max(minW, vw - EDGE_MARGIN * 2);
  const maxH = Math.max(minH, vh - EDGE_MARGIN * 2);
  const width = Math.round(Math.max(minW, Math.min(rect.width, maxW)));
  const height = Math.round(Math.max(minH, Math.min(rect.height, maxH)));
  const x = Math.round(Math.max(EDGE_MARGIN, Math.min(rect.x, vw - width - EDGE_MARGIN)));
  const y = Math.round(Math.max(EDGE_MARGIN, Math.min(rect.y, vh - height - EDGE_MARGIN)));
  return { x, y, width, height };
}

interface FloatingPiPControlsOverlayProps {
  title: string;
  isVideo: boolean;
  isPlaying: boolean;
  isMuted: boolean;
  currentTime: number;
  duration: number;
  aspectRatio: number;
  canNativePiP: boolean;
  sizeStep: 0 | 1 | 2;
  rect: PiPRect;
  onChangeRect: (next: PiPRect) => void;
  onCycleSize: () => void;
  onTogglePlay: () => void;
  onToggleMute: () => void;
  onSeekDelta: (deltaSec: number) => void;
  onNativePiP: () => void;
  onExpand: () => void;
  onClose: () => void;
  captionText?: string;
  captionHighlight?: { text: string; active: boolean; spoken: boolean }[];
  showCaptions?: boolean;
  children?: ReactNode;
}

/**
 * Draggable, resizable floating Picture-in-Picture shell.
 * - Pointer drag moves window anywhere on screen (clamped to viewport).
 * - Corner grip handle resizes freely while preserving video aspect ratio.
 * - Single tap reveals playback controls while playing, auto-hiding after 4 seconds.
 * - Controls remain visible while paused so the Play button is always accessible.
 */
export function FloatingPiPFrame({
  title,
  isVideo,
  isPlaying,
  isMuted,
  currentTime,
  duration,
  aspectRatio,
  canNativePiP,
  sizeStep,
  rect,
  onChangeRect,
  onCycleSize,
  onTogglePlay,
  onToggleMute,
  onSeekDelta,
  onNativePiP,
  onExpand,
  onClose,
  captionText,
  captionHighlight,
  showCaptions = true,
  children,
}: FloatingPiPControlsOverlayProps) {
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimerRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origin: PiPRect;
    moved: boolean;
  } | null>(null);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleAutoHide = useCallback(() => {
    clearHideTimer();
    if (!isPlaying) return;
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, CONTROLS_AUTO_HIDE_MS);
  }, [clearHideTimer, isPlaying]);

  // While playing, auto-hide controls 4s after showing; while paused, keep visible
  useEffect(() => {
    if (!isPlaying) {
      clearHideTimer();
      setControlsVisible(true);
      return;
    }
    if (controlsVisible) {
      scheduleAutoHide();
    }
    return clearHideTimer;
  }, [isPlaying, controlsVisible, scheduleAutoHide, clearHideTimer]);

  // Clamp window safely inside viewport on rotation or resize
  useEffect(() => {
    const handleViewportResize = () => {
      onChangeRect(clampPiPRect(rect, isVideo ? 148 : 200, isVideo ? 88 : 82));
    };
    window.addEventListener('resize', handleViewportResize);
    return () => window.removeEventListener('resize', handleViewportResize);
  }, [rect, isVideo, onChangeRect]);

  const revealControlsBriefly = useCallback(() => {
    setControlsVisible(true);
    if (isPlaying) scheduleAutoHide();
  }, [isPlaying, scheduleAutoHide]);

  const handleSurfacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore drags that begin directly on a button or resize grip
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('[data-pip-resize="true"]')) return;
    dragStateRef.current = {
      pointerId: e.pointerId,
      mode: 'move',
      startX: e.clientX,
      startY: e.clientY,
      origin: rect,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    revealControlsBriefly();
    dragStateRef.current = {
      pointerId: e.pointerId,
      mode: 'resize',
      startX: e.clientX,
      startY: e.clientY,
      origin: rect,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (Math.hypot(dx, dy) > 5) {
      st.moved = true;
    }
    if (!st.moved) return;

    if (st.mode === 'move') {
      onChangeRect(
        clampPiPRect(
          {
            ...st.origin,
            x: st.origin.x + dx,
            y: st.origin.y + dy,
          },
          isVideo ? 148 : 200,
          isVideo ? 88 : 82,
        ),
      );
    } else {
      const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? Math.min(2.6, Math.max(0.42, aspectRatio)) : 16 / 9;
      if (isVideo) {
        const nextW = Math.max(148, st.origin.width + dx);
        const nextH = nextW / safeAspect;
        onChangeRect(
          clampPiPRect(
            { x: st.origin.x, y: st.origin.y, width: nextW, height: nextH },
            148,
            88,
          ),
        );
      } else {
        onChangeRect(
          clampPiPRect(
            {
              x: st.origin.x,
              y: st.origin.y,
              width: st.origin.width + dx,
              height: st.origin.height + dy,
            },
            200,
            82,
          ),
        );
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const wasTap = !st.moved && st.mode === 'move';
    dragStateRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore release errors
    }
    if (wasTap) {
      // Single tap toggles controls cleanly; when shown while playing, auto-hides after 4s
      setControlsVisible((prev) => {
        const next = !prev;
        if (next && isPlaying) {
          scheduleAutoHide();
        } else if (!next) {
          clearHideTimer();
        }
        return next;
      });
    } else if (isPlaying && controlsVisible) {
      scheduleAutoHide();
    }
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const isCompact = rect.width < 220;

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
      onPointerDown={handleSurfacePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      role="region"
      aria-label={`Floating player: ${title}`}
      className={`fixed z-[60] rounded-2xl overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.45)] ring-2 ring-white/25 touch-none select-none cursor-grab active:cursor-grabbing ${
        isVideo ? 'bg-transparent' : 'bg-slate-950'
      }`}
    >
      {/* Content slot (audio cover art / visual backdrop; video itself sits cleanly behind at matching coordinates) */}
      {children}

      {/* Live bottom caption bar in Picture-in-Picture mode (stays visible when controls auto-hide!) */}
      {showCaptions && Boolean(captionText || (captionHighlight && captionHighlight.length > 0)) && (
        <div
          className={`pointer-events-none absolute inset-x-1.5 z-20 flex justify-center transition-[bottom] duration-200 ${
            controlsVisible ? 'bottom-8' : 'bottom-2'
          }`}
        >
          <div className="max-w-full rounded-lg bg-black/78 px-2 py-0.5 text-center shadow-md">
            <p className="text-[10px] leading-tight font-medium text-white line-clamp-2">
              {captionHighlight && captionHighlight.length > 1
                ? captionHighlight.map((ph, idx) => (
                    <span
                      key={idx}
                      className={
                        ph.active
                          ? 'text-amber-300 font-semibold'
                          : ph.spoken
                            ? 'text-white'
                            : 'text-white/75'
                      }
                    >
                      {ph.text}
                      {idx < captionHighlight.length - 1 ? ' ' : ''}
                    </span>
                  ))
                : captionText}
            </p>
          </div>
        </div>
      )}

      {/* Always-subtle thin rainbow progress bar along very bottom edge */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-white/20 z-20">
        <div
          className="h-full transition-[width] duration-150"
          style={{
            width: `${progressPct}%`,
            backgroundImage: 'linear-gradient(90deg, #ef4444, #f59e0b, #10b981, #0ea5e9, #8b5cf6, #ec4899)',
          }}
        />
      </div>

      {/* Tap-to-show Controls Overlay (auto-hides after 3s while playing) */}
      <div
        className={`absolute inset-0 z-30 flex flex-col justify-between transition-opacity duration-200 ${
          controlsVisible
            ? 'opacity-100 pointer-events-auto bg-gradient-to-b from-black/65 via-black/25 to-black/75'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Top Row: drag pill + title + size/expand/close */}
        <div className="flex items-center justify-between gap-1 px-2 pt-1.5">
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <GripHorizontal className="h-3.5 w-3.5 text-white/75 shrink-0" />
            <span className="text-[10px] font-semibold text-white truncate drop-shadow">
              {title}
            </span>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            {canNativePiP && isVideo && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  revealControlsBriefly();
                  onNativePiP();
                }}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-black/45 hover:bg-white/25 text-white transition-colors"
                title="System Picture-in-Picture"
                aria-label="System Picture-in-Picture"
              >
                <PictureInPicture2 className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                revealControlsBriefly();
                onCycleSize();
              }}
              className="flex h-6 items-center justify-center gap-0.5 rounded-full bg-black/45 hover:bg-white/25 px-1.5 text-[9px] font-bold text-white transition-colors"
              title="Change floating window size"
              aria-label="Change floating window size"
            >
              <Scaling className="h-2.5 w-2.5" />
              {sizeStep === 0 ? 'S' : sizeStep === 2 ? 'L' : 'M'}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onExpand();
              }}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-black/45 hover:bg-white/25 text-white transition-colors"
              title="Open full player"
              aria-label="Open full player"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-black/45 hover:bg-red-500/80 text-white transition-colors"
              title="Close player"
              aria-label="Close player"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Center Row: Skip back / Play-Pause / Skip forward */}
        <div className="flex items-center justify-center gap-2.5">
          {!isCompact && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                revealControlsBriefly();
                onSeekDelta(-10);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-black/45 hover:bg-white/25 text-white transition-colors"
              title="Back 10 seconds"
              aria-label="Back 10 seconds"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePlay();
              revealControlsBriefly();
            }}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-slate-950 shadow-lg hover:scale-105 active:scale-95 transition-transform"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-4 w-4 fill-current ml-0.5" />
            )}
          </button>
          {!isCompact && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                revealControlsBriefly();
                onSeekDelta(10);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-black/45 hover:bg-white/25 text-white transition-colors"
              title="Forward 10 seconds"
              aria-label="Forward 10 seconds"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Bottom Row: Mute + Resize corner handle */}
        <div className="flex items-center justify-between px-2 pb-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              revealControlsBriefly();
              onToggleMute();
            }}
            className="flex h-6 w-6 items-center justify-center rounded-full bg-black/45 hover:bg-white/25 text-white transition-colors"
            title={isMuted ? 'Unmute' : 'Mute'}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
          </button>

          <button
            type="button"
            data-pip-resize="true"
            onPointerDown={handleResizePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            title="Drag to resize window"
            aria-label="Drag to resize window"
            className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20 hover:bg-white/35 text-white cursor-nwse-resize touch-none"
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
