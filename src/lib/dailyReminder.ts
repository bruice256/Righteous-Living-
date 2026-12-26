import type { UserPreferences } from '../types';

const LAST_FIRED_KEY = 'rl_daily_reminder_last_date_v1';

const DAILY_INVITE_MESSAGES: Array<{ title: string; body: string }> = [
  {
    title: 'Good morning in Righteous Living',
    body: 'Pause a few peaceful minutes today for prayer, Scripture, and fellowship with God.',
  },
  {
    title: 'Your daily Word is waiting',
    body: 'Open Righteous Living to walk closely with Jesus through guided audio prayer and the Bible.',
  },
  {
    title: 'Take a quiet breath with God',
    body: 'Step away from the rush for a moment of devotion, worship, and reflection in Righteous Living.',
  },
  {
    title: 'Stay rooted in grace today',
    body: 'Read today’s chapter, pray aloud, and carry peace into everything you do today.',
  },
  {
    title: 'A gentle reminder to pray',
    body: 'Righteous Living is ready whenever you want to listen, reflect, and grow in faith.',
  },
  {
    title: 'Feed your spirit today',
    body: 'Explore gospel songs, Bible stories, and aligned audio-text prayer inside Righteous Living.',
  },
  {
    title: 'Walk rightly with God today',
    body: 'Begin or end your day encouraged by Scripture and shared fellowship in Righteous Living.',
  },
];

export function getTodayDateStamp(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailyReminderMessage(date = new Date()): { title: string; body: string } {
  const dayOfYear = Math.floor(
    (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
      Date.UTC(date.getFullYear(), 0, 0)) /
      86400000,
  );
  return DAILY_INVITE_MESSAGES[Math.abs(dayOfYear) % DAILY_INVITE_MESSAGES.length];
}

export async function showDailyNotification(title: string, body: string): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;

  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: 'righteous-living-daily-reminder',
    renotify: false,
  } as NotificationOptions;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    }
  } catch {
    // Fall through to standard Notification API
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

export async function checkAndFireDailyReminder(prefs: UserPreferences): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (!prefs.reminderEnabled || Notification.permission !== 'granted') return false;

  const now = new Date();
  const todayStamp = getTodayDateStamp(now);
  try {
    if (localStorage.getItem(LAST_FIRED_KEY) === todayStamp) return false;
  } catch {
    return false;
  }

  const [hhRaw, mmRaw] = (prefs.reminderTime || '07:00').split(':');
  const targetH = Number(hhRaw);
  const targetM = Number(mmRaw);
  if (!Number.isFinite(targetH) || !Number.isFinite(targetM)) return false;

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const targetMinutes = targetH * 60 + targetM;
  if (nowMinutes < targetMinutes) return false;

  const msg = getDailyReminderMessage(now);
  const delivered = await showDailyNotification(msg.title, msg.body);
  if (delivered) {
    try {
      localStorage.setItem(LAST_FIRED_KEY, todayStamp);
    } catch {
      // Ignore storage quota errors
    }
  }
  return delivered;
}
