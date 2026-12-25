import { useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Library,
  Radio,
  RefreshCw,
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

// Official Digital Bible Society web platforms that permit direct in-app embedding
// (dbs.org homepage itself sends X-Frame-Options: SAMEORIGIN and blocks inner frames).
const DBS_SHORTCUTS = [
  { label: 'Find a Bible', url: 'https://find.bible/' },
  { label: 'Bibles', url: 'https://find.bible/bibles/' },
  { label: 'Languages', url: 'https://find.bible/languages/' },
  { label: 'InScript Reader', url: 'https://inscript.org/' },
];

export function ResourcesHubView({ initialPartner = 'grn', onBack }: ResourcesHubViewProps) {
  const [partner, setPartner] = useState<'grn' | 'dbs'>(initialPartner);

  const [grnUrl, setGrnUrl] = useState(GRN_SHORTCUTS[0].url);
  const [grnKey, setGrnKey] = useState(0);
  const [grnLoading, setGrnLoading] = useState(true);

  const [dbsUrl, setDbsUrl] = useState(DBS_SHORTCUTS[0].url);
  const [dbsKey, setDbsKey] = useState(0);
  const [dbsLoading, setDbsLoading] = useState(true);

  const isGrn = partner === 'grn';
  const shortcuts = isGrn ? GRN_SHORTCUTS : DBS_SHORTCUTS;
  const activeUrl = isGrn ? grnUrl : dbsUrl;
  const activeKey = isGrn ? grnKey : dbsKey;
  const isLoading = isGrn ? grnLoading : dbsLoading;

  const navigate = (url: string) => {
    if (isGrn) {
      setGrnUrl(url);
      setGrnLoading(true);
      setGrnKey((k) => k + 1);
    } else {
      setDbsUrl(url);
      setDbsLoading(true);
      setDbsKey((k) => k + 1);
    }
  };

  const reload = () => {
    if (isGrn) {
      setGrnLoading(true);
      setGrnKey((k) => k + 1);
    } else {
      setDbsLoading(true);
      setDbsKey((k) => k + 1);
    }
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
              Both Global Recordings Network and Digital Bible Society open directly inside Righteous Living.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-xl w-fit shrink-0">
          <button
            type="button"
            onClick={() => setPartner('grn')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              isGrn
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
              !isGrn
                ? 'bg-white dark:bg-[#1c212b] text-[#1f1f1f] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#1f1f1f] dark:hover:text-white'
            }`}
          >
            <Library className="h-3.5 w-3.5" />
            Digital Bible Society
          </button>
        </div>
      </div>

      {/* Embedded In-App Browser (shared shell for GRN & DBS) */}
      <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 overflow-hidden shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#15181e]">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {shortcuts.map((sc) => (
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
              aria-label={isGrn ? 'Reload GRN' : 'Reload Digital Bible Society'}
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

        <div className="relative h-[70vh] min-h-[480px] w-full bg-white dark:bg-[#111318]">
          {isLoading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#f8fafd] dark:bg-[#111318] z-10 pointer-events-none">
              {isGrn ? (
                <Radio className="h-6 w-6 text-[var(--accent)] animate-pulse" />
              ) : (
                <Library className="h-6 w-6 text-[var(--accent)] animate-pulse" />
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isGrn
                  ? 'Loading Global Recordings Network inside Righteous Living...'
                  : 'Loading Digital Bible Society inside Righteous Living...'}
              </p>
            </div>
          )}
          <iframe
            key={`${partner}_${activeKey}`}
            src={activeUrl}
            title={isGrn ? 'Global Recordings Network' : 'Digital Bible Society'}
            onLoad={() => (isGrn ? setGrnLoading(false) : setDbsLoading(false))}
            className="w-full h-full border-0"
            allow="autoplay; fullscreen; clipboard-read; clipboard-write"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200/80 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>
            {isGrn
              ? 'Global Recordings Network · In-app library (requires internet)'
              : 'Digital Bible Society (find.bible & inscript.org) · Official embeddable libraries inside the app'}
          </span>
          <span className="truncate">
            Owner can also add direct DBS MP3 links under Bible → Audio Links.
          </span>
        </div>
      </section>
    </div>
  );
}
