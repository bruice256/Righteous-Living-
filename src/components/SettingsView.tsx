import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  X,
  Download,
  Smartphone,
  Sun,
  Moon,
  Monitor,
  Trash2,
  LogOut,
  Check,
  Bell,
  Type,
  Sparkles,
  Server,
  Loader2,
  Globe2,
  ShieldCheck,
  Camera,
  Mic,
  MapPin,
  HardDrive,
  Users,
  Clipboard,
  PictureInPicture2,
  Sliders,
  RotateCcw,
} from 'lucide-react';
import type {
  AppSettings,
  AppearanceMode,
  ColorTheme,
  FontSize,
  UserPreferences,
} from '../types';
import { COLOR_THEMES, CREATOR_PROFILE, DEFAULT_PREFS, formatBytes } from '../types';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AuthPanel } from './AuthPanel';
import { getDailyReminderMessage, showDailyNotification } from '../lib/dailyReminder';
import { UI_LANGUAGES, tr, type UiLanguage } from '../lib/i18n';
import { APP_FONTS, loadAllPreviewFonts, type AppFontOption } from '../lib/fonts';

interface SettingsViewProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  appSettings: AppSettings;
  offlineCount: number;
  offlineBytes: number;
  onClearOffline: () => Promise<void>;
  authReady?: boolean;
  isSignedIn: boolean;
  userEmail?: string | null;
  userName?: string | null;
  isOwner: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onNotice?: (msg: string) => void;
  onBack?: () => void;
}

type PermStatus = 'granted' | 'denied' | 'prompt' | 'supported' | 'unsupported';

const ANDROID_APK_PERMISSIONS = [
  'SYSTEM_ALERT_WINDOW (Floating window over other apps)',
  'POST_NOTIFICATIONS (Daily prayer & reminder alerts)',
  'CAMERA (Scan, photo & media capture)',
  'RECORD_AUDIO (Voice recording & transcription)',
  'READ_CONTACTS (Share & invite contacts)',
  'READ_MEDIA_AUDIO / VIDEO / IMAGES (Device media)',
  'MANAGE_EXTERNAL_STORAGE (Full internal file explorer)',
  'FOREGROUND_SERVICE_MEDIA_PLAYBACK (Background audio/video)',
  'WAKE_LOCK (Keep playback & screen awake)',
  'ACCESS_FINE_LOCATION / ACCESS_COARSE_LOCATION',
  'supportsPictureInPicture="true" (Native floating video)',
];

const FONT_CATEGORIES: ('All' | AppFontOption['category'])[] = [
  'All',
  'Modern',
  'Classic Serif',
  'Handwritten',
  'Display',
  'Mono',
];

