import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ExternalLink,
  Headphones,
  Home,
  Library,
  Lock,
  Monitor,
  Radio,
  RefreshCw,
  Smartphone,
} from 'lucide-react';

export type ResourcePartner = 'grn' | 'dbs' | 'biblecom' | 'prayasyougo';

interface PartnerConfig {
  id: ResourcePartner;
  label: string;
  shortLabel: string;
  homeUrl: string;
  subtitle: string;
  Icon: typeof Radio;
  shortcuts: { label: string; url: string }[];
}

export const RESOURCE_PARTNERS: Record<ResourcePartner, PartnerConfig> = {
  grn: {
    id: 'grn',
    label: 'Global Recordings Network',
    shortLabel: 'Global Recordings',
    homeUrl: 'https://globalrecordings.net/en',
    subtitle: 'Global Recordings Network · Fits screen vertically inside Righteous Living',
    Icon: Radio,
    shortcuts: [
      { label: 'Home', url: 'https://globalrecordings.net/en' },
      { label: 'Languages', url: 'https://globalrecordings.net/en/languages' },
      { label: '5fish Audio', url: 'https://globalrecordings.net/en/5fish' },
      { label: 'Programs', url: 'https://globalrecordings.net/en/program' },
    ],
  },
  dbs: {
    id: 'dbs',
    label: 'Digital Bible Society',
    shortLabel: 'Digital Bible Society',
    homeUrl: 'https://find.bible/',
    subtitle: 'Digital Bible Society (find.bible & inscript.org) · dbs.org blocks embedded frames',
    Icon: Library,
    shortcuts: [
      { label: 'Find a Bible', url: 'https://find.bible/' },
      { label: 'Bibles', url: 'https://find.bible/bibles/' },
      { label: 'Languages', url: 'https://find.bible/languages/' },
      { label: 'InScript Reader', url: 'https://inscript.org/' },
    ],
  },
  biblecom: {
    id: 'biblecom',
    label: 'Bible.com',
    shortLabel: 'Bible.com',
    homeUrl: 'https://www.bible.com/',
    subtitle: 'Bible.com (YouVersion) · Reads directly inside Righteous Living',
    Icon: BookOpen,
    shortcuts: [
      { label: 'Home', url: 'https://www.bible.com/' },
      { label: 'Read Bible', url: 'https://www.bible.com/bible' },
      { label: 'Plans', url: 'https://www.bible.com/reading-plans' },
      { label: 'Audio Bibles', url: 'https://www.bible.com/audio-bible' },
    ],
  },
  prayasyougo: {
    id: 'prayasyougo',
    label: 'Pray as You Go',
    shortLabel: 'Pray as You Go',
    homeUrl: 'https://prayasyougo.org/',
    subtitle: 'Pray as You Go · Daily audio prayer directly inside Righteous Living',
    Icon: Headphones,
    shortcuts: [
      { label: 'Today', url: 'https://prayasyougo.org/' },
      { label: 'Sessions', url: 'https://prayasyougo.org/prayer-session' },
      { label: 'Retreats', url: 'https://prayasyougo.org/retreats' },
      { label: 'Explore', url: 'https://prayasyougo.org/explore' },
    ],
  },
};

const PARTNER_ORDER: ResourcePartner[] = ['grn', 'dbs', 'biblecom', 'prayasyougo'];

interface HistoryState {
  stack: string[];
  index: number;
}

interface ResourcesHubViewProps {
  initialPartner?: ResourcePartner;
  visiblePartners?: ResourcePartner[];
  onBack?: () => void;
}

function getDisplayHost(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    const cleanPath = u.pathname === '/' ? '' : u.pathname;
    return `${u.hostname.replace(/^www\./i, '')}${cleanPath}`;
  } catch {
    return urlStr;
  }
}

