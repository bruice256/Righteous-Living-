import {
  Download,
  Smartphone,
  Sun,
  Moon,
  Monitor,
  Trash2,
  LogOut,
  Check,
  Bell,
  Volume2,
  Type,
  Sparkles,
  Server,
  Loader2,
} from 'lucide-react';
import type {
  AmbientPreset,
  AppSettings,
  AppearanceMode,
  ColorTheme,
  FontSize,
  UserPreferences,
} from '../types';
import { AMBIENT_PRESETS, COLOR_THEMES, CREATOR_PROFILE, formatBytes } from '../types';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AuthPanel } from './AuthPanel';
import { getDailyReminderMessage, showDailyNotification } from '../lib/dailyReminder';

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
}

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
}: SettingsViewProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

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
        return;
      }
      if (result === 'denied') {
        onUpdatePrefs({ reminderEnabled: false });
        onNotice?.('Notifications are blocked in your browser/app settings.');
        return;
      }
    }
    onUpdatePrefs({ reminderEnabled: enable });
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

  const downloadKitHref = `/api/export-android-kit?appName=${encodeURIComponent(appSettings.appName && appSettings.appName !== 'Selah' ? appSettings.appName : 'Righteous Living')}&packageId=com.selah.dailyprayer`;

  return (
    <div className="max-w-3xl space-y-6 pb-20">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Personalize colors, animations, reading typography, audio defaults, offline storage, and Android APK packaging.
        </p>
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
            {!isSignedIn && (
              <AuthPanel
                onGoogleSignIn={onSignIn}
                compact
              />
            )}
          </>
        )}
      </section>

      {/* Offline-First Native Android APK Kit */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Smartphone className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="font-display text-base font-semibold">Standalone Offline Android APK</h2>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Download the updated <strong>offline-first APK Project Kit (.zip)</strong> — it bundles the entire <strong>{appSettings.appName}</strong> interface, images, icons, ambient soundscapes, Daily Examen, and all 8 built-in synced template sessions <strong>directly inside the Android app</strong>. It opens instantaneously with zero internet and <strong>never shows “Webpage not available”</strong>. Online uploads sync automatically whenever connected.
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

      {/* Google Material You Color Themes & Appearance (6 palettes) */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Sparkles className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="font-display text-base font-semibold">Theme & Motion</h2>
        </div>

        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">Color Palette (6 Google Material You themes)</p>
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
          <h2 className="font-display text-base font-semibold">Reading & Sync Playback</h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium">Scripture & Text Font</p>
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

      {/* Audio Ambience & Daily Reminder */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Volume2 className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="font-display text-base font-semibold">Ambient Sound & Reminders</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1.5">Default Soundscape</label>
            <select
              value={prefs.ambientPreset}
              onChange={(e) => onUpdatePrefs({ ambientPreset: e.target.value as AmbientPreset })}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm"
            >
              {AMBIENT_PRESETS.map((p) => (
                <option key={p.id} value={p.id} className="bg-white dark:bg-[#1a1d24]">
                  {p.label} — {p.description}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1.5 tabular-nums">
              Background Volume ({Math.round(prefs.ambientVolume * 100)}%)
            </label>
            <div className="pt-2.5">
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={prefs.ambientVolume}
                onChange={(e) => onUpdatePrefs({ ambientVolume: Number(e.target.value) })}
                className="md-slider w-full"
              />
            </div>
          </div>
        </div>

        <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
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
                <strong className={notifPermission === 'granted' ? 'text-emerald-600 dark:text-emerald-400' : notifPermission === 'denied' ? 'text-rose-600 dark:text-rose-400' : ''}>
                  {notifPermission === 'granted' ? 'Allowed' : notifPermission === 'denied' ? 'Blocked' : 'Not enabled yet'}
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
