import { useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Globe,
  Headphones,
  RefreshCw,
  BookOpen,
  Radio,
  Library,
  ShieldAlert,
} from 'lucide-react';

interface ResourcesHubViewProps {
  initialPartner?: 'grn' | 'dbs';
  onBack?: () => void;
}

const GRN_SHORTCUTS = [
  { label: 'GRN Home', url: 'https://globalrecordings.net/en' },
  { label: 'Languages', url: 'https://globalrecordings.net/en/languages' },
  { label: '5fish Audio', url: 'https://globalrecordings.net/en/5fish' },
  { label: 'Programs', url: 'https://globalrecordings.net/en/program' },
];

const DBS_LINKS = [
  {
    title: 'Digital Bible Society Home',
    subtitle: 'Free Scripture libraries, audio Bibles, and ministry tools',
    url: 'https://dbs.org/',
    Icon: Library,
  },
  {
    title: 'Audio Bibles & Downloads',
    subtitle: 'Browse Scripture recordings across hundreds of languages',
    url: 'https://dbs.org/resources/',
    Icon: Headphones,
  },
  {
    title: 'Bible Treasures Online',
    subtitle: 'Explore multilingual Scripture treasures and study resources',
    url: 'https://bible.dbs.org/',
    Icon: BookOpen,
  },
  {
    title: 'Global Language Index',
    subtitle: 'Discover Bible text and audio availability by language',
    url: 'https://dbs.org/libraries/',
    Icon: Globe,
  },
];

export function ResourcesHubView({ initialPartner = 'grn', onBack }: ResourcesHubViewProps) {
  const [partner, setPartner] = useState<'grn' | 'dbs'>(initialPartner);
  const [grnUrl, setGrnUrl] = useState('https://globalrecordings.net/en');
  const [iframeKey, setIframeKey] = useState(0);
  const [iframeLoading, setIframeLoading] = useState(true);

  const navigateGrn = (url: string) => {
    setGrnUrl(url);
    setIframeLoading(true);
    setIframeKey((k) => k + 1);
  };

  return (
    <div className="space-y-5 pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="mt-0.5 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0"
              aria-label="Back to Bible"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">
              Audio & Scripture Partners
            </h1>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Global Recordings Network opens right inside Selah, alongside Digital Bible Society resources.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-xl w-fit shrink-0">
          <button
            type="button"
            onClick={() => setPartner('grn')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              partner === 'grn'
                ? 'bg-white dark:bg-[#1c212b] text-[#1f1f1f] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#1f1f1f] dark:hover:text-white'
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            Global Recordings
          </button>
          <button
            type="button"
            onClick={() => setPartner('dbs')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              partner === 'dbs'
                ? 'bg-white dark:bg-[#1c212b] text-[#1f1f1f] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#1f1f1f] dark:hover:text-white'
            }`}
          >
            <Library className="h-3.5 w-3.5" />
            Digital Bible Society
          </button>
        </div>
      </div>

      {/* GLOBAL RECORDINGS NETWORK — Embedded In-App Browser */}
      {partner === 'grn' && (
        <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#15181e]">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {GRN_SHORTCUTS.map((sc) => (
                <button
                  key={sc.url}
                  type="button"
                  onClick={() => navigateGrn(sc.url)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    grnUrl === sc.url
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
                onClick={() => {
                  setIframeLoading(true);
                  setIframeKey((k) => k + 1);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
                title="Reload page"
                aria-label="Reload GRN"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${iframeLoading ? 'animate-spin' : ''}`} />
              </button>
              <a
                href={grnUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors whitespace-nowrap"
              >
                Browser
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          <div className="relative h-[68vh] min-h-[460px] w-full bg-white dark:bg-[#111318]">
            {iframeLoading && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#f8fafd] dark:bg-[#111318] z-10 pointer-events-none">
                <Radio className="h-6 w-6 text-[var(--accent)] animate-pulse" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Loading Global Recordings Network inside Selah...
                </p>
              </div>
            )}
            <iframe
              key={iframeKey}
              src={grnUrl}
              title="Global Recordings Network"
              onLoad={() => setIframeLoading(false)}
              className="w-full h-full border-0"
              allow="autoplay; fullscreen"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>

          <div className="px-4 py-2.5 border-t border-slate-200/80 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span>Global Recordings Network · Requires an internet connection</span>
            <span className="truncate">If a page does not load here, tap &ldquo;Browser&rdquo; above.</span>
          </div>
        </section>
      )}

      {/* DIGITAL BIBLE SOCIETY — Honest Portal Card (dbs.org blocks iframes via X-Frame-Options: SAMEORIGIN) */}
      {partner === 'dbs' && (
        <section className="space-y-5">
          <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 p-6 sm:p-8 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 shrink-0">
                <Library className="h-6 w-6" />
              </div>
              <div className="space-y-2 flex-1">
                <h2 className="font-display text-xl font-semibold">
                  Digital Bible Society (dbs.org)
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                  Digital Bible Society distributes free Scripture libraries, multilingual audio Bibles, and discipleship tools. Their website sends a browser security policy (<code className="text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">X-Frame-Options: SAMEORIGIN</code>) that prevents any app from embedding it inside an inner frame — so Selah gives you clean direct links instead of showing a blank broken screen.
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/60 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                You can also paste any authorized direct HTTPS audio MP3 links from Digital Bible Society or other ministries into <strong>Bible → Audio Links</strong> (Owner only) so they stream directly inside Selah’s Bible reader.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
              {DBS_LINKS.map(({ title, subtitle, url, Icon }) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group rounded-2xl border border-slate-200/80 dark:border-slate-800/80 hover:border-[var(--accent)]/60 p-4 flex items-start gap-3.5 transition-colors bg-[#f8fafd]/70 dark:bg-[#14171d]/70"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] shrink-0">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-sm font-semibold flex items-center justify-between gap-2 group-hover:text-[var(--accent)] transition-colors">
                      <span className="truncate">{title}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {subtitle}
                    </p>
                  </div>
                </a>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
