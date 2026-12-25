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
  createdAt?: unknown;
}

export type ChatBubbleTone = 'default' | 'sage' | 'sky' | 'gold';

export interface LocalChatSettings {
  bubbleTone: ChatBubbleTone;
  mutedChatIds: string[];
  enterToSend: boolean;
}

const CHAT_SETTINGS_KEY = 'righteous_living_chat_settings_v1';

export const DEFAULT_CHAT_SETTINGS: LocalChatSettings = {
  bubbleTone: 'default',
  mutedChatIds: [],
  enterToSend: true,
};

export function loadChatSettings(): LocalChatSettings {
  try {
    const raw = localStorage.getItem(CHAT_SETTINGS_KEY);
    if (!raw) return DEFAULT_CHAT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<LocalChatSettings>;
    return {
      bubbleTone: parsed.bubbleTone || 'default',
      mutedChatIds: Array.isArray(parsed.mutedChatIds) ? parsed.mutedChatIds : [],
      enterToSend: parsed.enterToSend !== false,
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

export function formatChatTimestamp(val: unknown): string {
  if (!val) return '';
  let date: Date | null = null;
  if (val instanceof Date) date = val;
  else if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    date = (val as { toDate: () => Date }).toDate();
  } else if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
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

export function getTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().getTime();
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'F';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function getBubbleClasses(tone: ChatBubbleTone, isMine: boolean): string {
  if (!isMine) {
    return 'bg-white dark:bg-[#1e232c] text-[#1f1f1f] dark:text-[#e9edf5] border border-slate-200/80 dark:border-slate-700/80';
  }
  switch (tone) {
    case 'sage':
      return 'bg-emerald-700 dark:bg-emerald-800 text-white border border-emerald-700/40';
    case 'sky':
      return 'bg-sky-700 dark:bg-sky-800 text-white border border-sky-700/40';
    case 'gold':
      return 'bg-amber-700 dark:bg-amber-800 text-white border border-amber-700/40';
    default:
      return 'bg-[var(--accent)] text-[var(--accent-fg)] border border-transparent';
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

export const MAX_VOICE_DATA_CHARS = 375000;
export const MAX_VOICE_SECONDS = 45;