export function SettingsView({
  prefs,
  onUpdatePrefs,
  appSettings,
  offlineCount,
  offlineBytes,
  onClearOffline,
  authReady = true,
  isSignedIn,
  userEmail,
  userName,
  isOwner,
  onSignIn,
  onSignOut,
  onNotice,
  onBack,
}: SettingsViewProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [fontCategory, setFontCategory] = useState<'All' | AppFontOption['category']>('All');
  const [showAllFonts, setShowAllFonts] = useState(false);

  const [permState, setPermState] = useState<Record<string, PermStatus>>({
    notifications: 'prompt',
    camera: 'prompt',
    microphone: 'prompt',
    geolocation: 'prompt',
    storage: 'prompt',
    clipboard: 'supported',
    contacts: 'unsupported',
    wakelock: 'unsupported',
    pip: 'unsupported',
  });
  const [requestingAll, setRequestingAll] = useState(false);

  const lang = prefs.uiLanguage || 'en';

  useEffect(() => {
    if (showAllFonts) {
      loadAllPreviewFonts();
    }
  }, [showAllFonts]);

  const refreshPermissions = async () => {
    const next: Record<string, PermStatus> = {
      notifications:
        typeof Notification === 'undefined'
          ? 'unsupported'
          : Notification.permission === 'granted'
            ? 'granted'
            : Notification.permission === 'denied'
              ? 'denied'
              : 'prompt',
      camera: 'mediaDevices' in navigator ? 'prompt' : 'unsupported',
      microphone: 'mediaDevices' in navigator ? 'prompt' : 'unsupported',
      geolocation: 'geolocation' in navigator ? 'prompt' : 'unsupported',
      storage: typeof navigator.storage?.persist === 'function' ? 'prompt' : 'unsupported',
      clipboard: navigator.clipboard ? 'supported' : 'unsupported',
      contacts: 'contacts' in navigator ? 'supported' : 'unsupported',
      wakelock: 'wakeLock' in navigator ? 'supported' : 'unsupported',
      pip:
        typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled
          ? 'supported'
          : 'unsupported',
    };

    if (navigator.permissions?.query) {
      const checkName = async (name: PermissionName, key: string) => {
        try {
          const st = await navigator.permissions.query({ name });
          next[key] = st.state;
        } catch {
          // unsupported query name on this browser
        }
      };
      await Promise.all([
        checkName('camera' as PermissionName, 'camera'),
        checkName('microphone' as PermissionName, 'microphone'),
        checkName('geolocation' as PermissionName, 'geolocation'),
      ]);
    }

    if (navigator.storage?.persisted) {
      try {
        const persisted = await navigator.storage.persisted();
        next.storage = persisted ? 'granted' : 'prompt';
      } catch {
        // ignore
      }
    }

    setPermState(next);
  };

  useEffect(() => {
    void refreshPermissions();
  }, []);

  const requestSinglePermission = async (key: string) => {
    try {
      if (key === 'notifications' && typeof Notification !== 'undefined') {
        const res = await Notification.requestPermission();
        onUpdatePrefs({ reminderEnabled: res === 'granted' });
        onNotice?.(
          res === 'granted'
            ? 'Notifications allowed!'
            : 'Notifications were blocked in browser settings.',
        );
      } else if (key === 'camera' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((t) => t.stop());
        onNotice?.('Camera permission granted!');
      } else if (key === 'microphone' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        onNotice?.('Microphone permission granted!');
      } else if (key === 'geolocation' && 'geolocation' in navigator) {
        await new Promise<void>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(() => resolve(), reject, { timeout: 8000 });
        });
        onNotice?.('Location permission granted!');
      } else if (key === 'storage' && navigator.storage?.persist) {
        const ok = await navigator.storage.persist();
        onNotice?.(
          ok
            ? 'Persistent offline storage granted!'
            : 'Browser declined persistent storage lock.',
        );
      } else if (key === 'contacts' && 'contacts' in navigator) {
        const navContacts = navigator as unknown as {
          contacts: { select: (props: string[], opts?: { multiple?: boolean }) => Promise<unknown[]> };
        };
        await navContacts.contacts.select(['name', 'tel'], { multiple: false });
        onNotice?.('Contacts access works on this device.');
      } else if (key === 'clipboard' && navigator.clipboard?.readText) {
        await navigator.clipboard.readText();
        onNotice?.('Clipboard access allowed!');
      }
    } catch {
      onNotice?.(`Could not enable ${key} right now (check browser/system settings).`);
    }
    await refreshPermissions();
  };

  const requestAllPermissions = async () => {
    setRequestingAll(true);
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        await Notification.requestPermission().catch(() => {});
      }
      if (navigator.storage?.persist) {
        await navigator.storage.persist().catch(() => {});
      }
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
          stream.getTracks().forEach((t) => t.stop());
        } catch {
          // try audio alone if no camera
          try {
            const aStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            aStream.getTracks().forEach((t) => t.stop());
          } catch {
            // ignore
          }
        }
      }
      if ('geolocation' in navigator) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(() => resolve(), () => resolve(), { timeout: 6000 });
        });
      }
      await refreshPermissions();
      onNotice?.('All browser-supported permissions requested! For floating window over other apps, install the bundled Android APK.');
    } finally {
      setRequestingAll(false);
    }
  };

  const notifPermission =
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';

  const requestNotificationPermission = async (enable: boolean) => {
    if (enable && typeof Notification !== 'undefined') {
      const result =
        Notification.permission === 'default'
          ? await Notification.requestPermission()
          : Notification.permission;
      if (result === 'granted') {
        onUpdatePrefs({ reminderEnabled: true });
        onNotice?.('Daily Righteous Living reminders enabled!');
        await refreshPermissions();
        return;
      }
      if (result === 'denied') {
        onUpdatePrefs({ reminderEnabled: false });
        onNotice?.('Notifications are blocked in your browser/app settings.');
        await refreshPermissions();
        return;
      }
    }
    onUpdatePrefs({ reminderEnabled: enable });
    await refreshPermissions();
  };

  const handleSendTestNotification = async () => {
    if (typeof Notification === 'undefined') {
      onNotice?.('Notifications are not supported on this browser.');
      return;
    }
    let perm = Notification.permission;
    if (perm === 'default') {
      perm = await Notification.requestPermission();
    }
    if (perm !== 'granted') {
      onNotice?.('Please allow notifications first to preview the daily reminder.');
      return;
    }
    const sample = getDailyReminderMessage();
    const ok = await showDailyNotification(sample.title, sample.body);
    onNotice?.(ok ? 'Daily reminder notification sent!' : 'Could not display notification.');
  };

  const downloadKitHref = `/api/export-android-kit?appName=${encodeURIComponent(
    appSettings.appName && appSettings.appName !== 'Selah' ? appSettings.appName : 'Righteous Living',
  )}&packageId=com.selah.dailyprayer`;

  const filteredFonts =
    fontCategory === 'All'
      ? APP_FONTS
      : APP_FONTS.filter((f) => f.category === fontCategory);

  const visibleFonts = showAllFonts ? filteredFonts : filteredFonts.slice(0, 6);

  const badgeClass = (status: PermStatus) => {
    if (status === 'granted' || status === 'supported') {
      return 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300';
    }
    if (status === 'denied') {
      return 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300';
    }
    if (status === 'unsupported') {
      return 'bg-slate-100 dark:bg-slate-800 text-slate-500';
    }
    return 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300';
  };

  const permLabel = (status: PermStatus) => {
    if (status === 'granted') return 'Allowed';
    if (status === 'supported') return 'Ready';
    if (status === 'denied') return 'Blocked';
    if (status === 'unsupported') return 'APK Only';
    return 'Tap to Allow';
  };

  const permissionItems = [
    { key: 'notifications', label: 'Notifications', desc: 'Daily prayer reminders & alerts', Icon: Bell, requestable: true },
    { key: 'camera', label: 'Camera', desc: 'Capture photos & media directly', Icon: Camera, requestable: true },
    { key: 'microphone', label: 'Microphone', desc: 'Live recording & AI transcription', Icon: Mic, requestable: true },
    { key: 'geolocation', label: 'Location', desc: 'Regional fellowship & time context', Icon: MapPin, requestable: true },
    { key: 'storage', label: 'Persistent Storage', desc: 'Protect offline downloads & files', Icon: HardDrive, requestable: true },
    { key: 'contacts', label: 'Contacts Picker', desc: 'Pick contacts to share sessions', Icon: Users, requestable: permState.contacts !== 'unsupported' },
    { key: 'clipboard', label: 'Clipboard', desc: 'Copy & paste links and transcripts', Icon: Clipboard, requestable: true },
    { key: 'pip', label: 'Floating Video (PiP)', desc: 'Pop-out video while multitasking', Icon: PictureInPicture2, requestable: false },
    { key: 'wakelock', label: 'Keep Screen Awake', desc: 'Prevent sleep while reading/praying', Icon: Monitor, requestable: false },
  ];

  return (
    <div className="max-w-3xl space-y-6 pb-20">
      {/* Header with Back Arrow & X */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={tr(lang, 'common.back')}
              className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              {tr(lang, 'settings.title')}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {tr(lang, 'settings.subtitle')}
            </p>
          </div>
        </div>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={tr(lang, 'common.close')}
            className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Account Card */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        {!authReady ? (
          <div className="flex items-center gap-3 py-2 text-sm text-slate-600 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
            <span>Restoring your session…</span>
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold">
                  {isSignedIn ? userName || userEmail || 'Signed in' : 'Sign In & Cloud Sync'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {isSignedIn
                    ? `${userEmail || ''}${isOwner ? ' · App Owner' : ' · Listener Account'}`
                    : 'Sign in with Email & Password directly inside this app — works on both Android APK and web.'}
                </p>
              </div>
              {isSignedIn && (
                <button
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-4 py-2 text-xs font-medium transition-colors self-start sm:self-center"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              )}
            </div>
            {!isSignedIn && <AuthPanel onGoogleSignIn={onSignIn} compact />}
          </>
        )}
      </section>

      {/* App Interface Language (4 common languages incl. Runyankore-Rukiga) */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Globe2 className="h-5 w-5 text-[var(--accent)]" />
          <div>
            <h2 className="font-display text-base font-semibold">{tr(lang, 'settings.language')}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Changes app buttons, menus &amp; labels only — uploaded content is never altered.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {UI_LANGUAGES.map((opt) => {
            const active = lang === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onUpdatePrefs({ uiLanguage: opt.id as UiLanguage });
                  onNotice?.(`Interface language changed to ${opt.label}.`);
                }}
                className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition-all ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div>
                  <p className="text-sm font-semibold">{opt.label}</p>
                  <p className="text-[11px] opacity-75">
                    {opt.nativeLabel} · {opt.region}
                  </p>
                </div>
                {active && <Check className="h-4 w-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      </section>

      {/* 20 Best UI Fonts (including Handwritten/Script) */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Type className="h-5 w-5 text-[var(--accent)]" />
            <div>
              <h2 className="font-display text-base font-semibold">{tr(lang, 'settings.font')}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Applies to the app interface only — includes elegant handwritten &amp; script styles.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAllFonts((v) => !v)}
            className="rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-3.5 py-1.5 text-xs font-medium"
          >
            {showAllFonts ? 'Show Compact' : 'Browse All 20 Fonts'}
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {FONT_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setFontCategory(cat);
                setShowAllFonts(true);
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                fontCategory === cat
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {visibleFonts.map((font) => {
            const active = (prefs.uiFont || 'dm-sans') === font.id;
            return (
              <button
                key={font.id}
                type="button"
                onClick={() => {
                  onUpdatePrefs({ uiFont: font.id });
                  onNotice?.(`UI font set to ${font.label}.`);
                }}
                className={`flex flex-col items-start gap-1 rounded-2xl border px-4 py-3 text-left transition-all ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="w-full flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{font.label}</span>
                  <span className="text-[10px] opacity-65">{font.category}</span>
                </div>
                <span
                  className="text-base leading-snug"
                  style={{ fontFamily: font.familyCss }}
                >
                  {font.sample}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* App Permissions Center */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-[var(--accent)]" />
            <div>
              <h2 className="font-display text-base font-semibold">{tr(lang, 'settings.permissions')}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Manage browser &amp; device permissions. Native Android system-overlay permissions are bundled inside the APK Kit.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={requestingAll}
            onClick={() => void requestAllPermissions()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] px-4 py-2 text-xs font-medium disabled:opacity-60"
          >
            {requestingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            Request All Available
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {permissionItems.map(({ key, label, desc, Icon, requestable }) => {
            const st = permState[key] || 'prompt';
            return (
              <div
                key={key}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-4 w-4 text-[var(--accent)] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{label}</p>
                    <p className="text-[11px] text-slate-500 truncate">{desc}</p>
                  </div>
                </div>
                {requestable && st !== 'granted' && st !== 'unsupported' ? (
                  <button
                    type="button"
                    onClick={() => void requestSinglePermission(key)}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${badgeClass(st)}`}
                  >
                    {permLabel(st)}
                  </button>
                ) : (
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${badgeClass(st)}`}>
                    {permLabel(st)}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <details className="rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-4 py-3 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
            View All Native Android Permissions Bundled in APK Kit ({ANDROID_APK_PERMISSIONS.length})
          </summary>
          <p className="mt-2 text-slate-500 leading-relaxed">
            Web browsers cannot display floating windows over other Android apps or grant all-files storage without native installation. Our downloadable APK Kit includes <code className="font-mono">AndroidManifest.permissions.xml</code> with:
          </p>
          <ul className="mt-2 list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
            {ANDROID_APK_PERMISSIONS.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </details>
      </section>

      {/* Offline-First Native Android APK Kit */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Smartphone className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="font-display text-base font-semibold">Standalone Offline Android APK</h2>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Download the updated <strong>offline-first APK Project Kit (.zip)</strong> — it bundles the entire <strong>{appSettings.appName}</strong> interface, icons, Bible, Daily Prayer, Daily Examen, and full <code className="font-mono text-xs">AndroidManifest.permissions.xml</code> (including floating overlay, Picture-in-Picture, media, camera, mic, contacts, notifications &amp; storage permissions).
        </p>

        <div className="flex flex-wrap items-center gap-3">
          {isInstallable && !isInstalled && (
            <button
              onClick={() => void install()}
              className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] transition-colors"
            >
              <Smartphone className="h-4 w-4" />
              Install App on Device
            </button>
          )}
          {isInstalled && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <Check className="h-4 w-4" />
              Installed as standalone app
            </span>
          )}
          <a
            href={downloadKitHref}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] hover:opacity-90 px-5 py-2.5 text-sm font-medium transition-opacity"
          >
            <Download className="h-4 w-4" />
            Download Offline APK Kit (.zip)
          </a>
        </div>

        {isIOS && !isInstalled && (
          <p className="text-xs text-slate-500">
            On iPhone/iPad: tap Safari’s <strong>Share</strong> icon, then choose <strong>Add to Home Screen</strong>.
          </p>
        )}
      </section>

      {/* Google Material You Color Themes & Appearance */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Sparkles className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="font-display text-base font-semibold">Theme &amp; Motion</h2>
        </div>

        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">
            Color Palette (6 Google Material You themes)
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {COLOR_THEMES.map((theme) => {
              const active = prefs.colorTheme === theme.id;
              return (
                <button
                  key={theme.id}
                  onClick={() => onUpdatePrefs({ colorTheme: theme.id as ColorTheme })}
                  className={`flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span
                    className="h-5 w-5 rounded-full shrink-0 flex items-center justify-center"
                    style={{ backgroundColor: theme.swatch }}
                  >
                    {active && <Check className="h-3 w-3 text-white" />}
                  </span>
                  <span className="text-xs font-medium truncate">{theme.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">Appearance</p>
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            {(
              [
                { id: 'system', label: 'System', Icon: Monitor },
                { id: 'light', label: 'Light', Icon: Sun },
                { id: 'dark', label: 'Dark', Icon: Moon },
              ] as { id: AppearanceMode; label: string; Icon: typeof Sun }[]
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                onClick={() => onUpdatePrefs({ appearanceMode: id })}
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition-colors ${
                  prefs.appearanceMode === id
                    ? 'bg-white dark:bg-[#1a1d24] text-[#1f1f1f] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 cursor-pointer pt-1">
          <div>
            <p className="text-sm font-medium">Smooth Animations</p>
            <p className="text-xs text-slate-500">Transitions, card settles, and auto-scroll easing</p>
          </div>
          <input
            type="checkbox"
            checked={prefs.animationsEnabled}
            onChange={(e) => onUpdatePrefs({ animationsEnabled: e.target.checked })}
            className="h-5 w-5 rounded accent-[var(--accent)]"
          />
        </label>
      </section>

      {/* Reading & Text-Sync Preferences */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Type className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="font-display text-base font-semibold">Reading &amp; Sync Playback</h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium">Scripture &amp; Text Font</p>
            <p className="text-xs text-slate-500">Choose classic serif or modern clean sans</p>
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            <button
              onClick={() => onUpdatePrefs({ fontFamily: 'serif' })}
              className={`px-4 py-1.5 rounded-lg text-xs font-medium font-reading-serif ${
                prefs.fontFamily === 'serif' ? 'bg-white dark:bg-[#1a1d24] shadow-sm' : 'text-slate-500'
              }`}
            >
              Serif
            </button>
            <button
              onClick={() => onUpdatePrefs({ fontFamily: 'sans' })}
              className={`px-4 py-1.5 rounded-lg text-xs font-medium ${
                prefs.fontFamily === 'sans' ? 'bg-white dark:bg-[#1a1d24] shadow-sm' : 'text-slate-500'
              }`}
            >
              Sans
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium">Reading Text Size</p>
            <p className="text-xs text-slate-500">Applies to synchronized transcript lines</p>
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            {(['sm', 'md', 'lg', 'xl'] as FontSize[]).map((sz) => (
              <button
                key={sz}
                onClick={() => onUpdatePrefs({ fontSize: sz })}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium uppercase ${
                  prefs.fontSize === sz ? 'bg-white dark:bg-[#1a1d24] shadow-sm' : 'text-slate-500'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-sm font-medium">Auto-Scroll Synced Text</p>
            <p className="text-xs text-slate-500">Keep the active sentence centered while listening</p>
          </div>
          <input
            type="checkbox"
            checked={prefs.autoScroll}
            onChange={(e) => onUpdatePrefs({ autoScroll: e.target.checked })}
            className="h-5 w-5 rounded accent-[var(--accent)]"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-sm font-medium">Auto-Advance Next Session</p>
            <p className="text-xs text-slate-500">Play the next daily session automatically when finished</p>
          </div>
          <input
            type="checkbox"
            checked={prefs.autoAdvance}
            onChange={(e) => onUpdatePrefs({ autoAdvance: e.target.checked })}
            className="h-5 w-5 rounded accent-[var(--accent)]"
          />
        </label>
      </section>

      {/* Daily Reminder & Extra Settings (Ambient music completely removed) */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Sliders className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="font-display text-base font-semibold">Reminders &amp; Power Preferences</h2>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Bell className="h-4 w-4 text-[var(--accent)]" />
              <div>
                <p className="text-sm font-medium">Daily Prayer Reminder</p>
                <p className="text-xs text-slate-500">
                  {notifPermission === 'denied'
                    ? 'Blocked in browser/app settings — allow notifications to receive daily invites.'
                    : prefs.reminderEnabled && notifPermission === 'granted'
                      ? `Daily encouraging reminder set for ${prefs.reminderTime || '07:00'} (local, free).`
                      : 'Receive a warm daily invitation to pray, read Scripture, and grow in Righteous Living.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="time"
                value={prefs.reminderTime}
                onChange={(e) => onUpdatePrefs({ reminderTime: e.target.value })}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs tabular-nums"
              />
              <input
                type="checkbox"
                checked={prefs.reminderEnabled}
                onChange={(e) => void requestNotificationPermission(e.target.checked)}
                className="h-5 w-5 rounded accent-[var(--accent)]"
                aria-label="Enable daily prayer reminder"
              />
            </div>
          </div>
          {notifPermission !== 'unsupported' && (
            <div className="flex items-center justify-between gap-3 pl-6">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Status:{' '}
                <strong
                  className={
                    notifPermission === 'granted'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : notifPermission === 'denied'
                        ? 'text-rose-600 dark:text-rose-400'
                        : ''
                  }
                >
                  {notifPermission === 'granted'
                    ? 'Allowed'
                    : notifPermission === 'denied'
                      ? 'Blocked'
                      : 'Not enabled yet'}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => void handleSendTestNotification()}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors"
              >
                <Bell className="h-3 w-3 text-[var(--accent)]" />
                Send Test Notification
              </button>
            </div>
          )}
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="text-sm font-medium">Desktop Mode by Default (In-App Browser)</p>
              <p className="text-xs text-slate-500">Always open websites like GRN &amp; Digital Bible Society as full desktop pages</p>
            </div>
            <input
              type="checkbox"
              checked={prefs.browserDesktopMode !== false}
              onChange={(e) => onUpdatePrefs({ browserDesktopMode: e.target.checked })}
              className="h-5 w-5 rounded accent-[var(--accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="text-sm font-medium">Keep Screen Awake</p>
              <p className="text-xs text-slate-500">Prevents screen lock while reading, praying, or playing media</p>
            </div>
            <input
              type="checkbox"
              checked={Boolean(prefs.keepScreenAwake)}
              onChange={(e) => onUpdatePrefs({ keepScreenAwake: e.target.checked })}
              className="h-5 w-5 rounded accent-[var(--accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="text-sm font-medium">Game Card Sound Effects</p>
              <p className="text-xs text-slate-500">Subtle card flip clicks inside Matatu (no background music)</p>
            </div>
            <input
              type="checkbox"
              checked={prefs.soundEffects !== false}
              onChange={(e) => onUpdatePrefs({ soundEffects: e.target.checked })}
              className="h-5 w-5 rounded accent-[var(--accent)]"
            />
          </label>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                onUpdatePrefs({
                  colorTheme: DEFAULT_PREFS.colorTheme,
                  appearanceMode: DEFAULT_PREFS.appearanceMode,
                  animationsEnabled: DEFAULT_PREFS.animationsEnabled,
                  fontFamily: DEFAULT_PREFS.fontFamily,
                  fontSize: DEFAULT_PREFS.fontSize,
                  uiLanguage: 'en',
                  uiFont: 'dm-sans',
                  browserDesktopMode: true,
                  keepScreenAwake: false,
                  soundEffects: true,
                });
                onNotice?.('UI preferences reset to defaults.');
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-4 py-2 text-xs font-medium transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset UI Settings to Default
            </button>
          </div>
        </div>
      </section>

      {/* Optional Backend Media Server URL for standalone Android APK */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-3">
        <div className="flex items-center gap-2.5">
          <Server className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="font-display text-base font-semibold">Remote Media Server (Optional)</h2>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Leave empty when using the web app. If running inside the standalone Android APK, you can optionally paste your deployed backend URL so uploaded MP3/MP4/PDF files stream directly from it.
        </p>
        <input
          type="url"
          value={prefs.backendBaseUrl || ''}
          onChange={(e) => onUpdatePrefs({ backendBaseUrl: e.target.value.trim() })}
          placeholder="https://your-live-server.run.app"
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
        />
      </section>

      {/* Offline Storage Management */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold">Offline Downloads Storage</h2>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {offlineCount} {offlineCount === 1 ? 'session' : 'sessions'} saved offline
            {offlineBytes > 0 ? ` · ${formatBytes(offlineBytes)}` : ''}
          </p>
        </div>
        <button
          onClick={() => void onClearOffline()}
          disabled={offlineCount === 0}
          className="inline-flex items-center gap-1.5 rounded-full bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 px-4 py-2 text-xs font-medium disabled:opacity-40 hover:opacity-90 transition-opacity self-start sm:self-center"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear Offline Cache
        </button>
      </section>

      {/* About & Vision */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex items-center gap-4">
        <img
          src={CREATOR_PROFILE.primaryPortrait}
          alt={CREATOR_PROFILE.name}
          referrerPolicy="no-referrer"
          className="h-16 w-16 rounded-2xl object-cover object-top shrink-0 bg-slate-100 dark:bg-slate-800"
        />
        <div className="min-w-0">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {CREATOR_PROFILE.handle} · {CREATOR_PROFILE.motivation}
          </p>
          <h2 className="font-display text-base font-semibold truncate">
            {CREATOR_PROFILE.name}
          </h2>
          <p className="mt-0.5 font-reading-serif text-sm italic text-[var(--accent)]">
            &ldquo;{CREATOR_PROFILE.affirmation}&rdquo;
          </p>
        </div>
      </section>
    </div>
  );
}
