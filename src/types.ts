export type ContentCategory =
  | 'meditation'
  | 'devotion'
  | 'prayer'
  | 'bible'
  | 'bible_story'
  | 'song'
  | 'video'
  | 'resource';

export type MediaType = 'audio' | 'video' | 'document' | 'none';
export type AmbientPreset = 'none' | 'warm_pad' | 'soft_rain' | 'dawn_chime' | 'gentle_drone';
export type ColorTheme = 'blue' | 'olive' | 'teal' | 'amber' | 'plum' | 'rose';
export type AppearanceMode = 'system' | 'light' | 'dark';
export type FontFamily = 'sans' | 'serif';
export type FontSize = 'sm' | 'md' | 'lg' | 'xl';
export type JournalMood = 'peaceful' | 'grateful' | 'hopeful' | 'seeking' | 'heavy';
export type PrayerCategory = 'thanksgiving' | 'healing' | 'guidance' | 'family' | 'world' | 'other';

export interface TranscriptCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  label?: string;
}

export interface ContentItem {
  id: string;
  title: string;
  subtitle?: string;
  category: ContentCategory;
  publishDate: string; // YYYY-MM-DD
  speaker?: string;
  scriptureRef?: string;
  summary?: string;
  durationSec: number;
  mediaType: MediaType;
  mediaUrl?: string;
  downloadUrl?: string;
  coverImageUrl?: string;
  fileName?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  chunkCount?: number;
  cues?: TranscriptCue[];
  ambientPreset?: AmbientPreset;
  published: boolean;
  featured?: boolean;
  showOnToday?: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  isBuiltInOffline?: boolean;
}

export interface SavedQuote {
  id: string;
  text: string;
  label?: string;
  sourceTitle: string;
  scriptureRef?: string;
  savedAt: string;
}

