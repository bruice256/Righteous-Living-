import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  X,
  Infinity as InfinityIcon,
  Globe,
  Copy,
  Check,
  Sparkles,
  ExternalLink,
  HardDrive,
  CloudUpload,
} from 'lucide-react';
import { resolveMediaLink } from '../lib/mediaLinkResolver';

interface FreeUploadGuideModalProps {
  open: boolean;
  onClose: () => void;
  onOpenBrowser?: (url: string, title?: string) => void;
  onNotice?: (msg: string) => void;
}

const FREE_HOSTS = [
  {
    name: 'Internet Archive (Best & Truly Unlimited)',
    limit: 'Unlimited free storage & bandwidth forever',
    bestFor: 'Sermons, MP3 audio, MP4 video, PDF books, archives',
    steps: [
      'Create a free account on archive.org',
      'Tap Upload → choose any MP3, MP4, PDF, or zip file',
      'Publish the item, open "SHOW ALL FILES", and copy the direct /download/... link',
      'Paste that HTTPS link in Studio → plays directly in Righteous Living with zero Firebase quota!',
    ],
    url: 'https://archive.org/upload',
    badge: 'RECOMMENDED',
  },
  {
    name: 'GitHub Releases (Huge Files)',
    limit: 'Free unlimited public releases · up to 2 GB per file',
    bestFor: 'Large MP3 albums, video teachings, APK updates, PDFs',
    steps: [
      'Create a free public repository on github.com',
      'Open Releases → Draft a new release → attach your audio, video, or PDF',
      'Publish and copy the direct download URL of the attached file',
      'Paste directly in Studio — fast global CDN, zero Firebase quota used.',
    ],
    url: 'https://github.com/new',
    badge: '2 GB / FILE',
  },
  {
    name: 'Hugging Face Datasets',
    limit: 'Very generous free public dataset storage',
    bestFor: 'Audio libraries, worship tracks, multi-file PDF collections',
    steps: [
      'Create a free account on huggingface.co',
      'Create a public Dataset → upload MP3/MP4/PDF files',
      'Copy the "Resolve / Download" direct HTTPS link',
      'Paste in Studio for clean in-app streaming.',
    ],
    url: 'https://huggingface.co/new-dataset',
    badge: 'FAST CDN',
  },
  {
    name: 'Cloudflare R2 (Free Tier)',
    limit: '10 GB free storage · $0 egress fees forever',
    bestFor: 'Private or branded fast direct media links',
    steps: [
      'Create a free Cloudflare account and enable R2',
      'Upload audio/video/PDF to a bucket and turn on Public R2.dev URL',
      'Copy the file’s HTTPS URL and paste it inside Studio.',
    ],
    url: 'https://dash.cloudflare.com/',
    badge: '10 GB FREE',
  },
];

export function FreeUploadGuideModal({
  open,
  onClose,
  onOpenBrowser,
  onNotice,
}: FreeUploadGuideModalProps) {
  const [rawUrl, setRawUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const resolved = useMemo(() => resolveMediaLink(rawUrl), [rawUrl]);

  if (!open) return null;

  const copyDirect = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      onNotice?.('Converted direct link copied! Paste it into Studio.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotice?.('Could not copy automatically — select the URL manually.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#f8f9fc] dark:bg-[#0f1115] text-[#1f1f1f] dark:text-slate-100">
      <header className="flex items-center justify-between gap-3 px-3 sm:px-6 py-3 bg-white dark:bg-[#1a1d24] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-semibold truncate">
              Unlimited Free Hosting (No Firebase Quota)
            </h2>
            <p className="text-[11px] text-slate-500 truncate">
              Upload unlimited MP3, MP4, and PDF files for $0 &amp; convert links to direct playable streams
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-5 w-5" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-4xl mx-auto space-y-5">
          {/* Why this solves quota forever */}
          <section className="rounded-3xl bg-gradient-to-br from-[var(--accent-soft)] to-white dark:to-[#1a1d24] border border-[var(--accent)]/25 p-5 space-y-2">
            <div className="flex items-center gap-2">
              <InfinityIcon className="h-5 w-5 text-[var(--accent)]" />
              <h3 className="font-display text-base font-semibold">
                Upload Unlimited Files Without Paying a Cent
              </h3>
            </div>
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              Your existing Studio upload flow stays <strong>100% untouched</strong>. To bypass Firebase’s storage limits completely, store heavy audio, video, or PDF files on a free unlimited host below, copy the HTTPS link (or convert a Google Drive / Dropbox / GitHub / YouTube link right here), and paste it into Studio. Storing one HTTPS link costs less than <strong>1 KB</strong> in Firestore — practically unlimited for life!
            </p>
          </section>

          {/* Direct Link Converter & Tester */}
          <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="font-display text-sm font-semibold">
                Direct Playable Link Converter &amp; Tester
              </h3>
            </div>
            <input
              type="url"
              value={rawUrl}
              onChange={(e) => setRawUrl(e.target.value)}
              placeholder="Paste Google Drive, Dropbox, GitHub, YouTube, Vimeo, SoundCloud, or Archive.org link…"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0f1115] px-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
            />
            {rawUrl.trim() && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0f1115] p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--accent)]">
                    Provider: {resolved.provider} · Mode: {resolved.mode.toUpperCase()}
                    {resolved.inferredMediaType ? ` · ${resolved.inferredMediaType}` : ''}
                  </span>
                  {resolved.converted && (
                    <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 text-[10px] font-semibold">
                      Converted
                    </span>
                  )}
                </div>
                <p className="font-mono text-[11px] break-all text-slate-700 dark:text-slate-200">
                  {resolved.embedUrl || resolved.url}
                </p>
                {resolved.note && <p className="text-slate-500 leading-relaxed">{resolved.note}</p>}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void copyDirect(resolved.url || resolved.originalUrl)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] px-3.5 py-1.5 text-xs font-medium"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied!' : 'Copy Ready Link'}
                  </button>
                  {onOpenBrowser && (
                    <button
                      type="button"
                      onClick={() => onOpenBrowser(resolved.url || rawUrl, resolved.provider)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-200 dark:bg-slate-800 px-3.5 py-1.5 text-xs font-medium"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      Test in Desktop Browser
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Free Hosts Directory */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {FREE_HOSTS.map((host) => (
              <section
                key={host.name}
                className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CloudUpload className="h-4 w-4 text-[var(--accent)] shrink-0" />
                      <h4 className="font-display text-sm font-semibold">{host.name}</h4>
                    </div>
                    <span className="shrink-0 rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-2 py-0.5 text-[10px] font-semibold">
                      {host.badge}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {host.limit}
                  </p>
                  <p className="text-xs text-slate-500">
                    <HardDrive className="inline h-3 w-3 mr-1" />
                    Best for: {host.bestFor}
                  </p>
                  <ol className="list-decimal pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {host.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenBrowser?.(host.url, host.name)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-soft-fg)] px-4 py-2 text-xs font-medium transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open in In-App Desktop Browser
                </button>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
