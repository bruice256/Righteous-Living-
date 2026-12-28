import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ExternalLink,
  Headphones,
  Library,
  Radio,
  RefreshCw,
} from 'lucide-react';

export type ResourcePartner = 'grn' | 'dbs' | 'biblecom' | 'prayasyougo';

interface PartnerConfig {
  id: ResourcePartner;
  label: string;
  shortLabel: string;
  subtitle: string;
  Icon: typeof Radio;
  shortcuts: { label: string; url: string }[];
}

export const RESOURCE_PARTNERS: Record<ResourcePartner, PartnerConfig> = {
  grn: {
    id: 'grn',
    label: 'Global Recordings Network',
    shortLabel: 'Global Recordings',
    subtitle: 'Global Recordings Network · In-app library (requires internet)',
    Icon: Radio,
    shortcuts: [
      { label: 'GRN Home', url: 'https://globalrecordings.net/en' },
      { label: 'Languages', url: 'https://globalrecordings.net/en/languages' },
      { label: '5fish Audio', url: 'https://globalrecordings.net/en/5fish' },
      { label: 'Programs', url: 'https://globalrecordings.net/en/program' },
    ],
  },
  dbs: {
    id: 'dbs',
    label: 'Digital Bible Society',
    shortLabel: 'Digital Bible Society',
    subtitle: 'Digital Bible Society (find.bible & inscript.org) · Official embeddable libraries inside the app',
    Icon: Library,
    // dbs.org homepage sends X-Frame-Options: SAMEORIGIN and blocks inner frames.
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
    subtitle: 'Bible.com (YouVersion) · Reads directly inside Righteous Living',
    Icon: BookOpen,
    shortcuts: [
      { label: 'Home', url: 'https://www.bible.com/' },
      { label: 'Read Bible', url: 'https://www.bible.com/bible' },
      { label: 'Reading Plans', url: 'https://www.bible.com/reading-plans' },
      { label: 'Audio Bibles', url: 'https://www.bible.com/audio-bible' },
    ],
  },
  prayasyougo: {
    id: 'prayasyougo',
    label: 'Pray as You Go',
    shortLabel: 'Pray as You Go',
    subtitle: 'Pray as You Go · Daily audio prayer directly inside Righteous Living',
    Icon: Headphones,
    shortcuts: [
      { label: 'Today', url: 'https://prayasyougo.org/' },
      { label: 'Prayer Sessions', url: 'https://prayasyougo.org/prayer-session' },
      { label: 'Retreats', url: 'https://prayasyougo.org/retreats' },
      { label: 'Explore', url: 'https://prayasyougo.org/explore' },
    ],
  },
};

const PARTNER_ORDER: ResourcePartner[] = ['grn', 'dbs', 'biblecom', 'prayasyougo'];

interface ResourcesHubViewProps {
  initialPartner?: ResourcePartner;
  visiblePartners?: ResourcePartner[];
  onBack?: () => void;
}

export function ResourcesHubView({
  initialPartner = 'grn',
  visiblePartners,
  onBack,
}: ResourcesHubViewProps) {
  const [partner, setPartner] = useState<ResourcePartner>(initialPartner);
  const [urls, setUrls] = useState<Record<ResourcePartner, string>>({
    grn: RESOURCE_PARTNERS.grn.shortcuts[0].url,
    dbs: RESOURCE_PARTNERS.dbs.shortcuts[0].url,
    biblecom: RESOURCE_PARTNERS.biblecom.shortcuts[0].url,
    prayasyougo: RESOURCE_PARTNERS.prayasyougo.shortcuts[0].url,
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

  useEffect(() => {
    setPartner(initialPartner);
  }, [initialPartner]);

  const tabList = visiblePartners && visiblePartners.length > 0 ? visiblePartners : PARTNER_ORDER;
  const cfg = RESOURCE_PARTNERS[partner];
  const PartnerIcon = cfg.Icon;
  const activeUrl = urls[partner];
  const activeKey = keys[partner];
  const isLoading = loadingMap[partner];

  const navigate = (url: string) => {
    setUrls((prev) => ({ ...prev, [partner]: url }));
    setLoadingMap((prev) => ({ ...prev, [partner]: true }));
    setKeys((prev) => ({ ...prev, [partner]: prev[partner] + 1 }));
  };

  const reload = () => {
    setLoadingMap((prev) => ({ ...prev, [partner]: true }));
    setKeys((prev) => ({ ...prev, [partner]: prev[partner] + 1 }));
  };

  return (
    <div className="space-y-5 pb-16">
      {/* Header */}
      <div className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="mt-0.5 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0"
              aria-label="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-semibold tracking-tight">
              Audio &amp; Scripture Partners
            </h1>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Explore trusted daily prayer, audio &amp; Bible websites right inside Righteous Living.
            </p>
          </div>
        </div>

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
      </div>

      {/* Embedded In-App View */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 overflow-hidden shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#15181e]">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {cfg.shortcuts.map((sc) => (
              <button
                key={sc.url}
                type="button"
                onClick={() => navigate(sc.url)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  activeUrl === sc.url
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={reload}
              className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
              title="Reload page"
              aria-label={`Reload ${cfg.label}`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <a
              href={activeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors whitespace-nowrap"
            >
              Browser
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        <div className="relative h-[70vh] min-h-[460px] w-full bg-white dark:bg-[#111318]">
          {isLoading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#f8fafd] dark:bg-[#111318] z-10 pointer-events-none">
              <PartnerIcon className="h-6 w-6 text-[var(--accent)] animate-pulse" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Loading {cfg.label} inside Righteous Living...
              </p>
            </div>
          )}
          <iframe
            key={`${partner}_${activeKey}`}
            src={activeUrl}
            title={cfg.label}
            onLoad={() => setLoadingMap((prev) => ({ ...prev, [partner]: false }))}
            className="w-full h-full border-0"
            allow="autoplay; fullscreen; clipboard-read; clipboard-write"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200/80 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>{cfg.subtitle}</span>
          {(partner === 'grn' || partner === 'dbs') && (
            <span className="truncate">
              Owner can also add direct DBS MP3 links under Bible → Audio Links.
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
