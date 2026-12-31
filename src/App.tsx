import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type QuerySnapshot,
} from 'firebase/firestore';
import {
  Play,
  Bookmark,
  BookmarkCheck,
  Download,
  CheckCircle2,
  Search,
  Home,
  BookOpen,
  BookText,
  Heart,
  HardDriveDownload,
  Upload,
  Settings,
  WifiOff,
  Sun,
  Headphones,
  Music,
  Video,
  FileText,
  Sparkles,
  ChevronRight,
  Trash2,
  Quote,
  Sunrise,
  Sunset,
  Clock,
  MessageCircle,
  Bell,
  X,
} from 'lucide-react';
import { deleteObject, ref as storageRef } from 'firebase/storage';
import {
  deleteFirestoreMedia,
  isFirestoreMediaUrl,
  loadFirestoreMediaBlob,
  triggerBlobDownload,
} from './lib/firestoreMedia';
import {
  auth,
  db,
  ensureFreshAuthToken,
  extractFriendlyErrorMessage,
  friendlyAuthError,
  googleProvider,
  handleFirestoreError,
  isOwnerEmail,
  isPermissionDeniedError,
  OperationType,
  OWNER_EMAIL,
  storage,
  testConnection,
} from './lib/firebase';
import { hashEmailForDirectory } from './lib/chatUtils';
import {
  CATEGORY_MAP,
  CREATOR_PROFILE,
  DEFAULT_APP_SETTINGS,
  DEFAULT_PREFS,
  LIBRARY_CATEGORIES,
  TODAY_CHANNEL_LABELS,
  formatBytes,
  formatDisplayDate,
  formatTime,
  getTodayIsoDate,
  getWeekDates,
  isTodayEligibleCategory,
  isValidSafeHref,
  normalizeContentCategory,
  resolveMediaUrl,
  type AppSettings,
  type AppView,
  type BookmarkItem,
  type BroadcastMessage,
  type BroadcastTag,
  type ContentCategory,
  type ContentItem,
  type JournalEntry,
  type JournalMood,
  type PrayerCategory,
  type PrayerRequestItem,
  type ProgressItem,
  type SavedQuote,
  type UserPreferences,
} from './types';
import {
  clearAllOfflineData,
  getOfflineRecords,
  removeItemOffline,
  saveItemOffline,
  type OfflineRecord,
} from './lib/offlineCache';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SafeImage } from './components/SafeImage';
import { SessionPlayerModal } from './components/SessionPlayerModal';
import { OwnerStudioView } from './components/OwnerStudioView';
import { PrayerAndJournalView } from './components/PrayerAndJournalView';
import { SettingsView } from './components/SettingsView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { CreatorSection } from './components/CreatorSection';
import { BibleView } from './components/BibleView';
import { ChatView } from './components/ChatView';
import { SacredAmbientLayer } from './components/SacredAmbientLayer';
import { ScriptureText } from './components/ScriptureText';
import { StartupSplash } from './components/StartupSplash';
import type { BibleRefTarget } from './lib/bibleRefParser';
import { checkAndFireDailyReminder, showDailyNotification } from './lib/dailyReminder';
import { BroadcastsModal, getBroadcastTimeMs } from './components/BroadcastsModal';
import { ResourcesHubView, type ResourcePartner } from './components/ResourcesHubView';
import { applyUiFont } from './lib/fonts';
import { tr } from './lib/i18n';

const PREFS_LOCAL_KEY = 'selah_user_prefs_v1';
const LOCAL_JOURNAL_KEY = 'selah_local_journal_v1';
const LOCAL_PROGRESS_KEY = 'selah_local_progress_v1';
const LOCAL_BOOKMARKS_KEY = 'selah_local_bookmarks_v1';
const LOCAL_QUOTES_KEY = 'selah_saved_quotes_v1';

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