export interface AppSettings {
  appName: string;
  tagline?: string;
  organization?: string;
  welcomeMessage?: string;
  announcement?: string;
  defaultColorTheme: ColorTheme;
  contactUrl?: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface UserPreferences {
  displayName?: string;
  colorTheme: ColorTheme;
  appearanceMode: AppearanceMode;
  fontFamily: FontFamily;
  fontSize: FontSize;
  animationsEnabled: boolean;
  autoScroll: boolean;
  autoAdvance: boolean;
  ambientPreset: AmbientPreset;
  ambientVolume: number;
  reminderEnabled: boolean;
  reminderTime: string;
  streakCount: number;
  completedCount: number;
  lastActiveDate?: string;
  backendBaseUrl?: string;
  uiLanguage?: 'en' | 'nyn' | 'lg' | 'sw';
  uiFont?: string;
  browserDesktopMode?: boolean;
  keepScreenAwake?: boolean;
  soundEffects?: boolean;
}

export interface JournalEntry {
  id: string;
  contentId?: string;
  contentTitle?: string;
  note: string;
  mood?: JournalMood;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BookmarkItem {
  contentId: string;
  title?: string;
  category?: string;
  createdAt?: unknown;
}

export interface ProgressItem {
  contentId: string;
  positionSec: number;
  durationSec?: number;
  completed: boolean;
  updatedAt?: unknown;
}

export interface PrayerRequestItem {
  id: string;
  authorId: string;
  authorName: string;
  isAnonymous: boolean;
  body: string;
  category: PrayerCategory;
  createdAt?: unknown;
}

export type AppView =
  | 'today'
  | 'bible'
  | 'library'
  | 'prayer'
  | 'chat'
  | 'downloads'
  | 'studio'
  | 'settings';

export interface CategoryMeta {
  id: ContentCategory;
  label: string;
  shortLabel: string;
  description: string;
  defaultMediaType: MediaType;
  defaultCover: string;
  accentHex: string;
  softBgLight: string;
}

export const GENERATED_IMAGES = {
  hero: '/src/assets/images/hero_sanctuary_1798176415746.jpg',
  meditation: '/src/assets/images/cover_meditation_1798176415361.jpg',
  scripture: '/src/assets/images/cover_scripture_1798176415916.jpg',
  music: '/src/assets/images/cover_music_1798176413584.jpg',
  video: '/src/assets/images/cover_video_1798176416595.jpg',
  icon: '/src/assets/images/app_icon_sanctuary_1798176415228.jpg',
};

export const CATEGORIES: CategoryMeta[] = [
  {
    id: 'meditation',
    label: 'Daily Meditation',
    shortLabel: 'Meditation',
    description: 'Guided text and audio stillness for morning or evening focus.',
    defaultMediaType: 'audio',
    defaultCover: GENERATED_IMAGES.meditation,
    accentHex: '#1a73e8',
    softBgLight: '#e8f0fe',
  },
  {
    id: 'devotion',
    label: 'Daily Devotion',
    shortLabel: 'Devotion',
    description: 'Short scripture reflections aligned word-for-word with audio.',
    defaultMediaType: 'audio',
    defaultCover: GENERATED_IMAGES.scripture,
    accentHex: '#188038',
    softBgLight: '#e6f4ea',
  },
  {
    id: 'prayer',
    label: 'Daily Prayer',
    shortLabel: 'Prayer',
    description: 'Structured liturgy, breath prayers, and guided intercession.',
    defaultMediaType: 'audio',
    defaultCover: GENERATED_IMAGES.hero,
    accentHex: '#6b38b8',
    softBgLight: '#f2ebfb',
  },
  {
    id: 'bible',
    label: 'Daily Bible',
    shortLabel: 'Bible',
    description: 'Chapter-by-chapter audio scripture with synchronized verses.',
    defaultMediaType: 'audio',
    defaultCover: GENERATED_IMAGES.scripture,
    accentHex: '#0b57d0',
    softBgLight: '#e8f0fe',
  },
  {
    id: 'bible_story',
    label: 'Bible Stories',
    shortLabel: 'Bible Stories',
    description: 'Daily Bible readings and narrated biblical stories with synchronized text.',
    defaultMediaType: 'audio',
    defaultCover: GENERATED_IMAGES.scripture,
    accentHex: '#b06000',
    softBgLight: '#fef7e0',
  },
  {
    id: 'song',
    label: 'Gospel Songs',
    shortLabel: 'Songs',
    description: 'Christian worship and gospel audio with time-synced lyrics.',
    defaultMediaType: 'audio',
    defaultCover: GENERATED_IMAGES.music,
    accentHex: '#b3261e',
    softBgLight: '#fce8e6',
  },
  {
    id: 'video',
    label: 'Christian Video',
    shortLabel: 'Video',
    description: 'Daily guided teachings, reflections, and worship videos with captions.',
    defaultMediaType: 'video',
    defaultCover: GENERATED_IMAGES.video,
    accentHex: '#007b83',
    softBgLight: '#e4f7fb',
  },
  {
    id: 'resource',
    label: 'Other Resources',
    shortLabel: 'Resources',
    description: 'Study guides, PDFs, prayer cards, transcripts, and audio packs.',
    defaultMediaType: 'document',
    defaultCover: GENERATED_IMAGES.scripture,
    accentHex: '#4f5b66',
    softBgLight: '#edf2f7',
  },
];

export const CATEGORY_MAP: Record<ContentCategory, CategoryMeta> = CATEGORIES.reduce(
  (acc, c) => {
    acc[c.id] = c;
    return acc;
  },
  {} as Record<ContentCategory, CategoryMeta>,
);

/** The 5 active content channels shown in Library and Owner Studio. */
export const LIBRARY_CATEGORIES: CategoryMeta[] = [
  { ...CATEGORY_MAP.meditation, shortLabel: 'Meditation' },
  { ...CATEGORY_MAP.devotion, shortLabel: 'Devotion' },
  { ...CATEGORY_MAP.bible_story, label: 'Bible Stories', shortLabel: 'Bible Stories' },
  { ...CATEGORY_MAP.song, label: 'Gospel Songs', shortLabel: 'Songs' },
  { ...CATEGORY_MAP.video, label: 'Christian Videos', shortLabel: 'Videos' },
];

/** The 3 channels permitted to appear on the Today page (Daily Content Channels). */
export const TODAY_CHANNEL_CATEGORIES: ContentCategory[] = ['devotion', 'bible_story', 'song'];

export const TODAY_CHANNEL_LABELS: Partial<Record<ContentCategory, string>> = {
  devotion: 'Daily Devotion',
  bible_story: 'Daily Bible Reading',
  song: 'Daily Song',
};

/** Maps legacy 'bible' items into the combined 'bible_story' channel so nothing uploaded earlier is lost. */
export function normalizeContentCategory(cat: ContentCategory): ContentCategory {
  return cat === 'bible' ? 'bible_story' : cat;
}

export function isTodayEligibleCategory(cat: ContentCategory): boolean {
  const normalized = normalizeContentCategory(cat);
  return TODAY_CHANNEL_CATEGORIES.includes(normalized);
}

export const COLOR_THEMES: { id: ColorTheme; label: string; swatch: string; soft: string }[] = [
  { id: 'blue', label: 'Sanctuary Blue', swatch: '#1a73e8', soft: '#e8f0fe' },
  { id: 'olive', label: 'Olive Peace', swatch: '#188038', soft: '#e6f4ea' },
  { id: 'teal', label: 'Jordan Teal', swatch: '#007b83', soft: '#e4f7fb' },
  { id: 'amber', label: 'Sunrise Gold', swatch: '#b06000', soft: '#fef7e0' },
  { id: 'plum', label: 'Vespers Plum', swatch: '#6b38b8', soft: '#f2ebfb' },
  { id: 'rose', label: 'Rose Dawn', swatch: '#b3261e', soft: '#fce8e6' },
];

export const AMBIENT_PRESETS: { id: AmbientPreset; label: string; description: string }[] = [
  { id: 'none', label: 'Silence', description: 'Voice or media only' },
  { id: 'warm_pad', label: 'Soft Instrumental', description: 'Continuous calming prayer chords & keys' },
  { id: 'soft_rain', label: 'Soft Rain', description: 'Gentle filtered rainfall' },
  { id: 'dawn_chime', label: 'Dawn Breeze', description: 'Airy shimmer & harmonic warmth' },
  { id: 'gentle_drone', label: 'Cathedral Hum', description: 'Deep contemplative cello tone' },
];

export const DEFAULT_PREFS: UserPreferences = {
  colorTheme: 'blue',
  appearanceMode: 'system',
  fontFamily: 'serif',
  fontSize: 'md',
  animationsEnabled: true,
  autoScroll: true,
  autoAdvance: true,
  ambientPreset: 'none',
  ambientVolume: 0.25,
  reminderEnabled: false,
  reminderTime: '07:00',
  streakCount: 0,
  completedCount: 0,
  backendBaseUrl: '',
  uiLanguage: 'en',
  uiFont: 'dm-sans',
  browserDesktopMode: true,
  keepScreenAwake: false,
  soundEffects: true,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  appName: 'Righteous Living',
  tagline: 'Daily walk with Jesus · Aluta Continua',
  organization: 'Talent Bruice · Mystery Nkore',
  welcomeMessage: 'I am the extraordinary Untold — living rightly with God and people, aligned with His will, in love and discipleship.',
  announcement: '',
  defaultColorTheme: 'blue',
  contactUrl: '',
};

export interface CreatorPhoto {
  url: string;
  caption: string;
  isPortrait: boolean;
}

export const CREATOR_PROFILE = {
  name: 'Talent Bruice',
  handle: 'Mystery Nkore',
  affirmation: 'I am the extraordinary Untold',
  motivation: 'Aluta Continua',
  primaryPortrait: '/assets/aistudio/IMG-20261012-WA0030__1__55e0a924.jpg',
  priorities: [
    'Living rightly with God and fellow people',
    "Living a life that aligns with God's will",
    'Love',
    'Discipleship',
    'Christianity',
    'Living life to the fullest',
    'Daily walk with Jesus Christ',
  ],
  gallery: [
    {
      url: '/assets/aistudio/IMG-20261012-WA0030__1__55e0a924.jpg',
      caption: 'Talent Bruice · Mystery Nkore',
      isPortrait: true,
    },
    {
      url: '/assets/aistudio/IMG-20260916-WA0017__1__b0610450.jpg',
      caption: 'Serving with heart and purpose',
      isPortrait: true,
    },
    {
      url: '/assets/aistudio/IMG-20261028-WA0081_3521ad7f.jpg',
      caption: 'Steady in calling and service',
      isPortrait: true,
    },
    {
      url: '/assets/aistudio/IMG-20261012-WA0019__1__65b4bdf4.jpg',
      caption: 'Aluta Continua',
      isPortrait: true,
    },
    {
      url: '/assets/aistudio/IMG_20240611_103531_572__1__346ef5b0.jpg',
      caption: 'Quiet reflection in creation',
      isPortrait: true,
    },
    {
      url: '/assets/aistudio/IMG_20240611_085638_203__1__470951eb.jpg',
      caption: 'Green hills & stillness',
      isPortrait: false,
    },
    {
      url: '/assets/aistudio/IMG_20240611_101714_702__1__0c134287.jpg',
      caption: 'Valley & morning light',
      isPortrait: false,
    },
  ] as CreatorPhoto[],
  scenicCovers: [
    { label: 'Green Hills', url: '/assets/aistudio/IMG_20240611_085638_203__1__470951eb.jpg' },
    { label: 'Mountain Valley', url: '/assets/aistudio/IMG_20240611_101714_702__1__0c134287.jpg' },
    { label: 'Talent Portrait', url: '/assets/aistudio/IMG-20261012-WA0030__1__55e0a924.jpg' },
  ],
};

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWeekDates(): { iso: string; dayShort: string; dayNum: string; isToday: boolean }[] {
  const todayIso = getTodayIsoDate();
  const now = new Date();
  const out: { iso: string; dayShort: string; dayNum: string; isToday: boolean }[] = [];
  for (let offset = -3; offset <= 3; offset++) {
    const dt = new Date(now);
    dt.setDate(now.getDate() + offset);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    const iso = `${y}-${m}-${d}`;
    out.push({
      iso,
      dayShort: dt.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 3),
      dayNum: String(dt.getDate()),
      isToday: iso === todayIso,
    });
  }
  return out;
}

export function formatDisplayDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

export function isValidSafeHref(url?: string): boolean {
  if (!url) return false;
  return (
    url.startsWith('/') ||
    url.startsWith('https://') ||
    url.startsWith('http://')
  );
}

export type BroadcastTag = 'update' | 'feature' | 'prayer' | 'urgent';

export interface BroadcastMessage {
  id: string;
  title: string;
  message: string;
  tag: BroadcastTag;
  actionUrl?: string;
  actionLabel?: string;
  pinned: boolean;
  authorId: string;
  authorName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const BROADCAST_TAGS: Record<
  BroadcastTag,
  { label: string; badgeClass: string; dotClass: string }
> = {
  update: {
    label: 'App Update',
    badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
    dotClass: 'bg-sky-500',
  },
  feature: {
    label: 'New Feature',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
    dotClass: 'bg-emerald-500',
  },
  prayer: {
    label: 'Prayer Note',
    badgeClass: 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300',
    dotClass: 'bg-purple-500',
  },
  urgent: {
    label: 'Important',
    badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
    dotClass: 'bg-rose-500',
  },
};

export function resolveMediaUrl(url: string | undefined, backendBaseUrl?: string): string {
  if (!url) return '';
  if (url.startsWith('https://') || url.startsWith('http://')) return url;
  if (url.startsWith('/api/') && backendBaseUrl && /^https?:\/\//.test(backendBaseUrl.trim())) {
    return `${backendBaseUrl.trim().replace(/\/+$/, '')}${url}`;
  }
  return url;
}