export function ResourcesHubView({
  initialPartner = 'grn',
  visiblePartners,
  onBack,
}: ResourcesHubViewProps) {
  const [partner, setPartner] = useState<ResourcePartner>(initialPartner);
  const [historyMap, setHistoryMap] = useState<Record<ResourcePartner, HistoryState>>({
    grn: { stack: [RESOURCE_PARTNERS.grn.homeUrl], index: 0 },
    dbs: { stack: [RESOURCE_PARTNERS.dbs.homeUrl], index: 0 },
    biblecom: { stack: [RESOURCE_PARTNERS.biblecom.homeUrl], index: 0 },
    prayasyougo: { stack: [RESOURCE_PARTNERS.prayasyougo.homeUrl], index: 0 },
  });
  const [keys, setKeys] = useState<Record<ResourcePartner, number>>({
    grn: 0,
    dbs: 0,
    biblecom: 0,
    prayasyougo: 0,
  });
  const [loadingMap, setLoadingMap] = useState<Record<ResourcePartner, boolean>>({
    grn: true,
    dbs: true,
    biblecom: true,
    prayasyougo: true,
  });
  // Desktop-fit mode scales a desktop-proportioned layout cleanly inside the phone width with vertical scrolling only
  const [desktopFit, setDesktopFit] = useState(true);

  useEffect(() => {
    setPartner(initialPartner);
  }, [initialPartner]);

  const tabList = visiblePartners && visiblePartners.length > 0 ? visiblePartners : PARTNER_ORDER;
  const cfg = RESOURCE_PARTNERS[partner];
  const PartnerIcon = cfg.Icon;
  const activeHist = historyMap[partner];
  const activeUrl = activeHist.stack[activeHist.index] || cfg.homeUrl;
  const activeKey = keys[partner];
  const isLoading = loadingMap[partner];
  const canGoBack = activeHist.index > 0;
  const canGoForward = activeHist.index < activeHist.stack.length - 1;

  const displayAddress = useMemo(() => getDisplayHost(activeUrl), [activeUrl]);

  const navigate = (url: string) => {
    setHistoryMap((prev) => {
      const current = prev[partner];
      if (current.stack[current.index] === url) return prev;
      const nextStack = [...current.stack.slice(0, current.index + 1), url].slice(-20);
      return {
        ...prev,
        [partner]: { stack: nextStack, index: nextStack.length - 1 },
      };
    });
    setLoadingMap((prev) => ({ ...prev, [partner]: true }));
    setKeys((prev) => ({ ...prev, [partner]: prev[partner] + 1 }));
  };

  const goBack = () => {
    if (!canGoBack) return;
    setHistoryMap((prev) => ({
      ...prev,
      [partner]: { ...prev[partner], index: Math.max(0, prev[partner].index - 1) },
    }));
    setLoadingMap((prev) => ({ ...prev, [partner]: true }));
    setKeys((prev) => ({ ...prev, [partner]: prev[partner] + 1 }));
  };

  const goForward = () => {
    if (!canGoForward) return;
    setHistoryMap((prev) => ({
      ...prev,
      [partner]: {
        ...prev[partner],
        index: Math.min(prev[partner].stack.length - 1, prev[partner].index + 1),
      },
    }));
    setLoadingMap((prev) => ({ ...prev, [partner]: true }));
    setKeys((prev) => ({ ...prev, [partner]: prev[partner] + 1 }));
  };

  const goHome = () => navigate(cfg.homeUrl);

  const reload = () => {
    setLoadingMap((prev) => ({ ...prev, [partner]: true }));
    setKeys((prev) => ({ ...prev, [partner]: prev[partner] + 1 }));
  };

  return (
    <div className="space-y-3 pb-16">
      {/* Compact Header & Partner Tabs */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2.5">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0"
              aria-label="Back to Today"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-lg sm:text-xl font-semibold tracking-tight truncate">
              {cfg.label}
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {cfg.subtitle}
            </p>
          </div>
        </div>

        {tabList.length > 1 && (
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-xl overflow-x-auto no-scrollbar w-full">
            {tabList.map((id) => {
              const p = RESOURCE_PARTNERS[id];
              const Icon = p.Icon;
              const active = partner === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPartner(id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-[#1c212b] text-[#1f1f1f] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#1f1f1f] dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {p.shortLabel}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Browser Frame Shell */}
      <section className="rounded-2xl sm:rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 overflow-hidden shadow-sm flex flex-col">
        {/* Quick section shortcuts */}
        <div className="flex items-center gap-1.5 px-3 py-2 border-b border-slate-200/70 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#15181e] overflow-x-auto no-scrollbar">
          {cfg.shortcuts.map((sc) => (
            <button
              key={sc.url}
              type="button"
              onClick={() => navigate(sc.url)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                activeUrl === sc.url
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
            >
              {sc.label}
            </button>
          ))}
        </div>

        {/* Viewport Container (no horizontal overflow on phone — vertical scroll only) */}
        <div className="relative h-[66vh] min-h-[460px] w-full overflow-hidden bg-white dark:bg-[#111318]">
          {isLoading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#f8fafd] dark:bg-[#111318] z-10 pointer-events-none">
              <PartnerIcon className="h-6 w-6 text-[var(--accent)] animate-pulse" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Loading {cfg.shortLabel}…
              </p>
            </div>
          )}
          <div className="w-full h-full overflow-hidden">
            <iframe
              key={`${partner}_${activeKey}_${desktopFit ? 'fit' : 'mob'}`}
              src={activeUrl}
              title={cfg.label}
              onLoad={() => setLoadingMap((prev) => ({ ...prev, [partner]: false }))}
              className={
                desktopFit
                  ? 'border-0 origin-top-left w-[150%] h-[150%] scale-[0.6667] sm:w-full sm:h-full sm:scale-100'
                  : 'w-full h-full border-0'
              }
              allow="autoplay; fullscreen; clipboard-read; clipboard-write"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>
        </div>

        {/* Bottom Browser Navigation Bar (familiar phone browser feel) */}
        <div className="flex items-center gap-1.5 px-2.5 py-2 border-t border-slate-200/80 dark:border-slate-800/80 bg-[#f1f3f4] dark:bg-[#181b22]">
          <button
            type="button"
            onClick={goHome}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-700/70 text-slate-700 dark:text-slate-200 shrink-0"
            title="Home"
            aria-label="Home"
          >
            <Home className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={goBack}
            disabled={!canGoBack}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-700/70 text-slate-700 dark:text-slate-200 disabled:opacity-35 shrink-0"
            title="Back"
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={goForward}
            disabled={!canGoForward}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-700/70 text-slate-700 dark:text-slate-200 disabled:opacity-35 shrink-0"
            title="Forward"
            aria-label="Forward"
          >
            <ArrowRight className="h-4 w-4" />
          </button>

          {/* Address pill */}
          <div className="flex-1 min-w-0 flex items-center gap-1.5 rounded-full bg-white dark:bg-[#232730] border border-slate-200/80 dark:border-slate-700/70 px-3 py-1.5 text-[11px] text-slate-700 dark:text-slate-200">
            <Lock className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate font-medium">{displayAddress}</span>
          </div>

          <button
            type="button"
            onClick={() => setDesktopFit((prev) => !prev)}
            className={`flex h-8 px-2 items-center justify-center gap-1 rounded-full text-[10px] font-semibold shrink-0 transition-colors ${
              desktopFit
                ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                : 'hover:bg-slate-200/80 dark:hover:bg-slate-700/70 text-slate-600 dark:text-slate-300'
            }`}
            title={desktopFit ? 'Switch to Mobile Fit' : 'Switch to Desktop Fit'}
            aria-label={desktopFit ? 'Desktop fit active' : 'Mobile fit active'}
          >
            {desktopFit ? <Monitor className="h-3.5 w-3.5" /> : <Smartphone className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={reload}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-700/70 text-slate-700 dark:text-slate-200 shrink-0"
            title="Reload"
            aria-label="Reload page"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>

          <a
            href={activeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-700/70 text-[var(--accent)] shrink-0"
            title="Open in external browser"
            aria-label="Open in external browser"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </section>

      <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1 leading-relaxed">
        Desktop Fit scales sites smoothly to fit your phone width with vertical scrolling only. For full browser user-agent switching or sites that restrict embedding (like dbs.org), tap the external browser icon.
      </p>
    </div>
  );
}
