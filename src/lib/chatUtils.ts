export interface ChatProfile {
  uid: string;
  displayName: string;
  statusText?: string;
  bio?: string;
  photoUrl?: string;
  updatedAt?: unknown;
}

export interface ChatRoom {
  id: string;
  type: 'direct' | 'group';
  name: string;
  description?: string;
  memberIds: string[];
  adminIds: string[];
  createdBy: string;
  lastMessageText?: string;
  lastMessageBy?: string;
  lastMessageAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  type: 'text' | 'voice';
  text: string;
  voiceData?: string;
  voiceMime?: string;
  voiceDurationSec?: number;
  replyToId?: string;
  replyToText?: string;
  replyToSender?: string;
  forwardedFrom?: string;
  pinned?: boolean;
  reactions?: Record<string, string[]>;
  readBy?: string[];
  editedAt?: unknown;
  createdAt?: unknown;
}

export type ChatBubbleTone = 'emerald' | 'default' | 'sky' | 'gold';
export type ChatWallpaper = 'doodle' | 'plain' | 'emerald' | 'midnight' | 'sand';
export type ChatFontSize = 'sm' | 'md' | 'lg';

export interface LocalChatSettings {
  bubbleTone: ChatBubbleTone;
  wallpaper: ChatWallpaper;
  fontSize: ChatFontSize;
  mutedChatIds: string[];
  archivedChatIds: string[];
  blockedUids: string[];
  starredMessageIds: string[];
  lastSeenByRoom: Record<string, number>;
  draftsByRoom: Record<string, string>;
  enterToSend: boolean;
  autoPreviewMedia: boolean;
  sendReadReceipts: boolean;
  notificationSound: boolean;
}

const CHAT_SETTINGS_KEY = 'righteous_living_chat_settings_v2';
const LEGACY_SETTINGS_KEY = 'righteous_living_chat_settings_v1';

export const DEFAULT_CHAT_SETTINGS: LocalChatSettings = {
  bubbleTone: 'emerald',
  wallpaper: 'doodle',
  fontSize: 'md',
  mutedChatIds: [],
  archivedChatIds: [],
  blockedUids: [],
  starredMessageIds: [],
  lastSeenByRoom: {},
  draftsByRoom: {},
  enterToSend: true,
  autoPreviewMedia: true,
  sendReadReceipts: true,
  notificationSound: true,
};

export function loadChatSettings(): LocalChatSettings {
  try {
    const raw = localStorage.getItem(CHAT_SETTINGS_KEY) || localStorage.getItem(LEGACY_SETTINGS_KEY);
    if (!raw) return DEFAULT_CHAT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<LocalChatSettings>;
    return {
      bubbleTone: parsed.bubbleTone || 'emerald',
      wallpaper: parsed.wallpaper || 'doodle',
      fontSize: parsed.fontSize || 'md',
      mutedChatIds: Array.isArray(parsed.mutedChatIds) ? parsed.mutedChatIds : [],
      archivedChatIds: Array.isArray(parsed.archivedChatIds) ? parsed.archivedChatIds : [],
      blockedUids: Array.isArray(parsed.blockedUids) ? parsed.blockedUids : [],
      starredMessageIds: Array.isArray(parsed.starredMessageIds) ? parsed.starredMessageIds : [],
      lastSeenByRoom: parsed.lastSeenByRoom && typeof parsed.lastSeenByRoom === 'object' ? parsed.lastSeenByRoom : {},
      draftsByRoom: parsed.draftsByRoom && typeof parsed.draftsByRoom === 'object' ? parsed.draftsByRoom : {},
      enterToSend: parsed.enterToSend !== false,
      autoPreviewMedia: parsed.autoPreviewMedia !== false,
      sendReadReceipts: parsed.sendReadReceipts !== false,
      notificationSound: parsed.notificationSound !== false,
    };
  } catch {
    return DEFAULT_CHAT_SETTINGS;
  }
}

export function saveChatSettings(next: LocalChatSettings): void {
  try {
    localStorage.setItem(CHAT_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors gracefully
  }
}

/**
 * Deterministic SHA-256 hex digest of normalized email (64 hex chars, Firestore ID-safe).
 * Allows exact email lookup via chatDirectory/{hash} without ever storing or listing raw emails.
 */
export async function hashEmailForDirectory(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const enc = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Deterministic room ID for a 1-on-1 direct chat so duplicates are never created.
 */
export function buildDirectChatId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort();
  return `dm_${sorted[0].slice(0, 20)}_${sorted[1].slice(0, 20)}`;
}

export function toDateObj(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Date) return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate();
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
    return new Date((val as { seconds: number }).seconds * 1000);
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

export function formatChatTimestamp(val: unknown): string {
  const date = toDateObj(val);
  if (!date) return '';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 7) {
    return date.toLocaleDateString(undefined, { weekday: 'short' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatBubbleTime(val: unknown): string {
  const date = toDateObj(val);
  if (!date) return 'Sending…';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function formatDateDivider(val: unknown): string {
  const date = toDateObj(val);
  if (!date) return 'Today';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return date.toLocaleDateString(undefined, { weekday: 'long' });
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function getTimestampMs(val: unknown): number {
  const date = toDateObj(val);
  return date ? date.getTime() : 0;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'F';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function getBubbleClasses(tone: ChatBubbleTone, isMine: boolean): string {
  if (!isMine) {
    return 'bg-white dark:bg-[#1f2c34] text-[#111b21] dark:text-[#e9edef] border border-slate-200/70 dark:border-slate-700/40';
  }
  switch (tone) {
    case 'emerald':
      return 'bg-[#d9fdd3] dark:bg-[#005c4b] text-[#111b21] dark:text-[#e9edef] border border-emerald-200/70 dark:border-[#0a6b58]/60';
    case 'sky':
      return 'bg-[#d6ecff] dark:bg-[#0d4a73] text-[#0f172a] dark:text-[#e9edef] border border-sky-200/70 dark:border-sky-700/50';
    case 'gold':
      return 'bg-[#fef3c7] dark:bg-[#6e4710] text-[#1f1606] dark:text-[#fff7ed] border border-amber-200/70 dark:border-amber-700/50';
    default:
      return 'bg-[var(--accent)] text-[var(--accent-fg)] border border-transparent';
  }
}

export function isLightMineBubble(tone: ChatBubbleTone): boolean {
  return tone !== 'default';
}

export function getWallpaperClasses(wallpaper: ChatWallpaper): string {
  switch (wallpaper) {
    case 'emerald':
      return 'bg-[#e6f3ec] dark:bg-[#0a1d19]';
    case 'midnight':
      return 'bg-[#e4eaf2] dark:bg-[#0b141a]';
    case 'sand':
      return 'bg-[#f4eee4] dark:bg-[#1a1612]';
    case 'plain':
      return 'bg-[#f3f4f6] dark:bg-[#111820]';
    case 'doodle':
    default:
      return 'bg-[#efeae2] dark:bg-[#0b141a] bg-[radial-gradient(rgba(15,23,42,0.06)_1px,transparent_1px)] dark:bg-[radial-gradient(rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:20px_20px]';
  }
}

export function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Continue
    }
  }
  return '';
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not encode voice note.'));
    reader.readAsDataURL(blob);
  });
}

export const QUICK_REACTIONS = ['🙏', '❤️', '👍', '🔥', '😊', '✨'];
export const MAX_VOICE_DATA_CHARS = 375000;
export const MAX_VOICE_SECONDS = 45;
