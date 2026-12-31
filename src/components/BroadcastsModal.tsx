import { AnimatePresence, motion } from 'framer-motion';
import { Bell, X, Pin, ExternalLink, Megaphone, Sparkles } from 'lucide-react';
import {
  BROADCAST_TAGS,
  CREATOR_PROFILE,
  isValidSafeHref,
  type BroadcastMessage,
} from '../types';
import { ScriptureText } from './ScriptureText';
import type { BibleRefTarget } from '../lib/bibleRefParser';

interface BroadcastsModalProps {
  open: boolean;
  onClose: () => void;
  broadcasts: BroadcastMessage[];
  errorMsg?: string;
  lastReadMs: number;
  isOwner: boolean;
  onOpenComposer?: () => void;
  onOpenBibleRef?: (target: BibleRefTarget) => void;
}

export function getBroadcastTimeMs(item: BroadcastMessage): number {
  const ts = item.createdAt as { toMillis?: () => number; seconds?: number } | string | number | undefined;
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

function formatBroadcastDate(item: BroadcastMessage): string {
  const ms = getBroadcastTimeMs(item);
  if (!ms) return 'Just now';
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function BroadcastsModal({
  open,
  onClose,
  broadcasts,
  errorMsg,
  lastReadMs,
  isOwner,
  onOpenComposer,
  onOpenBibleRef,
}: BroadcastsModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Developer updates and messages"
        >
          <motion.div
            initial={{ opacity: 0, y: 28, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#171b23] text-[#1f1f1f] dark:text-[#e8eaed] shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
          >
            {/* Header */}
            <div className="relative flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80 shrink-0">
              <div
                aria-hidden="true"
                className="sacred-header-glow pointer-events-none absolute inset-x-0 bottom-0 h-[2px]"
              />
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-2xl overflow-hidden ring-2 ring-indigo-500/30 shrink-0 bg-indigo-950">
                  <img
                    src="/pwa-192x192.png"
                    alt="Righteous Living"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base sm:text-lg font-bold tracking-tight rl-gradient-brand truncate">
                    Updates & Announcements
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Direct messages from {CREATOR_PROFILE.name}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {isOwner && onOpenComposer && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenComposer();
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-indigo-600 to-fuchsia-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition-opacity"
                  >
                    <Megaphone className="h-3 w-3" />
                    Post
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  aria-label="Close updates"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Message Feed */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3.5">
              {errorMsg && broadcasts.length === 0 ? (
                <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-xs text-red-700 dark:text-red-300 break-words">
                  Could not load updates right now: {errorMsg}
                </div>
              ) : broadcasts.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-500">
                    <Bell className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold">You’re all caught up!</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                      Official updates, new features, and encouragement messages from the developer will appear right here.
                    </p>
                  </div>
                </div>
              ) : (
                broadcasts.map((msg) => {
                  const tagMeta = BROADCAST_TAGS[msg.tag] || BROADCAST_TAGS.update;
                  const msgMs = getBroadcastTimeMs(msg);
                  const isNew = msgMs > lastReadMs && lastReadMs > 0;
                  const safeActionUrl = msg.actionUrl && isValidSafeHref(msg.actionUrl) ? msg.actionUrl : '';

                  return (
                    <article
                      key={msg.id}
                      className={`rounded-2xl p-4 space-y-2.5 border transition-colors ${
                        msg.pinned
                          ? 'bg-gradient-to-br from-indigo-50/90 via-purple-50/70 to-amber-50/70 dark:from-indigo-950/55 dark:via-purple-950/40 dark:to-amber-950/25 border-indigo-200 dark:border-indigo-800/70'
                          : 'bg-slate-50/80 dark:bg-[#1e232e] border-slate-200/80 dark:border-slate-700/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${tagMeta.badgeClass}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${tagMeta.dotClass}`} />
                            {tagMeta.label}
                          </span>
                          {msg.pinned && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              <Pin className="h-3 w-3" />
                              Pinned
                            </span>
                          )}
                          {isNew && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-600 dark:text-rose-400">
                              <Sparkles className="h-2.5 w-2.5" />
                              New
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatBroadcastDate(msg)}
                        </span>
                      </div>

                      <h3 className="font-display text-sm sm:text-base font-bold leading-snug">
                        {msg.title}
                      </h3>

                      <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words">
                        <ScriptureText
                          text={msg.message}
                          onOpenBibleRef={
                            onOpenBibleRef
                              ? (target) => {
                                  onClose();
                                  onOpenBibleRef(target);
                                }
                              : undefined
                          }
                        />
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          — {msg.authorName || 'TALENT BRUICE'}
                        </span>
                        {safeActionUrl && (
                          <a
                            href={safeActionUrl}
                            target={safeActionUrl.startsWith('http') ? '_blank' : undefined}
                            rel={safeActionUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-fg)] hover:opacity-90 transition-opacity"
                          >
                            {msg.actionLabel?.trim() || 'Open link'}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