function compareByTitleAlpha(a: ContentItem, b: ContentItem): number {
  return (a.title || '').localeCompare(b.title || '', undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

function loadLocalPrefs(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_LOCAL_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<UserPreferences>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function getCategoryIcon(cat: ContentCategory) {
  switch (cat) {
    case 'meditation':
      return Sun;
    case 'song':
      return Music;
    case 'video':
      return Video;
    case 'resource':
      return FileText;
    case 'prayer':
      return Heart;
    case 'bible':
    case 'bible_story':
    case 'devotion':
      return BookOpen;
    default:
      return Headphones;
  }
}

function RighteousLivingApp() {
  const isOnline = useOnlineStatus();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [emailVerifiedFlag, setEmailVerifiedFlag] = useState(false);
  const [authError, setAuthError] = useState('');

  const [activeView, setActiveView] = useState<AppView>('today');
  const [openPartnerHub, setOpenPartnerHub] = useState<ResourcePartner | null>(null);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [showSplash, setShowSplash] = useState(true);
  const [bibleJumpTarget, setBibleJumpTarget] = useState<(BibleRefTarget & { token: number }) | null>(null);
  const [prefs, setPrefs] = useState<UserPreferences>(loadLocalPrefs);
  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);

  const [contentItems, setContentItems] = useState<ContentItem[]>([]);
  const [loadingContent, setLoadingContent] = useState(true);
  const [offlineRecords, setOfflineRecords] = useState<OfflineRecord[]>(() => getOfflineRecords());

  const [bookmarks, setBookmarks] = useState<Record<string, BookmarkItem>>(() =>
    loadJson<Record<string, BookmarkItem>>(LOCAL_BOOKMARKS_KEY, {}),
  );
  const [progressMap, setProgressMap] = useState<Record<string, ProgressItem>>(() =>
    loadJson<Record<string, ProgressItem>>(LOCAL_PROGRESS_KEY, {}),
  );
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>(() =>
    loadJson<JournalEntry[]>(LOCAL_JOURNAL_KEY, []),
  );
  const [savedQuotes, setSavedQuotes] = useState<SavedQuote[]>(() =>
    loadJson<SavedQuote[]>(LOCAL_QUOTES_KEY, []),
  );
  const [prayerRequests, setPrayerRequests] = useState<PrayerRequestItem[]>([]);
  const [amenCounts, setAmenCounts] = useState<Record<string, number>>({});
  const [myAmens, setMyAmens] = useState<Record<string, boolean>>({});
  const [selectedDateIso, setSelectedDateIso] = useState<string>(getTodayIsoDate());
  const [prayerInitialSubTab, setPrayerInitialSubTab] = useState<'guided' | 'examen' | 'wall'>('guided');

  // Library filters
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryCategory, setLibraryCategory] = useState<ContentCategory | 'all'>('all');
  const [libraryMediaFilter, setLibraryMediaFilter] = useState<'all' | 'audio' | 'video'>('all');

  // Active player state
  const [activeSession, setActiveSession] = useState<ContentItem | null>(null);
  const [playerOpen, setPlayerOpen] = useState(false);

  const [toastMsg, setToastMsg] = useState('');
  const [broadcasts, setBroadcasts] = useState<BroadcastMessage[]>([]);
  const [broadcastsError, setBroadcastsError] = useState('');
  const [broadcastsOpen, setBroadcastsOpen] = useState(false);
  const [studioInitialTab, setStudioInitialTab] = useState<'library' | 'editor' | 'branding' | 'updates' | undefined>(undefined);
  const [pendingChatTarget, setPendingChatTarget] = useState<{ uid: string; displayName: string; token: number } | null>(null);
  const [lastReadBroadcastMs, setLastReadBroadcastMs] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('rl_last_read_broadcast_at_v1') || '0');
      return Number.isFinite(saved) ? saved : 0;
    } catch {
      return 0;
    }
  });
  const broadcastsInitializedRef = useRef(false);

  const isOwner = Boolean(user && isOwnerEmail(user.email, emailVerifiedFlag || user.emailVerified));
  const displayAppName = appSettings.appName && appSettings.appName !== 'Selah' ? appSettings.appName : 'Righteous Living';

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 3000);
  }, []);

  const openBibleRef = useCallback((target: BibleRefTarget) => {
    setBibleJumpTarget({ ...target, token: Date.now() });
    setActiveView('bible');
  }, []);

  // Boot Firestore connectivity check
  useEffect(() => {
    void testConnection();
  }, []);

  // Apply selected UI font (20 curated styles) to interface only
  useEffect(() => {
    applyUiFont(prefs.uiFont);
  }, [prefs.uiFont]);

  // Optional Screen Wake Lock when enabled in Settings
  useEffect(() => {
    if (!prefs.keepScreenAwake || !('wakeLock' in navigator)) return;
    let sentinel: { release: () => Promise<void> } | null = null;
    let active = true;
    const acquire = async () => {
      try {
        const wl = navigator as unknown as { wakeLock: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } };
        if (active && document.visibilityState === 'visible') {
          sentinel = await wl.wakeLock.request('screen');
        }
      } catch {
        // ignore unsupported or denied wake lock
      }
    };
    void acquire();
    const onVis = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release().catch(() => {});
    };
  }, [prefs.keepScreenAwake]);

  // Daily encouraging Righteous Living reminder notification scheduler (zero-cost, device-local)
  useEffect(() => {
    if (!prefs.reminderEnabled) return;
    void checkAndFireDailyReminder(prefs);
    const intervalId = window.setInterval(() => {
      void checkAndFireDailyReminder(prefs);
    }, 30000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkAndFireDailyReminder(prefs);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [prefs.reminderEnabled, prefs.reminderTime]);

  // Real-time Developer Broadcasts / Updates feed (readable by all users, bounded to 50)
  useEffect(() => {
    let active = true;
    let fallbackUnsub: (() => void) | null = null;
    const applySnapshot = (snap: QuerySnapshot<DocumentData>) => {
      if (!active) return;
      setBroadcastsError('');
      const list: BroadcastMessage[] = snap.docs
        .map((d) => ({ ...(d.data() as BroadcastMessage), id: d.id }))
        .sort((a, b) => {
          if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
          return getBroadcastTimeMs(b) - getBroadcastTimeMs(a);
        });
      setBroadcasts(list);

      if (broadcastsInitializedRef.current) {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const incoming = { ...(change.doc.data() as BroadcastMessage), id: change.doc.id };
            showToast(`New update: ${incoming.title}`);
            void showDailyNotification(
              `Righteous Living · ${incoming.title}`,
              incoming.message.slice(0, 140),
            );
          }
        });
      } else {
        broadcastsInitializedRef.current = true;
      }
    };

    const q = query(collection(db, 'broadcasts'), orderBy('createdAt', 'desc'), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => applySnapshot(snap),
      (err) => {
        console.warn('Broadcasts ordered listener error, retrying unordered:', err);
        if (!active) return;
        const fallbackQ = query(collection(db, 'broadcasts'), limit(50));
        fallbackUnsub = onSnapshot(
          fallbackQ,
          (snap2) => applySnapshot(snap2),
          (err2) => {
            console.warn('Broadcasts listener error:', err2);
            if (!active) return;
            setBroadcastsError(extractFriendlyErrorMessage(err2, 'Could not load broadcasts.'));
          },
        );
      },
    );
    return () => {
      active = false;
      unsub();
      if (fallbackUnsub) fallbackUnsub();
    };
  }, [showToast]);

  const unreadBroadcastCount = useMemo(
    () => broadcasts.filter((b) => getBroadcastTimeMs(b) > lastReadBroadcastMs).length,
    [broadcasts, lastReadBroadcastMs],
  );

  const openBroadcastsDrawer = useCallback(() => {
    setBroadcastsOpen(true);
    const newestMs = broadcasts.reduce((max, b) => Math.max(max, getBroadcastTimeMs(b)), Date.now());
    setLastReadBroadcastMs(newestMs);
    try {
      localStorage.setItem('rl_last_read_broadcast_at_v1', String(newestMs));
    } catch {
      // Ignore storage quota errors
    }
  }, [broadcasts]);

  const handleSaveBroadcast = useCallback(
    async (
      draft: {
        id: string;
        title: string;
        message: string;
        tag: BroadcastTag;
        actionUrl: string;
        actionLabel: string;
        pinned: boolean;
        authorName: string;
      },
      isNew: boolean,
    ) => {
      if (!auth.currentUser) throw new Error('Please sign in as the owner first.');
      const run = async () => {
        const ref = doc(db, 'broadcasts', draft.id);
        if (isNew) {
          const payload: Record<string, unknown> = {
            id: draft.id,
            title: draft.title,
            message: draft.message,
            tag: draft.tag,
            pinned: draft.pinned,
            authorId: auth.currentUser!.uid,
            authorName: draft.authorName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (draft.actionUrl) payload.actionUrl = draft.actionUrl;
          if (draft.actionLabel) payload.actionLabel = draft.actionLabel;
          await setDoc(ref, payload);
        } else {
          const patch: Record<string, unknown> = {
            title: draft.title,
            message: draft.message,
            tag: draft.tag,
            pinned: draft.pinned,
            actionUrl: draft.actionUrl || '',
            actionLabel: draft.actionLabel || '',
            updatedAt: serverTimestamp(),
          };
          await updateDoc(ref, patch);
        }
      };
      try {
        await ensureFreshAuthToken(false);
        await run();
      } catch (err) {
        if (isPermissionDeniedError(err) && auth.currentUser) {
          await ensureFreshAuthToken(true);
          await run();
        } else {
          throw err;
        }
      }
      const nowMs = Date.now();
      setBroadcasts((prev) => {
        const existingIdx = prev.findIndex((b) => b.id === draft.id);
        const optimistic: BroadcastMessage = {
          id: draft.id,
          title: draft.title,
          message: draft.message,
          tag: draft.tag,
          actionUrl: draft.actionUrl || undefined,
          actionLabel: draft.actionLabel || undefined,
          pinned: draft.pinned,
          authorId: existingIdx >= 0 ? prev[existingIdx].authorId : auth.currentUser?.uid || '',
          authorName: draft.authorName,
          createdAt: existingIdx >= 0 ? prev[existingIdx].createdAt : new Date(nowMs).toISOString(),
          updatedAt: new Date(nowMs).toISOString(),
        };
        const next = existingIdx >= 0
          ? prev.map((b) => (b.id === draft.id ? optimistic : b))
          : [optimistic, ...prev];
        return [...next].sort((a, b) => {
          if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
          return getBroadcastTimeMs(b) - getBroadcastTimeMs(a);
        });
      });
      setBroadcastsError('');
      showToast(isNew ? 'Update sent to all users!' : 'Broadcast updated.');
    },
    [showToast],
  );

  const handleDeleteBroadcast = useCallback(
    async (item: BroadcastMessage) => {
      if (!auth.currentUser) throw new Error('Please sign in as the owner first.');
      try {
        await ensureFreshAuthToken(false);
        await deleteDoc(doc(db, 'broadcasts', item.id));
      } catch (err) {
        if (isPermissionDeniedError(err) && auth.currentUser) {
          await ensureFreshAuthToken(true);
          await deleteDoc(doc(db, 'broadcasts', item.id));
        } else {
          throw err;
        }
      }
      setBroadcasts((prev) => prev.filter((b) => b.id !== item.id));
      showToast('Broadcast deleted.');
    },
    [showToast],
  );

  const handleTogglePinBroadcast = useCallback(
    async (item: BroadcastMessage) => {
      if (!auth.currentUser) throw new Error('Please sign in as the owner first.');
      try {
        await ensureFreshAuthToken(false);
        await updateDoc(doc(db, 'broadcasts', item.id), {
          pinned: !item.pinned,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        if (isPermissionDeniedError(err) && auth.currentUser) {
          await ensureFreshAuthToken(true);
          await updateDoc(doc(db, 'broadcasts', item.id), {
            pinned: !item.pinned,
            updatedAt: serverTimestamp(),
          });
        } else {
          throw err;
        }
      }
      setBroadcasts((prev) =>
        prev
          .map((b) => (b.id === item.id ? { ...b, pinned: !item.pinned } : b))
          .sort((a, b) => {
            if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
            return getBroadcastTimeMs(b) - getBroadcastTimeMs(a);
          }),
      );
    },
    [],
  );

  const handleOpenDirectChatWithUser = useCallback((uid: string, displayName: string) => {
    setPendingChatTarget({ uid, displayName, token: Date.now() });
    setActiveView('chat');
  }, []);

  // Apply theme, dark mode, and reduced motion preferences to <html>
  useEffect(() => {
    const html = document.documentElement;
    html.setAttribute('data-theme', prefs.colorTheme);
    html.classList.toggle('reduce-motion', !prefs.animationsEnabled);

    const resolveDark = () => {
      if (prefs.appearanceMode === 'dark') return true;
      if (prefs.appearanceMode === 'light') return false;
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    };
    const applyDark = () => html.classList.toggle('dark', resolveDark());
    applyDark();

    if (prefs.appearanceMode === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', applyDark);
      return () => mq.removeEventListener('change', applyDark);
    }
  }, [prefs.colorTheme, prefs.appearanceMode, prefs.animationsEnabled]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setEmailVerifiedFlag(Boolean(u?.emailVerified));
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Automatically register verified app users in the non-PII chatProfiles directory once so everyone appears in the users list
  useEffect(() => {
    if (!user || !(emailVerifiedFlag || user.emailVerified)) return;
    let active = true;
    const ensureDirectoryEntry = async () => {
      try {
        const profRef = doc(db, 'chatProfiles', user.uid);
        const snap = await getDoc(profRef);
        const fallbackName = (user.displayName || user.email?.split('@')[0] || 'Friend').slice(0, 60);
        if (!snap.exists() && active) {
          await setDoc(profRef, {
            uid: user.uid,
            displayName: fallbackName,
            statusText: 'Walking with Jesus · Aluta Continua',
            bio: '',
            updatedAt: serverTimestamp(),
          });
        }
        if (user.email && active) {
          const emailHash = await hashEmailForDirectory(user.email);
          const dirRef = doc(db, 'chatDirectory', emailHash);
          const dirSnap = await getDoc(dirRef);
          if (!dirSnap.exists() && active) {
            await setDoc(dirRef, {
              uid: user.uid,
              displayName: (snap.exists() ? (snap.data()?.displayName as string) : fallbackName) || fallbackName,
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        console.warn('Directory registration note:', err);
      }
    };
    void ensureDirectoryEntry();
    return () => {
      active = false;
    };
  }, [user, emailVerifiedFlag]);

  const handleRefreshUser = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    setEmailVerifiedFlag(Boolean(auth.currentUser.emailVerified));
    if (auth.currentUser.emailVerified) {
      showToast('Email verified! Owner Studio unlocked.');
    }
  }, [showToast]);

  // Fetch global template branding settings
  useEffect(() => {
    let active = true;
    const loadSettings = async () => {
      try {
        const snap = await getDoc(doc(db, 'appConfig', 'settings'));
        if (snap.exists() && active) {
          const data = snap.data() as AppSettings;
          setAppSettings({ ...DEFAULT_APP_SETTINGS, ...data });
          // If user hasn't picked a local theme override, adopt owner's default theme
          if (!localStorage.getItem(PREFS_LOCAL_KEY) && data.defaultColorTheme) {
            setPrefs((prev) => ({ ...prev, colorTheme: data.defaultColorTheme }));
          }
        }
      } catch {
        // Default settings remain active if document not yet created
      }
    };
    void loadSettings();
    return () => {
      active = false;
    };
  }, []);

  // Fetch content library (published for everyone, drafts included for owner)
  const fetchContent = useCallback(async (ownerMode: boolean) => {
    setLoadingContent(true);
    try {
      const colRef = collection(db, 'content');
      const q = ownerMode
        ? query(colRef, limit(100))
        : query(colRef, where('published', '==', true), limit(100));
      const snap = await getDocs(q);
      const list: ContentItem[] = snap.docs
        .map((d) => ({ ...(d.data() as ContentItem), id: d.id }))
        .sort(compareByTitleAlpha);
      setContentItems(list);
    } catch (err) {
      // Fallback to offline records cleanly when offline
      if (!navigator.onLine) {
        setContentItems(getOfflineRecords().map((r) => r.item).sort(compareByTitleAlpha));
      } else {
        console.warn('Content fetch note:', err);
      }
    } finally {
      setLoadingContent(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    void fetchContent(isOwner);
  }, [authReady, isOwner, fetchContent]);

  // Fetch private user data when signed in (merges cleanly with offline local records)
  useEffect(() => {
    if (!authReady || !user) {
      setBookmarks(loadJson<Record<string, BookmarkItem>>(LOCAL_BOOKMARKS_KEY, {}));
      setProgressMap(loadJson<Record<string, ProgressItem>>(LOCAL_PROGRESS_KEY, {}));
      setJournalEntries(loadJson<JournalEntry[]>(LOCAL_JOURNAL_KEY, []));
      return;
    }
    const uid = user.uid;
    const loadUserData = async () => {
      try {
        const [profileSnap, bmSnap, progSnap, journalSnap] = await Promise.all([
          getDoc(doc(db, 'users', uid)),
          getDocs(query(collection(db, 'users', uid, 'bookmarks'), limit(100))),
          getDocs(query(collection(db, 'users', uid, 'progress'), limit(100))),
          getDocs(query(collection(db, 'users', uid, 'journal'), orderBy('createdAt', 'desc'), limit(50))),
        ]);

        if (profileSnap.exists()) {
          const remotePrefs = profileSnap.data() as Partial<UserPreferences>;
          const merged = { ...DEFAULT_PREFS, ...loadLocalPrefs(), ...remotePrefs };
          setPrefs(merged);
          localStorage.setItem(PREFS_LOCAL_KEY, JSON.stringify(merged));
        }

        const localBm = loadJson<Record<string, BookmarkItem>>(LOCAL_BOOKMARKS_KEY, {});
        const bmObj: Record<string, BookmarkItem> = { ...localBm };
        bmSnap.docs.forEach((d) => {
          bmObj[d.id] = d.data() as BookmarkItem;
        });
        setBookmarks(bmObj);
        saveJson(LOCAL_BOOKMARKS_KEY, bmObj);

        const localProg = loadJson<Record<string, ProgressItem>>(LOCAL_PROGRESS_KEY, {});
        const pObj: Record<string, ProgressItem> = { ...localProg };
        progSnap.docs.forEach((d) => {
          pObj[d.id] = d.data() as ProgressItem;
        });
        setProgressMap(pObj);
        saveJson(LOCAL_PROGRESS_KEY, pObj);

        const remoteJournal = journalSnap.docs.map((d) => ({ ...(d.data() as JournalEntry), id: d.id }));
        const localJournal = loadJson<JournalEntry[]>(LOCAL_JOURNAL_KEY, []);
        const remoteIds = new Set(remoteJournal.map((j) => j.id));
        const mergedJournal = [...remoteJournal, ...localJournal.filter((j) => !remoteIds.has(j.id))];
        setJournalEntries(mergedJournal);
        saveJson(LOCAL_JOURNAL_KEY, mergedJournal);
      } catch (err) {
        console.warn('User profile sync note:', err);
      }
    };
    void loadUserData();
  }, [authReady, user]);

  // Fetch community prayer requests
  const fetchPrayerWall = useCallback(async () => {
    try {
      const q = query(collection(db, 'prayerRequests'), orderBy('createdAt', 'desc'), limit(40));
      const snap = await getDocs(q);
      const reqs = snap.docs.map((d) => ({ ...(d.data() as PrayerRequestItem), id: d.id }));
      setPrayerRequests(reqs);

      // Load counts and current user's amens
      const counts: Record<string, number> = {};
      const mine: Record<string, boolean> = {};
      await Promise.all(
        reqs.slice(0, 20).map(async (r) => {
          try {
            const cSnap = await getCountFromServer(collection(db, 'prayerRequests', r.id, 'amens'));
            counts[r.id] = cSnap.data().count;
            if (auth.currentUser) {
              const myDoc = await getDoc(doc(db, 'prayerRequests', r.id, 'amens', auth.currentUser.uid));
              mine[r.id] = myDoc.exists();
            }
          } catch {
            counts[r.id] = 0;
          }
        }),
      );
      setAmenCounts(counts);
      setMyAmens(mine);
    } catch {
      // Ignore if offline or empty
    }
  }, []);

  useEffect(() => {
    if (activeView === 'prayer' && authReady) {
      void fetchPrayerWall();
    }
  }, [activeView, authReady, fetchPrayerWall]);

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in successfully.');
    } catch (err) {
      setAuthError(friendlyAuthError(err));
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    showToast('Signed out.');
  };

  const updatePrefs = useCallback(
    (patch: Partial<UserPreferences>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        localStorage.setItem(PREFS_LOCAL_KEY, JSON.stringify(next));
        if (auth.currentUser) {
          const uid = auth.currentUser.uid;
          void setDoc(
            doc(db, 'users', uid),
            {
              displayName: (next.displayName || auth.currentUser.displayName || '').slice(0, 80),
              colorTheme: next.colorTheme,
              appearanceMode: next.appearanceMode,
              fontFamily: next.fontFamily,
              fontSize: next.fontSize,
              animationsEnabled: next.animationsEnabled,
              autoScroll: next.autoScroll,
              autoAdvance: next.autoAdvance,
              ambientPreset: next.ambientPreset,
              ambientVolume: next.ambientVolume,
              reminderEnabled: next.reminderEnabled,
              reminderTime: next.reminderTime,
              streakCount: next.streakCount,
              completedCount: next.completedCount,
              lastActiveDate: next.lastActiveDate || getTodayIsoDate(),
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          ).catch(() => undefined);
        }
        return next;
      });
    },
    [],
  );

  const handleToggleBookmark = async (item: ContentItem) => {
    const already = Boolean(bookmarks[item.id]);
    const localRecord: BookmarkItem = {
      contentId: item.id,
      title: item.title.slice(0, 140),
      category: item.category,
      createdAt: new Date().toISOString(),
    };

    // Always update locally first so bookmarking works instantaneously offline
    setBookmarks((prev) => {
      const next = { ...prev };
      if (already) delete next[item.id];
      else next[item.id] = localRecord;
      saveJson(LOCAL_BOOKMARKS_KEY, next);
      return next;
    });

    if (!user || !navigator.onLine) {
      showToast(already ? 'Removed from bookmarks.' : 'Bookmarked on this device.');
      return;
    }

    const path = `users/${user.uid}/bookmarks/${item.id}`;
    try {
      if (already) {
        await deleteDoc(doc(db, 'users', user.uid, 'bookmarks', item.id));
        showToast('Removed from saved bookmarks.');
      } else {
        await setDoc(doc(db, 'users', user.uid, 'bookmarks', item.id), {
          contentId: item.id,
          title: item.title.slice(0, 140),
          category: item.category,
          createdAt: serverTimestamp(),
        });
        showToast('Saved to bookmarks.');
      }
    } catch (err) {
      handleFirestoreError(err, already ? OperationType.DELETE : OperationType.CREATE, path);
    }
  };

  const handleToggleOffline = async (item: ContentItem) => {
    const exists = offlineRecords.some((r) => r.item.id === item.id);
    if (exists) {
      await removeItemOffline(item.id);
      setOfflineRecords(getOfflineRecords());
      showToast('Removed from offline storage.');
    } else {
      showToast('Saving offline…');
      try {
        const saved = await saveItemOffline(item);
        setOfflineRecords(getOfflineRecords());
        showToast(
          saved.mediaCached
            ? 'Saved offline! Ready in Saved page.'
            : 'Saved details offline (tap Play when online for embedded links).',
        );
      } catch {
        showToast('Could not save offline. Please try again.');
      }
    }
  };

  const handleClearOffline = async () => {
    await clearAllOfflineData();
    setOfflineRecords([]);
    showToast('Offline cache cleared.');
  };

  const handleSaveProgress = useCallback(
    async (item: ContentItem, positionSec: number, durationSec: number, completed: boolean) => {
      const wasCompleted = Boolean(progressMap[item.id]?.completed);
      const localEntry: ProgressItem = {
        contentId: item.id,
        positionSec: Math.max(0, Math.round(positionSec)),
        durationSec: Math.max(0, Math.round(durationSec)),
        completed,
        updatedAt: new Date().toISOString(),
      };

      // Always persist progress locally so Resume & Streaks work offline too
      setProgressMap((prev) => {
        const next = { ...prev, [item.id]: localEntry };
        saveJson(LOCAL_PROGRESS_KEY, next);
        return next;
      });

      if (completed && !wasCompleted) {
        const today = getTodayIsoDate();
        const newStreak = prefs.lastActiveDate === today ? prefs.streakCount : prefs.streakCount + 1;
        updatePrefs({
          completedCount: (prefs.completedCount || 0) + 1,
          streakCount: Math.max(1, newStreak),
          lastActiveDate: today,
        });
        showToast('Session completed. Grace for the day ahead.');
      }

      if (!auth.currentUser || !navigator.onLine) return;
      const uid = auth.currentUser.uid;
      try {
        await setDoc(
          doc(db, 'users', uid, 'progress', item.id),
          {
            contentId: item.id,
            positionSec: localEntry.positionSec,
            durationSec: localEntry.durationSec,
            completed,
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      } catch {
        // Silent background progress sync failure
      }
    },
    [progressMap, prefs.completedCount, prefs.lastActiveDate, prefs.streakCount, updatePrefs, showToast],
  );

  const handleSaveJournal = async (item: ContentItem, note: string, mood: JournalMood) => {
    const entryId = `note_${Date.now()}`;
    const localEntry: JournalEntry = {
      id: entryId,
      contentId: item.id,
      contentTitle: item.title.slice(0, 140),
      note: note.slice(0, 4000),
      mood,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setJournalEntries((prev) => {
      const next = [localEntry, ...prev];
      saveJson(LOCAL_JOURNAL_KEY, next);
      return next;
    });
    showToast('Reflection saved privately.');

    if (!user || !navigator.onLine) return;
    const path = `users/${user.uid}/journal/${entryId}`;
    try {
      await setDoc(doc(db, 'users', user.uid, 'journal', entryId), {
        id: entryId,
        contentId: item.id,
        contentTitle: item.title.slice(0, 140),
        note: note.slice(0, 4000),
        mood,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleSaveStandaloneJournal = async (note: string, mood: JournalMood) => {
    const entryId = `note_${Date.now()}`;
    const localEntry: JournalEntry = {
      id: entryId,
      note: note.slice(0, 4000),
      mood,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setJournalEntries((prev) => {
      const next = [localEntry, ...prev];
      saveJson(LOCAL_JOURNAL_KEY, next);
      return next;
    });
    showToast('Reflection saved privately.');

    if (!user || !navigator.onLine) return;
    const path = `users/${user.uid}/journal/${entryId}`;
    try {
      await setDoc(doc(db, 'users', user.uid, 'journal', entryId), {
        id: entryId,
        note: note.slice(0, 4000),
        mood,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleDeleteJournal = async (entryId: string) => {
    setJournalEntries((prev) => {
      const next = prev.filter((e) => e.id !== entryId);
      saveJson(LOCAL_JOURNAL_KEY, next);
      return next;
    });
    if (!user || !navigator.onLine) return;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'journal', entryId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/journal/${entryId}`);
    }
  };

  const handleSaveQuote = useCallback(
    (quote: Omit<SavedQuote, 'id' | 'savedAt'>) => {
      setSavedQuotes((prev) => {
        if (prev.some((q) => q.text === quote.text && q.sourceTitle === quote.sourceTitle)) {
          showToast('Quote already saved.');
          return prev;
        }
        const next: SavedQuote[] = [
          { ...quote, id: `q_${Date.now()}`, savedAt: new Date().toISOString() },
          ...prev,
        ].slice(0, 200);
        saveJson(LOCAL_QUOTES_KEY, next);
        showToast('Saved to your Quotes bank.');
        return next;
      });
    },
    [showToast],
  );

  const handleDeleteQuote = useCallback((quoteId: string) => {
    setSavedQuotes((prev) => {
      const next = prev.filter((q) => q.id !== quoteId);
      saveJson(LOCAL_QUOTES_KEY, next);
      return next;
    });
  }, []);

  // Prayer Wall CRUD
  const handleSubmitPrayer = async (body: string, category: PrayerCategory, isAnonymous: boolean) => {
    if (!user) return;
    const reqId = `pr_${Date.now()}`;
    const payload = {
      id: reqId,
      authorId: user.uid,
      authorName: isAnonymous ? 'Anonymous' : (user.displayName || 'Friend').slice(0, 60),
      isAnonymous,
      body: body.slice(0, 1000),
      category,
      createdAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'prayerRequests', reqId), payload);
      setPrayerRequests((prev) => [{ ...payload, createdAt: new Date() }, ...prev]);
      setAmenCounts((prev) => ({ ...prev, [reqId]: 0 }));
      showToast('Prayer request shared.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `prayerRequests/${reqId}`);
    }
  };

  const handleToggleAmen = async (requestId: string) => {
    if (!user) return;
    const already = Boolean(myAmens[requestId]);
    try {
      if (already) {
        await deleteDoc(doc(db, 'prayerRequests', requestId, 'amens', user.uid));
        setMyAmens((prev) => ({ ...prev, [requestId]: false }));
        setAmenCounts((prev) => ({ ...prev, [requestId]: Math.max(0, (prev[requestId] || 1) - 1) }));
      } else {
        await setDoc(doc(db, 'prayerRequests', requestId, 'amens', user.uid), {
          userId: user.uid,
          createdAt: serverTimestamp(),
        });
        setMyAmens((prev) => ({ ...prev, [requestId]: true }));
        setAmenCounts((prev) => ({ ...prev, [requestId]: (prev[requestId] || 0) + 1 }));
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `prayerRequests/${requestId}/amens/${user.uid}`);
    }
  };

  const handleDeletePrayer = async (requestId: string) => {
    try {
      await deleteDoc(doc(db, 'prayerRequests', requestId));
      setPrayerRequests((prev) => prev.filter((r) => r.id !== requestId));
      showToast('Prayer request removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `prayerRequests/${requestId}`);
    }
  };

  // Helper to run an Owner Firestore write with automatic forced JWT refresh retry on stale token
  const withFreshOwnerWrite = async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
      await ensureFreshAuthToken(false);
      return await fn();
    } catch (err) {
      if (isPermissionDeniedError(err) && auth.currentUser) {
        await ensureFreshAuthToken(true);
        return await fn();
      }
      throw err;
    }
  };

  // Owner CRUD
  const handleSaveContentItem = async (
    item: Omit<ContentItem, 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) => {
    if (!user || !isOwner) {
      throw new Error('Please sign in with the verified owner account before saving.');
    }

    const safeId = /^[a-zA-Z0-9_\-]+$/.test(item.id || '') && (item.id || '').length <= 128
      ? item.id
      : `item_${Date.now()}`;
    const safeCategory: ContentCategory = CATEGORY_MAP[item.category] ? item.category : 'meditation';
    const safePublishDate = /^\d{4}-\d{2}-\d{2}$/.test(item.publishDate || '')
      ? item.publishDate
      : getTodayIsoDate();
    const safeMediaType = (['audio', 'video', 'document', 'none'] as const).includes(item.mediaType)
      ? item.mediaType
      : 'none';
    const safeAmbient = (['none', 'warm_pad', 'soft_rain', 'dawn_chime', 'gentle_drone'] as const).includes(
      item.ambientPreset || 'none',
    )
      ? (item.ambientPreset || 'none')
      : 'none';

    const sanitizeSafeUrl = (raw?: string): string => {
      const s = (raw || '').trim().slice(0, 500);
      if (
        !s ||
        s.startsWith('https://') ||
        s.startsWith('http://') ||
        s.startsWith('/api/') ||
        s.startsWith('/src/assets/') ||
        s.startsWith('/assets/') ||
        s.startsWith('firestore://')
      ) {
        return s;
      }
      return '';
    };

    const sanitizeCoverUrl = (raw?: string): string => {
      const s = (raw || '').trim();
      if (!s) return CATEGORY_MAP[safeCategory].defaultCover;
      if (
        s.length <= 200000 &&
        /^data:image\/(jpeg|jpg|png|webp);base64,/.test(s)
      ) {
        return s;
      }
      const checked = sanitizeSafeUrl(s);
      return checked || CATEGORY_MAP[safeCategory].defaultCover;
    };

    const cleanCues = (Array.isArray(item.cues) ? item.cues : [])
      .filter((c) => c && typeof c.text === 'string' && c.text.trim().length > 0)
      .slice(0, 200)
      .map((c, idx) => {
        const startSec = Number.isFinite(Number(c.startSec)) ? Math.max(0, Number(c.startSec)) : 0;
        const endSec = Number.isFinite(Number(c.endSec)) ? Math.max(startSec, Number(c.endSec)) : startSec + 4;
        const cleanCue: Record<string, unknown> = {
          id: String(c.id || `cue_${idx + 1}`).slice(0, 64),
          startSec: Number(startSec.toFixed(2)),
          endSec: Number(endSec.toFixed(2)),
          text: c.text.trim().slice(0, 1500),
        };
        if (typeof c.label === 'string' && c.label.trim()) {
          cleanCue.label = c.label.trim().slice(0, 120);
        }
        return cleanCue;
      });

    const rawDur = Number(item.durationSec);
    const safeDurationSec = Number.isFinite(rawDur)
      ? Math.max(0, Math.min(86400, Math.round(rawDur)))
      : 0;
    const rawSize = Number(item.fileSizeBytes);
    const safeSizeBytes = Number.isFinite(rawSize)
      ? Math.max(0, Math.min(524288000, Math.round(rawSize)))
      : 0;
    const rawChunkCount = Number(item.chunkCount);
    const safeChunkCount = Number.isFinite(rawChunkCount)
      ? Math.max(0, Math.min(200, Math.floor(rawChunkCount)))
      : 0;

    const basePayload: Record<string, unknown> = {
      title: (item.title || 'Untitled').trim().slice(0, 140),
      subtitle: (item.subtitle || '').trim().slice(0, 240),
      category: safeCategory,
      publishDate: safePublishDate,
      speaker: (item.speaker || '').trim().slice(0, 100),
      scriptureRef: (item.scriptureRef || '').trim().slice(0, 120),
      summary: (item.summary || '').trim().slice(0, 1500),
      durationSec: safeDurationSec,
      mediaType: safeMediaType,
      mediaUrl: sanitizeSafeUrl(item.mediaUrl),
      downloadUrl: sanitizeSafeUrl(item.downloadUrl),
      coverImageUrl: sanitizeCoverUrl(item.coverImageUrl),
      fileName: (item.fileName || '').slice(0, 200),
      fileSizeBytes: safeSizeBytes,
      mimeType: (item.mimeType || '').slice(0, 120),
      chunkCount: safeChunkCount,
      cues: cleanCues,
      ambientPreset: safeAmbient,
      published: Boolean(item.published),
      featured: Boolean(item.featured),
      showOnToday: Boolean(item.showOnToday) && isTodayEligibleCategory(safeCategory),
    };

    const docRef = doc(db, 'content', safeId);
    try {
      await withFreshOwnerWrite(async () => {
        if (isNew) {
          await setDoc(docRef, {
            id: safeId,
            ...basePayload,
            createdBy: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(docRef, {
            ...basePayload,
            updatedAt: serverTimestamp(),
          });
        }
      });

      const savedLocal = {
        id: safeId,
        ...(basePayload as unknown as Omit<ContentItem, 'id'>),
        createdBy: isNew ? user.uid : item.createdBy || user.uid,
      } as ContentItem;

      setContentItems((prev) => {
        const filtered = prev.filter((c) => c.id !== safeId);
        return [savedLocal, ...filtered].sort(compareByTitleAlpha);
      });

      void fetchContent(true).catch(() => undefined);
      showToast(isNew ? 'Content published!' : 'Changes saved.');
    } catch (err) {
      handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `content/${safeId}`);
    }
  };

  const handleDeleteContentItem = async (item: ContentItem) => {
    if (!user || !isOwner) return;
    try {
      await withFreshOwnerWrite(() => deleteDoc(doc(db, 'content', item.id)));
      // Best-effort cleanup of uploaded media file (Firestore chunks, Firebase Storage, or legacy server)
      if (isFirestoreMediaUrl(item.mediaUrl)) {
        void deleteFirestoreMedia(item.mediaUrl);
      } else if (item.mediaUrl?.includes('firebasestorage.googleapis.com')) {
        void deleteObject(storageRef(storage, item.mediaUrl)).catch(() => undefined);
      } else if (item.mediaUrl?.startsWith('/api/media/')) {
        const token = await user.getIdToken();
        const serverFile = item.mediaUrl.replace('/api/media/', '');
        void fetch(`/api/media/${encodeURIComponent(serverFile)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => undefined);
      }
      setContentItems((prev) => prev.filter((c) => c.id !== item.id));
      if (activeSession?.id === item.id) {
        setActiveSession(null);
        setPlayerOpen(false);
      }
      showToast('Item deleted.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `content/${item.id}`);
    }
  };

  const handleTogglePublish = async (item: ContentItem) => {
    if (!user || !isOwner) return;
    try {
      await withFreshOwnerWrite(() =>
        updateDoc(doc(db, 'content', item.id), {
          published: !item.published,
          updatedAt: serverTimestamp(),
        }),
      );
      setContentItems((prev) =>
        prev.map((c) => (c.id === item.id ? { ...c, published: !c.published } : c)),
      );
      showToast(item.published ? 'Moved to drafts.' : 'Published live.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `content/${item.id}`);
    }
  };

  const handleLoadTemplateStarters = async () => {
    // Template starter seeding disabled — app only displays real owner-uploaded content.
  };

  const handleSaveAppSettings = async (settings: Omit<AppSettings, 'updatedAt' | 'updatedBy'>) => {
    if (!user || !isOwner) return;
    try {
      await withFreshOwnerWrite(() =>
        setDoc(doc(db, 'appConfig', 'settings'), {
          ...settings,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        }),
      );
      setAppSettings(settings);
      showToast('Template branding saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'appConfig/settings');
    }
  };

  // Library shows only real owner-uploaded content (plus saved offline copies when offline) — zero fake templates!
  const liveVisibleItems = useMemo(
    () => (isOwner ? contentItems : contentItems.filter((c) => c.published)),
    [contentItems, isOwner],
  );

  const visibleItems = useMemo(() => {
    const libraryOnly = liveVisibleItems
      .filter((i) => i.category !== 'prayer' && i.category !== 'resource')
      .sort(compareByTitleAlpha);
    if (libraryOnly.length > 0) return libraryOnly;
    return offlineRecords
      .map((r) => r.item)
      .filter((i) => !i.isBuiltInOffline && i.category !== 'prayer' && i.category !== 'resource')
      .sort(compareByTitleAlpha);
  }, [liveVisibleItems, offlineRecords]);

  // Global search across ALL uploaded content (including prayer songs, videos, audios, resources & transcripts)
  const globalSearchResults = useMemo(() => {
    const q = globalSearchQuery.trim().toLowerCase();
    const pool = [...liveVisibleItems].sort(compareByTitleAlpha);
    if (!q) return pool;
    return pool.filter((item) => {
      const catLabel = CATEGORY_MAP[normalizeContentCategory(item.category)]?.label || '';
      const cuesText = Array.isArray(item.cues)
        ? item.cues.map((c) => `${c.label || ''} ${c.text || ''}`).join(' ')
        : '';
      const hay = `${item.title} ${item.subtitle || ''} ${item.summary || ''} ${item.speaker || ''} ${item.scriptureRef || ''} ${catLabel} ${item.category} ${item.mediaType} ${item.fileName || ''} ${cuesText}`.toLowerCase();
      return hay.includes(q);
    });
  }, [liveVisibleItems, globalSearchQuery]);

  const sortedOfflineRecords = useMemo(
    () => [...offlineRecords].sort((a, b) => compareByTitleAlpha(a.item, b.item)),
    [offlineRecords],
  );

  // Only owner-selected Devotion, Bible Reading/Stories, and Song items appear on Today's page
  const todayChannelItems = useMemo(
    () =>
      visibleItems.filter(
        (i) => i.published && Boolean(i.showOnToday) && isTodayEligibleCategory(i.category),
      ),
    [visibleItems],
  );

  const resumeSession = useMemo(() => {
    const candidates = visibleItems
      .map((item) => ({ item, prog: progressMap[item.id] }))
      .filter(({ prog }) => prog && !prog.completed && prog.positionSec > 5);
    return candidates[0] || null;
  }, [visibleItems, progressMap]);

  const weekDates = useMemo(() => getWeekDates(), []);

  const filteredLibrary = useMemo(() => {
    return visibleItems.filter((item) => {
      if (libraryCategory !== 'all' && normalizeContentCategory(item.category) !== libraryCategory) {
        return false;
      }
      if (libraryMediaFilter !== 'all' && item.mediaType !== libraryMediaFilter) return false;
      if (librarySearch.trim()) {
        const q = librarySearch.trim().toLowerCase();
        const hay = `${item.title} ${item.subtitle || ''} ${item.scriptureRef || ''} ${item.speaker || ''} ${item.summary || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [visibleItems, libraryCategory, libraryMediaFilter, librarySearch]);

  const offlineIds = useMemo(
    () => new Set(offlineRecords.map((r) => r.item.id)),
    [offlineRecords],
  );
  const offlineBytes = useMemo(
    () => offlineRecords.reduce((sum, r) => sum + (r.sizeBytes || 0), 0),
    [offlineRecords],
  );

  const bookmarkedItems = useMemo(() => {
    const map = new Map<string, ContentItem>();
    for (const item of contentItems) map.set(item.id, item);
    for (const rec of offlineRecords) {
      if (!map.has(rec.item.id)) map.set(rec.item.id, rec.item);
    }
    return Object.entries(bookmarks).map(([id, bm]): { item: ContentItem; isFallback: boolean } => {
      const found = map.get(id) || map.get(bm.contentId);
      if (found) return { item: found, isFallback: false };
      const safeCat = normalizeContentCategory((bm.category || 'resource') as ContentCategory);
      const dateStr =
        typeof bm.createdAt === 'string' && bm.createdAt.length >= 10
          ? bm.createdAt.slice(0, 10)
          : getTodayIsoDate();
      return {
        item: {
          id: bm.contentId || id,
          title: bm.title || 'Saved Session',
          subtitle: '',
          category: safeCat,
          mediaType: 'audio',
          mediaUrl: '',
          coverImageUrl: '',
          durationSec: 0,
          publishDate: dateStr,
          published: true,
          fileSizeBytes: 0,
          ambientPreset: 'none',
          createdBy: '',
        },
        isFallback: true,
      };
    });
  }, [bookmarks, contentItems, offlineRecords]);

  const openSession = (item: ContentItem) => {
    setActiveSession(item);
    setPlayerOpen(true);
  };

  const playNextPrev = (dir: 1 | -1) => {
    if (!activeSession || !visibleItems.length) return;
    const idx = visibleItems.findIndex((i) => i.id === activeSession.id);
    if (idx === -1) return;
    const nextIdx = (idx + dir + visibleItems.length) % visibleItems.length;
    setActiveSession(visibleItems[nextIdx]);
  };

  const uiLang = prefs.uiLanguage || 'en';

  const navItems: { id: AppView; label: string; Icon: typeof Home; colorClass: string; activeBg: string }[] = [
    { id: 'today', label: tr(uiLang, 'nav.today'), Icon: Home, colorClass: 'text-amber-600 dark:text-amber-400', activeBg: 'bg-gradient-to-r from-amber-500 to-orange-500' },
    { id: 'bible', label: tr(uiLang, 'nav.bible'), Icon: BookText, colorClass: 'text-blue-600 dark:text-blue-400', activeBg: 'bg-gradient-to-r from-blue-500 to-indigo-500' },
    { id: 'library', label: tr(uiLang, 'nav.library'), Icon: BookOpen, colorClass: 'text-emerald-600 dark:text-emerald-400', activeBg: 'bg-gradient-to-r from-emerald-500 to-teal-500' },
    { id: 'chat', label: tr(uiLang, 'nav.chat'), Icon: MessageCircle, colorClass: 'text-sky-600 dark:text-sky-400', activeBg: 'bg-gradient-to-r from-sky-500 to-indigo-500' },
    { id: 'prayer', label: tr(uiLang, 'nav.prayer'), Icon: Heart, colorClass: 'text-rose-600 dark:text-rose-400', activeBg: 'bg-gradient-to-r from-rose-500 to-pink-500' },
    { id: 'downloads', label: tr(uiLang, 'nav.saved'), Icon: HardDriveDownload, colorClass: 'text-cyan-600 dark:text-cyan-400', activeBg: 'bg-gradient-to-r from-cyan-500 to-sky-500' },
    { id: 'studio', label: tr(uiLang, 'nav.studio'), Icon: Upload, colorClass: 'text-purple-600 dark:text-purple-400', activeBg: 'bg-gradient-to-r from-violet-500 to-fuchsia-500' },
  ];

  const handleSplashFinish = useCallback(() => setShowSplash(false), []);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-transparent text-[#1f1f1f] dark:text-[#e6eaf2] relative">
      {/* Radiant startup splash displaying logo, developer portrait & exact credit */}
      <StartupSplash
        appName={displayAppName}
        visible={showSplash}
        onFinish={handleSplashFinish}
      />
      {/* Ultra-calm, reverent Christian ambient animation layer (respects Animations toggle & reduced motion) */}
      <SacredAmbientLayer enabled={prefs.animationsEnabled} />
      {/* Desktop & Mobile Top Navigation Bar (Strict 3-zone Top Bar Contract) */}
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-white/88 dark:bg-[#14171d]/88 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
        <div
          aria-hidden="true"
          className="sacred-header-glow pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px]"
        />
        <div className="max-w-7xl mx-auto h-full px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 lg:gap-8">
          {/* Zone 1: Single-line brand wordmark with radiant emblem */}
          <button
            onClick={() => setActiveView('today')}
            className="inline-flex items-center gap-1.5 sm:gap-2 font-display text-[15px] sm:text-lg font-extrabold tracking-tight whitespace-nowrap min-w-0 shrink"
          >
            <img
              src="/pwa-192x192.png"
              alt={displayAppName}
              className="h-7 w-7 sm:h-8 sm:w-8 rounded-xl shrink-0 object-cover shadow-sm ring-1 ring-white/30"
            />
            <span className="rl-gradient-brand truncate">{displayAppName}</span>
          </button>

          {/* Zone 2: Concise single-line nav links (desktop) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold">
            {navItems.map(({ id, label, colorClass, activeBg }) => {
              const active = activeView === id;
              return (
                <button
                  key={id}
                  onClick={() => setActiveView(id)}
                  className={`relative py-1 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? `${colorClass} font-bold`
                      : 'text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-sky-300'
                  }`}
                >
                  {label}
                  {active && (
                    <motion.span
                      layoutId="nav-underline"
                      className={`absolute left-0 right-0 -bottom-[19px] h-[3px] rounded-full ${activeBg}`}
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary actions */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <PWAInstallButton appName={displayAppName} compact />
            <button
              type="button"
              onClick={() => setGlobalSearchOpen(true)}
              className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all shrink-0"
              aria-label="Search all uploads"
              title="Search everything uploaded in the app"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              onClick={openBroadcastsDrawer}
              className="relative inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-all shrink-0"
              aria-label={`Developer updates${unreadBroadcastCount > 0 ? ` (${unreadBroadcastCount} new)` : ''}`}
              title="Developer Updates & Announcements"
            >
              <Bell className="h-4 w-4" />
              {unreadBroadcastCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-gradient-to-r from-rose-500 to-orange-500 px-1 text-[9px] font-bold text-white shadow ring-2 ring-white dark:ring-[#14171d] tabular-nums">
                  {unreadBroadcastCount > 9 ? '9+' : unreadBroadcastCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveView('settings')}
              className={`inline-flex h-8 w-8 sm:h-auto sm:w-auto items-center justify-center sm:gap-1.5 rounded-full sm:px-4 sm:py-2 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${
                activeView === 'settings'
                  ? 'bg-gradient-to-r from-fuchsia-500 to-orange-500 text-white shadow-sm'
                  : 'bg-fuchsia-50 dark:bg-fuchsia-950/50 text-fuchsia-700 dark:text-fuchsia-300 hover:bg-fuchsia-100 dark:hover:bg-fuchsia-900/50'
              }`}
              aria-label="Settings"
              title="Settings"
            >
              <Settings className="h-4 w-4 sm:hidden" />
              <span className="hidden sm:inline">Settings</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className={`flex-1 w-full max-w-7xl min-w-0 overflow-x-clip mx-auto px-4 sm:px-6 lg:px-8 pt-6 ${activeSession && !playerOpen ? 'pb-36 md:pb-24' : 'pb-24 md:pb-12'}`}>
        {/* Offline status notice (only shown when genuinely offline) */}
        {!isOnline && (
          <div className="mb-5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" />
            Offline mode — built-in template sessions, journal, quotes, Examen, and saved downloads remain available.
          </div>
        )}

        {/* Owner announcement banner */}
        {appSettings.announcement && activeView === 'today' && (
          <div className="mb-5 rounded-2xl bg-[var(--accent-soft)] px-4 py-3 text-sm text-[var(--accent-soft-fg)]">
            {appSettings.announcement}
          </div>
        )}

        {authError && (
          <div className="mb-5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-xs text-red-700 dark:text-red-300">
            {authError}
          </div>
        )}

        <AnimatePresence mode="wait">
          {/* TODAY VIEW */}
          {activeView === 'today' && (
            <motion.div
              key="today"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-8 sm:space-y-10"
            >
              {/* 7-Day Horizontal Rhythm Scroller */}
              <section className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar pb-1">
                {weekDates.map((day) => {
                  const isSelected = selectedDateIso === day.iso;
                  return (
                    <button
                      key={day.iso}
                      onClick={() => setSelectedDateIso(day.iso)}
                      className={`flex-1 min-w-[52px] rounded-2xl py-2.5 px-2 text-center transition-all border ${
                        isSelected
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-sm'
                          : 'bg-white dark:bg-[#1a1d24] border-slate-200/80 dark:border-slate-800/80 text-slate-700 dark:text-slate-300 hover:border-[var(--accent)]/50'
                      }`}
                    >
                      <span className={`block text-[10px] font-medium uppercase tracking-wide ${isSelected ? 'opacity-90' : 'text-slate-500 dark:text-slate-400'}`}>
                        {day.dayShort}
                      </span>
                      <span className="mt-0.5 block font-display text-base font-semibold tabular-nums">
                        {day.dayNum}
                      </span>
                      {day.isToday && (
                        <span className={`mx-auto mt-1 block h-1 w-1 rounded-full ${isSelected ? 'bg-white' : 'bg-[var(--accent)]'}`} />
                      )}
                    </button>
                  );
                })}
              </section>

              {/* Hero Action Box (no pre-existing template image) */}
              <section>
                <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 p-6 sm:p-8 lg:p-10 flex flex-col justify-between">
                  <div>
                    <p className="text-xs font-semibold rl-gradient-warm inline-block">
                      {getGreeting()} · {formatDisplayDate(selectedDateIso)} · {CREATOR_PROFILE.motivation}
                    </p>
                    <h1 className="mt-3 font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-[1.15] text-balance rl-gradient-brand">
                      {appSettings.tagline || 'Daily walk with Jesus'}
                    </h1>
                    <p className="mt-3 text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-2xl">
                      <ScriptureText
                        text={appSettings.welcomeMessage}
                        onOpenBibleRef={openBibleRef}
                      />
                    </p>
                  </div>

                  <div className="mt-7 flex flex-wrap items-center gap-3">
                    <button
                      onClick={() => {
                        setPrayerInitialSubTab('guided');
                        setActiveView('prayer');
                      }}
                      className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-medium text-[var(--accent-fg)] shadow-sm hover:bg-[var(--accent-hover)] active:scale-[0.98] transition-all"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      Begin Today’s Session
                    </button>

                    <button
                      onClick={() => setActiveView('library')}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-5 py-3 text-sm font-medium transition-colors"
                    >
                      Explore Library
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </section>

              {/* Continue Listening Resume Banner */}
              {resumeSession && (
                <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 p-4 sm:p-5 flex items-center gap-4">
                  <SafeImage
                    src={resumeSession.item.coverImageUrl || CATEGORY_MAP[normalizeContentCategory(resumeSession.item.category)].defaultCover}
                    alt={resumeSession.item.title}
                    category={resumeSession.item.category}
                    className="h-14 w-20 rounded-2xl object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[var(--accent)] font-medium flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" />
                      Continue listening · {formatTime(resumeSession.prog.positionSec)} left off
                    </p>
                    <h2 className="mt-0.5 font-display text-sm sm:text-base font-semibold truncate">
                      {resumeSession.item.title}
                    </h2>
                  </div>
                  <button
                    onClick={() => openSession(resumeSession.item)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] shrink-0 hover:bg-[var(--accent-hover)] transition-colors"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Resume
                  </button>
                </section>
              )}

              {/* Prayer-Hour Quick Launch Row (Daily Prayer & Daily Examen 2 in a row) */}
              <section className="grid grid-cols-2 gap-2.5 sm:gap-3">
                {[
                  {
                    label: tr(uiLang, 'today.dailyPrayer'),
                    sub: tr(uiLang, 'today.openGuidedPrayer'),
                    Icon: Sun,
                    iconBg: 'bg-gradient-to-br from-rose-500 to-pink-500 text-white',
                    titleClass: 'text-rose-700 dark:text-rose-300',
                    onClick: () => {
                      setPrayerInitialSubTab('guided');
                      setActiveView('prayer');
                    },
                  },
                  {
                    label: tr(uiLang, 'today.dailyExamen'),
                    sub: tr(uiLang, 'today.openDailyExamen'),
                    Icon: Sunset,
                    iconBg: 'bg-gradient-to-br from-violet-500 to-indigo-600 text-white',
                    titleClass: 'text-violet-700 dark:text-violet-300',
                    onClick: () => {
                      setPrayerInitialSubTab('examen');
                      setActiveView('prayer');
                    },
                  },
                ].map(({ label, sub, Icon, iconBg, titleClass, onClick }) => (
                  <button
                    key={label}
                    onClick={onClick}
                    className="text-left rounded-2xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 px-3 py-3 sm:p-4 hover:border-[var(--accent)]/60 transition-colors flex items-center gap-2.5 sm:gap-3.5"
                  >
                    <span className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl shadow-sm shrink-0 ${iconBg}`}>
                      <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                    </span>
                    <span className="min-w-0">
                      <span className={`block font-display text-xs sm:text-sm font-bold truncate ${titleClass}`}>{label}</span>
                      <span className="block text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">{sub}</span>
                    </span>
                  </button>
                ))}
              </section>

              {/* Trusted Daily Websites — compact 2-in-a-row in-app word links */}
              <section className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      id: 'biblecom' as ResourcePartner,
                      label: 'Bible.com',
                      sub: 'Read & plans',
                      Icon: BookOpen,
                      iconBg: 'bg-gradient-to-br from-sky-500 to-blue-600 text-white',
                      titleClass: 'text-sky-700 dark:text-sky-300',
                    },
                    {
                      id: 'prayasyougo' as ResourcePartner,
                      label: 'Pray as You Go',
                      sub: 'Daily audio prayer',
                      Icon: Headphones,
                      iconBg: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white',
                      titleClass: 'text-emerald-700 dark:text-emerald-300',
                    },
                  ]
                ).map(({ id, label, sub, Icon, iconBg, titleClass }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setOpenPartnerHub(id)}
                    className="text-left rounded-2xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 px-3 py-2.5 hover:border-[var(--accent)]/60 transition-colors flex items-center gap-2.5"
                  >
                    <span className={`flex h-8 w-8 items-center justify-center rounded-lg shadow-sm shrink-0 ${iconBg}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className={`block font-display text-xs sm:text-sm font-bold truncate leading-tight ${titleClass}`}>
                        {label}
                      </span>
                      <span className="block text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {sub}
                      </span>
                    </span>
                  </button>
                ))}
              </section>

              {/* Calm Daily Stats Strip */}
              <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                {[
                  { label: tr(uiLang, 'today.sessionsAvailable'), value: visibleItems.length, numClass: 'text-blue-600 dark:text-blue-400', labelClass: 'text-blue-700/80 dark:text-blue-300/80' },
                  { label: tr(uiLang, 'today.completed'), value: prefs.completedCount || 0, numClass: 'text-emerald-600 dark:text-emerald-400', labelClass: 'text-emerald-700/80 dark:text-emerald-300/80' },
                  { label: tr(uiLang, 'today.dayStreak'), value: prefs.streakCount || 0, numClass: 'text-orange-600 dark:text-orange-400', labelClass: 'text-orange-700/80 dark:text-orange-300/80' },
                  { label: tr(uiLang, 'today.savedOffline'), value: offlineRecords.length, numClass: 'text-purple-600 dark:text-purple-400', labelClass: 'text-purple-700/80 dark:text-purple-300/80' },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-2xl bg-white dark:bg-[#1a1d24] border border-slate-200/70 dark:border-slate-800/70 px-5 py-4"
                  >
                    <p className={`text-2xl font-display font-extrabold tabular-nums ${stat.numClass}`}>{stat.value}</p>
                    <p className={`mt-0.5 text-xs font-medium ${stat.labelClass}`}>{stat.label}</p>
                  </div>
                ))}
              </section>

              {/* Daily Content Channels — ONLY owner-selected uploads (Devotion, Bible Reading, Song) */}
              {todayChannelItems.length > 0 && (
                <section className="space-y-4">
                  <div>
                    <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight rl-gradient-rainbow inline-block">
                      {tr(uiLang, 'today.dailyChannels')}
                    </h2>
                  </div>

                  <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                    {todayChannelItems.map((item) => {
                      const normCat = normalizeContentCategory(item.category);
                      const cat = CATEGORY_MAP[normCat];
                      const channelLabel = TODAY_CHANNEL_LABELS[normCat] || cat.label;
                      const Icon = getCategoryIcon(normCat);
                      return (
                        <button
                          key={item.id}
                          onClick={() => openSession(item)}
                          className="group w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors"
                        >
                          <SafeImage
                            src={item.coverImageUrl || cat.defaultCover}
                            alt={item.title}
                            category={normCat}
                            className="h-6 w-6 rounded-md object-cover shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <h3 className="font-display text-xs sm:text-sm font-bold truncate leading-tight">
                              {item.title}
                            </h3>
                            <p className="flex items-center gap-1 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              <Icon className="h-3 w-3 text-[var(--accent)] shrink-0" />
                              <span className="truncate">{channelLabel}</span>
                              {item.durationSec > 0 && <span>· {formatTime(item.durationSec)}</span>}
                            </p>
                          </div>
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]">
                            <Play className="h-3 w-3 fill-current ml-0.5" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
              {/* Personal Host & Vision Section */}
              <CreatorSection />
            </motion.div>
          )}

          {/* COMPLETE 66-BOOK BIBLE VIEW (OFFLINE WEB + STREAMING AUDIO + GRN/DBS HUB) */}
          {activeView === 'bible' && (
            <motion.div
              key="bible"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              <BibleView
                prefs={prefs}
                isOwner={isOwner}
                onSaveQuote={handleSaveQuote}
                onToast={showToast}
                jumpTarget={bibleJumpTarget}
              />
            </motion.div>
          )}

          {/* LIBRARY VIEW */}
          {activeView === 'library' && (
            <motion.div
              key="library"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
                    Content Library
                  </h1>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    Search, stream, read with synced audio, or download any resource.
                  </p>
                </div>

                {/* Search Input */}
                <div className="relative w-full sm:w-80">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={librarySearch}
                    onChange={(e) => setLibrarySearch(e.target.value)}
                    placeholder="Search title, scripture, speaker..."
                    className="w-full rounded-full bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 pl-10 pr-4 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>

              {/* Category Filter Bar */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                <button
                  onClick={() => setLibraryCategory('all')}
                  className={`rounded-full px-4 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                    libraryCategory === 'all'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  All Channels
                </button>
                {LIBRARY_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setLibraryCategory(c.id)}
                    className={`rounded-full px-4 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                      libraryCategory === c.id
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {c.shortLabel}
                  </button>
                ))}
              </div>

              {/* Media Type Segmented Filter (All, Audio, Video only) */}
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-xl w-fit">
                {(['all', 'audio', 'video'] as const).map((mt) => (
                  <button
                    key={mt}
                    onClick={() => setLibraryMediaFilter(mt)}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-lg capitalize transition-colors ${
                      libraryMediaFilter === mt
                        ? 'bg-white dark:bg-[#1c212b] text-[#1f1f1f] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {mt}
                  </button>
                ))}
              </div>

              {/* Compact List of Content Items */}
              {filteredLibrary.length > 0 ? (
                <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredLibrary.map((item) => {
                    const cat = CATEGORY_MAP[normalizeContentCategory(item.category)];
                    const saved = offlineIds.has(item.id);
                    return (
                      <article
                        key={item.id}
                        className="flex items-center gap-2.5 px-3 py-2.5 hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors"
                      >
                        <button
                          onClick={() => openSession(item)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <SafeImage
                            src={item.coverImageUrl || cat.defaultCover}
                            alt={item.title}
                            category={item.category}
                            className="h-6 w-6 rounded-md object-cover shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <h3 className="font-display text-xs sm:text-sm font-semibold leading-tight truncate hover:text-[var(--accent)] transition-colors">
                              {item.title}
                            </h3>
                            <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              <span className="text-[var(--accent)] font-medium">{cat.shortLabel}</span>
                              <span> · {item.publishDate}</span>
                              {item.durationSec > 0 && <span> · {formatTime(item.durationSec)}</span>}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => openSession(item)}
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]"
                            aria-label={`Play ${item.title}`}
                            title="Play"
                          >
                            <Play className="h-3 w-3 fill-current ml-0.5" />
                          </button>
                          <button
                            onClick={() => void handleToggleOffline(item)}
                            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                              saved ? 'text-[var(--accent)] bg-[var(--surface-tint)]' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                            aria-label={saved ? 'Remove offline copy' : 'Save offline'}
                            title={saved ? 'Saved offline' : 'Save offline'}
                          >
                            {saved ? <CheckCircle2 className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                          </button>
                          {isFirestoreMediaUrl(item.downloadUrl) ? (
                            <button
                              onClick={() => {
                                if (!item.downloadUrl) return;
                                showToast('Preparing download...');
                                void loadFirestoreMediaBlob(item.downloadUrl, item.mimeType)
                                  .then(({ blob }) => triggerBlobDownload(blob, item.fileName || item.title))
                                  .catch(() => showToast('Could not download file.'));
                              }}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 hover:text-[var(--accent)] hover:bg-slate-100 dark:hover:bg-slate-800"
                              title="Download file"
                              aria-label="Download file"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                          ) : item.downloadUrl && isValidSafeHref(item.downloadUrl) ? (
                            <a
                              href={resolveMediaUrl(item.downloadUrl, prefs.backendBaseUrl)}
                              download={item.fileName || undefined}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 hover:text-[var(--accent)] hover:bg-slate-100 dark:hover:bg-slate-800"
                              title="Download file"
                              aria-label="Download file"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          ) : null}
                          <button
                            onClick={() => void handleToggleBookmark(item)}
                            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 hover:text-[var(--accent)] hover:bg-slate-100 dark:hover:bg-slate-800"
                            aria-label="Bookmark"
                            title="Bookmark"
                          >
                            {bookmarks[item.id] ? (
                              <BookmarkCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                            ) : (
                              <Bookmark className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center">
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    {loadingContent
                      ? 'Loading library...'
                      : 'No matching items found in this filter.'}
                  </p>
                </div>
              )}
            </motion.div>
          )}

          {/* PRAYER & JOURNAL VIEW */}
          {activeView === 'prayer' && (
            <motion.div
              key="prayer"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              <PrayerAndJournalView
                items={contentItems}
                initialSubTab={prayerInitialSubTab}
                isSignedIn={Boolean(user)}
                isOwner={isOwner}
                currentUid={user?.uid}
                onSignIn={() => void handleSignIn()}
                onSaveItem={handleSaveContentItem}
                onDeleteItem={handleDeleteContentItem}
                prayerRequests={prayerRequests}
                amenCounts={amenCounts}
                myAmens={myAmens}
                onSubmitPrayer={handleSubmitPrayer}
                onToggleAmen={handleToggleAmen}
                onDeletePrayer={handleDeletePrayer}
                onSaveStandaloneJournal={handleSaveStandaloneJournal}
                onOpenBibleRef={openBibleRef}
              />
            </motion.div>
          )}

          {/* FELLOWSHIP CHAT VIEW */}
          {activeView === 'chat' && (
            <motion.div
              key="chat"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              <ChatView
                authReady={authReady}
                user={user}
                emailVerified={emailVerifiedFlag || Boolean(user?.emailVerified)}
                onGoogleSignIn={handleSignIn}
                onRefreshUser={handleRefreshUser}
                onNotice={showToast}
                onOpenBibleRef={openBibleRef}
                initialDirectTarget={pendingChatTarget}
                onClearInitialDirectTarget={() => setPendingChatTarget(null)}
                backendBaseUrl={prefs.backendBaseUrl}
              />
            </motion.div>
          )}

          {/* SAVED / OFFLINE DOWNLOADS VIEW */}
          {activeView === 'downloads' && (
            <motion.div
              key="downloads"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
                    {tr(uiLang, 'saved.title')}
                  </h1>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 tabular-nums">
                    {offlineRecords.length} offline sessions{offlineBytes > 0 ? ` · ${formatBytes(offlineBytes)} cached` : ''}
                  </p>
                </div>
              </div>

              {sortedOfflineRecords.length > 0 ? (
                <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                  {sortedOfflineRecords.map((rec) => {
                    const cat = CATEGORY_MAP[normalizeContentCategory(rec.item.category)];
                    return (
                      <div key={rec.item.id} className="flex items-center gap-2.5 px-3 py-2.5">
                        <SafeImage
                          src={rec.item.coverImageUrl || cat.defaultCover}
                          alt={rec.item.title}
                          category={rec.item.category}
                          className="h-6 w-6 rounded-md object-cover shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-xs sm:text-sm font-semibold truncate leading-tight">{rec.item.title}</h3>
                          <p className="text-[10px] sm:text-[11px] text-slate-500 truncate">
                            {cat.shortLabel} · {formatBytes(rec.sizeBytes) || 'Saved'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => openSession(rec.item)}
                            className="rounded-full bg-[var(--accent)] px-3 py-1 text-[11px] font-medium text-[var(--accent-fg)]"
                          >
                            Play
                          </button>
                          <button
                            onClick={() => void handleToggleOffline(rec.item)}
                            className="p-1.5 text-slate-400 hover:text-red-500 transition-colors"
                            aria-label="Remove offline copy"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center text-sm text-slate-500">
                  No sessions saved offline yet. Tap <strong>Save offline</strong> on any audio, video, or resource to play it without internet on Android.
                </div>
              )}
            </motion.div>
          )}

          {/* OWNER STUDIO VIEW */}
          {activeView === 'studio' && (
            <motion.div
              key="studio"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              <OwnerStudioView
                authReady={authReady}
                isSignedIn={Boolean(user)}
                isOwner={isOwner}
                userEmail={user?.email}
                emailVerified={emailVerifiedFlag || Boolean(user?.emailVerified)}
                ownerEmail={OWNER_EMAIL}
                onSignIn={() => void handleSignIn()}
                onSignOut={() => void handleSignOut()}
                onRefreshUser={handleRefreshUser}
                onAuthNotice={(msg) => showToast(msg)}
                items={contentItems}
                appSettings={appSettings}
                onSaveItem={handleSaveContentItem}
                onDeleteItem={handleDeleteContentItem}
                onTogglePublish={handleTogglePublish}
                onLoadTemplateStarters={handleLoadTemplateStarters}
                onSaveAppSettings={handleSaveAppSettings}
                broadcasts={broadcasts}
                broadcastsError={broadcastsError}
                initialTab={studioInitialTab}
                onSaveBroadcast={handleSaveBroadcast}
                onDeleteBroadcast={handleDeleteBroadcast}
                onTogglePinBroadcast={handleTogglePinBroadcast}
                onOpenDirectChat={handleOpenDirectChatWithUser}
              />
            </motion.div>
          )}

          {/* SETTINGS VIEW */}
          {activeView === 'settings' && (
            <motion.div
              key="settings"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              <SettingsView
                prefs={prefs}
                onUpdatePrefs={updatePrefs}
                appSettings={{ ...appSettings, appName: displayAppName }}
                offlineCount={offlineRecords.length}
                offlineBytes={offlineBytes}
                onClearOffline={handleClearOffline}
                authReady={authReady}
                isSignedIn={Boolean(user)}
                userEmail={user?.email}
                userName={user?.displayName}
                isOwner={isOwner}
                onSignIn={() => void handleSignIn()}
                onSignOut={() => void handleSignOut()}
                onNotice={showToast}
                onBack={() => setActiveView('today')}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (all 7 tabs with Chat between Library and Prayer) */}
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 inset-x-0 w-full max-w-[100vw] z-30 h-16 bg-white/95 dark:bg-[#14171d]/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800/80 pb-safe overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="sacred-header-glow pointer-events-none absolute inset-x-0 top-0 h-[2px]"
        />
        <div className="grid grid-cols-7 h-full w-full items-center">
          {navItems.map(({ id, label, Icon, colorClass, activeBg }) => {
            const active = activeView === id;
            return (
              <button
                key={id}
                onClick={() => setActiveView(id)}
                aria-current={active ? 'page' : undefined}
                className={`relative min-w-0 h-full flex flex-col items-center justify-center px-0 transition-all ${
                  active ? 'opacity-100' : 'opacity-65 hover:opacity-95'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className={`absolute top-0 left-1/2 -translate-x-1/2 h-[3px] w-7 rounded-b-full ${activeBg}`}
                  />
                )}
                <span
                  className={`flex items-center justify-center rounded-full px-2 py-0.5 transition-all ${
                    active ? `${activeBg} text-white shadow-sm scale-105` : colorClass
                  }`}
                >
                  <Icon className="h-[17px] w-[17px] shrink-0" />
                </span>
                <span
                  className={`text-[9px] mt-0.5 leading-tight truncate max-w-full ${
                    active ? `${colorClass} font-bold` : `${colorClass} font-medium`
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast Feedback */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-5 py-2.5 text-xs font-medium shadow-lg whitespace-nowrap"
          >
            {toastMsg}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-Screen Synced Audio-Text Session Player */}
      {activeSession && (
        <SessionPlayerModal
          item={activeSession}
          queueItems={visibleItems}
          onSelectQueueItem={openSession}
          isOpen={playerOpen}
          onMinimize={() => setPlayerOpen(false)}
          onExpand={() => setPlayerOpen(true)}
          onClose={() => {
            setPlayerOpen(false);
            setActiveSession(null);
          }}
          prefs={prefs}
          onUpdatePrefs={updatePrefs}
          isBookmarked={Boolean(bookmarks[activeSession.id])}
          onToggleBookmark={(item) => void handleToggleBookmark(item)}
          isSavedOffline={offlineIds.has(activeSession.id)}
          onToggleOffline={(item) => void handleToggleOffline(item)}
          isCompleted={Boolean(progressMap[activeSession.id]?.completed)}
          initialPositionSec={progressMap[activeSession.id]?.positionSec || 0}
          onSaveProgress={(item, pos, dur, done) => void handleSaveProgress(item, pos, dur, done)}
          onSaveJournal={handleSaveJournal}
          onSaveQuote={handleSaveQuote}
          onNext={() => playNextPrev(1)}
          onPrev={() => playNextPrev(-1)}
          isSignedIn={Boolean(user)}
          onRequestSignIn={() => void handleSignIn()}
          onOpenBibleRef={openBibleRef}
        />
      )}

      {/* Subtle clean footer (desktop) */}
      <footer className="hidden md:block border-t border-slate-200/70 dark:border-slate-800/70 py-6">
        <div className="max-w-7xl mx-auto px-8 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold rl-gradient-rainbow">
            {displayAppName} · Developed by TALENT BRUICE, MYSTERY NKORE · a.k.a the Extra Ordinary Untold · {CREATOR_PROFILE.motivation}
          </span>
          <div className="flex items-center gap-5">
            <a
              href={`/api/export-android-kit?appName=${encodeURIComponent(displayAppName)}&packageId=com.selah.dailyprayer`}
              className="hover:text-[var(--accent)] transition-colors"
            >
              Offline Android APK Kit
            </a>
            <button onClick={() => setActiveView('settings')} className="hover:text-[var(--accent)] transition-colors">
              Preferences
            </button>
          </div>
        </div>
      </footer>
              {/* In-App Partner Websites Hub (Bible.com, Pray as You Go, GRN, DBS) */}
      <AnimatePresence>
        {openPartnerHub && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 overflow-y-auto bg-[#f8fafd] dark:bg-[#0f1115] px-4 sm:px-6 py-4 pt-safe"
          >
            <div className="max-w-5xl mx-auto">
              <ResourcesHubView
                initialPartner={openPartnerHub}
                visiblePartners={['biblecom', 'prayasyougo', 'grn', 'dbs']}
                onBack={() => setOpenPartnerHub(null)}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Global Search Overlay — searches everything uploaded across the app (sorted A–Z) */}
      <AnimatePresence>
        {globalSearchOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={() => setGlobalSearchOpen(false)}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-start justify-center px-3 sm:px-6 pt-14 sm:pt-20 pb-6"
          >
            <motion.div
              initial={{ opacity: 0, y: -12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl max-h-[78vh] flex flex-col rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            >
              <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
                <Search className="h-4 w-4 text-[var(--accent)] shrink-0" />
                <input
                  autoFocus
                  type="search"
                  value={globalSearchQuery}
                  onChange={(e) => setGlobalSearchQuery(e.target.value)}
                  placeholder="Search all uploaded songs, videos, sermons, devotionals & transcripts…"
                  className="flex-1 bg-transparent text-sm text-[#1f1f1f] dark:text-white placeholder:text-slate-400 focus:outline-none"
                />
                {globalSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setGlobalSearchQuery('')}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-white px-2 py-1 rounded-lg"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setGlobalSearchOpen(false)}
                  aria-label="Close search"
                  className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="px-4 py-2 text-[11px] font-medium text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between shrink-0">
                <span>
                  {globalSearchQuery.trim()
                    ? `${globalSearchResults.length} matching ${globalSearchResults.length === 1 ? 'upload' : 'uploads'}`
                    : `All ${globalSearchResults.length} uploads (sorted A–Z)`}
                </span>
                <span>A → Z</span>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {globalSearchResults.length > 0 ? (
                  globalSearchResults.map((item) => {
                    const normCat = normalizeContentCategory(item.category);
                    const cat = CATEGORY_MAP[normCat];
                    const Icon = getCategoryIcon(normCat);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setGlobalSearchOpen(false);
                          openSession(item);
                        }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors"
                      >
                        <SafeImage
                          src={item.coverImageUrl || cat.defaultCover}
                          alt={item.title}
                          category={normCat}
                          className="h-7 w-7 rounded-md object-cover shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-xs sm:text-sm font-semibold truncate leading-tight">
                            {item.title}
                          </h3>
                          <p className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            <Icon className="h-3 w-3 text-[var(--accent)] shrink-0" />
                            <span>{cat.shortLabel}</span>
                            {item.mediaType && item.mediaType !== 'none' && (
                              <span>· {item.mediaType}</span>
                            )}
                            {item.speaker && <span>· {item.speaker}</span>}
                            {item.durationSec > 0 && <span>· {formatTime(item.durationSec)}</span>}
                          </p>
                        </div>
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]">
                          <Play className="h-3 w-3 fill-current ml-0.5" />
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    {globalSearchQuery.trim()
                      ? `No uploads match “${globalSearchQuery.trim()}”.`
                      : 'No uploads yet.'}
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Real-time Developer Updates & Announcements Inbox */}
      <BroadcastsModal
        open={broadcastsOpen}
        onClose={() => setBroadcastsOpen(false)}
        broadcasts={broadcasts}
        errorMsg={broadcastsError}
        lastReadMs={lastReadBroadcastMs}
        isOwner={isOwner}
        onOpenComposer={() => {
          setStudioInitialTab('updates');
          setActiveView('studio');
        }}
        onOpenBibleRef={openBibleRef}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RighteousLivingApp />
    </ErrorBoundary>
  );
}
