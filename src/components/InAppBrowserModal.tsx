import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  FileText,
  Globe,
  Loader2,
  Lock,
  Play,
  RotateCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { resolveMediaLink } from '../lib/mediaLinkResolver';

interface BrowserRequest {
  url: string;
  title?: string;
}

interface InAppDownloadItem {
  id: string;
  name: string;
  url: string;
  status: 'downloading' | 'ready' | 'error';
  mimeType?: string;
  blobUrl?: string;
  sizeBytes?: number;
  error?: string;
}

type BrowserListener = (req: BrowserRequest | null) => void;
const listeners = new Set<BrowserListener>();

export function isValidBrowserUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeBrowserInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return isValidBrowserUrl(candidate) ? candidate : null;
}

function shouldPreferDirectEmbed(rawUrl: string): boolean {
  const resolved = resolveMediaLink(rawUrl);
  if (resolved.mode === 'embed' && resolved.embedUrl) return true;
  if (/\.pdf(\?|$)/i.test(rawUrl)) return true;
  return false;
}

function canUseServerProxy(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'https:' || (window.location.protocol === 'http:' && !/android/i.test(navigator.userAgent));
}

export function openInAppBrowser(url: string, title?: string): void {
  const safe = normalizeBrowserInput(url);
  if (!safe) return;
  listeners.forEach((fn) => fn({ url: safe, title }));
}

export function closeInAppBrowser(): void {
  listeners.forEach((fn) => fn(null));
}

/**
 * Self-sufficient In-App Browser Host.
 * Keeps ALL link taps, navigation, and downloads (including Global Recordings Network
 * and Digital Bible Society) completely inside the app without opening Chrome.
 */
export function InAppBrowserHost() {
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [pageTitle, setPageTitle] = useState<string | undefined>(undefined);
  const [addressText, setAddressText] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [usePdfViewer, setUsePdfViewer] = useState(false);
  const [proxyMode, setProxyMode] = useState(() => canUseServerProxy());
  const [reloadNonce, setReloadNonce] = useState(0);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [downloads, setDownloads] = useState<InAppDownloadItem[]>([]);
  const [previewDl, setPreviewDl] = useState<InAppDownloadItem | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const currentUrl = historyIdx >= 0 ? history[historyIdx] : null;

  const navigateTo = useCallback((url: string, title?: string) => {
    const safe = normalizeBrowserInput(url);
    if (!safe) return;
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIdx + 1);
      if (sliced[sliced.length - 1] === safe) return sliced;
      return [...sliced, safe];
    });
    setHistoryIdx((prev) => {
      const current = history[prev];
      if (current === safe) return prev;
      return prev + 1;
    });
    setPageTitle(title);
    setAddressText(safe);
    setUsePdfViewer(false);
    setProxyMode(canUseServerProxy() && !shouldPreferDirectEmbed(safe));
    setLoading(true);
    setReloadNonce((n) => n + 1);
  }, [history, historyIdx]);

  const startInAppDownload = useCallback(async (url: string, suggestedName?: string) => {
    const safe = normalizeBrowserInput(url);
    if (!safe) return;
    const cleanName =
      (suggestedName || safe.split('/').pop()?.split('?')[0] || 'download').slice(0, 100);
    const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const entry: InAppDownloadItem = { id, name: cleanName, url: safe, status: 'downloading' };
    setDownloads((prev) => [entry, ...prev]);
    setDownloadsOpen(true);

    try {
      const resolved = resolveMediaLink(safe);
      const fetchTarget = canUseServerProxy()
        ? `/api/media-proxy?url=${encodeURIComponent(resolved.url || safe)}`
        : (resolved.url || safe);
      const resp = await fetch(fetchTarget);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      setDownloads((prev) =>
        prev.map((d) =>
          d.id === id
            ? { ...d, status: 'ready', blobUrl, mimeType: blob.type, sizeBytes: blob.size }
            : d,
        ),
      );
    } catch {
      setDownloads((prev) =>
        prev.map((d) =>
          d.id === id
            ? { ...d, status: 'error', error: 'Could not download inside app. Check connection.' }
            : d,
        ),
      );
    }
  }, []);

  useEffect(() => {
    const handler: BrowserListener = (req) => {
      if (!req) {
        setHistory([]);
        setHistoryIdx(-1);
        setDownloadsOpen(false);
        setPreviewDl(null);
        return;
      }
      setHistory([req.url]);
      setHistoryIdx(0);
      setPageTitle(req.title);
      setAddressText(req.url);
      setLoading(true);
      setCopied(false);
      setUsePdfViewer(false);
      setProxyMode(canUseServerProxy() && !shouldPreferDirectEmbed(req.url));
      setReloadNonce((n) => n + 1);
    };
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
    };
  }, []);

  // Listen for navigation & download messages from the proxied in-app browser frame
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: string; url?: string; filename?: string } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'RL_BROWSER_NAV' && typeof data.url === 'string') {
        navigateTo(data.url);
      } else if (data.type === 'RL_BROWSER_DOWNLOAD' && typeof data.url === 'string') {
        void startInAppDownload(data.url, data.filename);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [navigateTo, startInAppDownload]);

  // Intercept every http(s) anchor click inside the app so links open in-app
  useEffect(() => {
    const onDocumentClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.hasAttribute('download')) return;
      if (anchor.dataset.external === 'true') return;

      const rawHref = anchor.getAttribute('href') || '';
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
        return;
      }
      if (rawHref.startsWith('/api/')) return;

      let resolvedHref = '';
      try {
        resolvedHref = new URL(rawHref, window.location.href).href;
      } catch {
        return;
      }
      if (!isValidBrowserUrl(resolvedHref)) return;

      const sameOrigin = resolvedHref.startsWith(window.location.origin);
      if (sameOrigin && anchor.getAttribute('target') !== '_blank') {
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      const label = (anchor.textContent || '').trim().slice(0, 60);
      openInAppBrowser(resolvedHref, label || undefined);
    };

    document.addEventListener('click', onDocumentClick, true);
    return () => document.removeEventListener('click', onDocumentClick, true);
  }, []);

  useEffect(() => {
    if (!currentUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewDl) setPreviewDl(null);
        else if (downloadsOpen) setDownloadsOpen(false);
        else {
          setHistory([]);
          setHistoryIdx(-1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentUrl, downloadsOpen, previewDl]);

  const isPdfUrl = useMemo(() => Boolean(currentUrl && /\.pdf(\?|$)/i.test(currentUrl)), [currentUrl]);

  const displaySrc = useMemo(() => {
    if (!currentUrl) return '';
    if (usePdfViewer && isPdfUrl) {
      return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(currentUrl)}`;
    }
    const resolved = resolveMediaLink(currentUrl);
    if (resolved.mode === 'embed' && resolved.embedUrl) {
      return resolved.embedUrl;
    }
    if (proxyMode && canUseServerProxy()) {
      return `/api/browser-proxy?url=${encodeURIComponent(currentUrl)}`;
    }
    return currentUrl;
  }, [currentUrl, usePdfViewer, isPdfUrl, proxyMode]);

  const hostname = useMemo(() => {
    if (!currentUrl) return '';
    try {
      return new URL(currentUrl).hostname.replace(/^www\./i, '');
    } catch {
      return currentUrl;
    }
  }, [currentUrl]);

  const canGoBack = historyIdx > 0;
  const canGoForward = historyIdx >= 0 && historyIdx < history.length - 1;

  const handleGoBack = () => {
    if (!canGoBack) return;
    const nextIdx = historyIdx - 1;
    setHistoryIdx(nextIdx);
    setAddressText(history[nextIdx]);
    setUsePdfViewer(false);
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const handleGoForward = () => {
    if (!canGoForward) return;
    const nextIdx = historyIdx + 1;
    setHistoryIdx(nextIdx);
    setAddressText(history[nextIdx]);
    setUsePdfViewer(false);
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const handleAddressSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeBrowserInput(addressText);
    if (!normalized) return;
    navigateTo(normalized);
  };

  const handleCopy = async () => {
    if (!currentUrl) return;
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore
    }
  };

  const activeDownloadsCount = downloads.filter((d) => d.status === 'downloading').length;

  if (!currentUrl) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-white dark:bg-[#0f1116] text-slate-900 dark:text-slate-100"
      role="dialog"
      aria-modal="true"
      aria-label="In-app browser"
    >
      {/* Top Browser Toolbar */}
      <div className="shrink-0 flex items-center gap-1.5 px-2 sm:px-3 py-2 pt-safe border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#14171d]/95 backdrop-blur-md">
        <button
          type="button"
          onClick={() => {
            setHistory([]);
            setHistoryIdx(-1);
          }}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
          aria-label="Close in-app browser"
          title="Back to app"
        >
          <X className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={handleGoBack}
          disabled={!canGoBack}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-30 transition-colors"
          aria-label="Previous page"
          title="Back"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={handleGoForward}
          disabled={!canGoForward}
          className="hidden sm:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-30 transition-colors"
          aria-label="Next page"
          title="Forward"
        >
          <ArrowRight className="h-4 w-4" />
        </button>

        <form onSubmit={handleAddressSubmit} className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800/90 px-2.5 h-8 border border-transparent focus-within:border-[var(--accent)]">
            {currentUrl.startsWith('https://') ? (
              <Lock className="h-3 w-3 shrink-0 text-emerald-500" />
            ) : (
              <Globe className="h-3 w-3 shrink-0 text-slate-400" />
            )}
            <input
              type="text"
              value={addressText}
              onChange={(e) => setAddressText(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              placeholder="Enter https:// link"
              aria-label="Website address"
              className="w-full min-w-0 bg-transparent text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none truncate"
            />
          </div>
        </form>

        <button
          type="button"
          onClick={() => {
            setLoading(true);
            setReloadNonce((n) => n + 1);
          }}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
          aria-label="Reload page"
          title="Reload"
        >
          <RotateCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>

        <button
          type="button"
          onClick={() => setDownloadsOpen((v) => !v)}
          className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
          aria-label="In-app downloads"
          title="In-app downloads"
        >
          <Download className="h-3.5 w-3.5" />
          {(downloads.length > 0 || activeDownloadsCount > 0) && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] rounded-full bg-emerald-500 text-white text-[9px] font-bold flex items-center justify-center px-0.5">
              {downloads.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
          aria-label="Copy link"
          title="Copy link"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Mode & PDF strip — stays 100% inside the app */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1 bg-slate-50 dark:bg-[#171b22] border-b border-slate-200/70 dark:border-slate-800/70 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="truncate flex items-center gap-1">
          <ShieldCheck className="h-3 w-3 text-emerald-500 shrink-0" />
          <span className="truncate">
            {pageTitle ? `${pageTitle} · ` : ''}
            {hostname}
          </span>
        </span>
        <div className="flex items-center gap-3 shrink-0">
          {isPdfUrl && (
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setUsePdfViewer((prev) => !prev);
                setReloadNonce((n) => n + 1);
              }}
              className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
            >
              <FileText className="h-3 w-3" />
              {usePdfViewer ? 'Direct view' : 'PDF viewer'}
            </button>
          )}
          {canUseServerProxy() && !shouldPreferDirectEmbed(currentUrl) && (
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setProxyMode((prev) => !prev);
                setReloadNonce((n) => n + 1);
              }}
              className="font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
              title="Proxy mode keeps every tap and download strictly inside this app"
            >
              {proxyMode ? 'Proxy: On' : 'Direct'}
            </button>
          )}
        </div>
      </div>

      {/* Loading progress line */}
      {loading && (
        <div className="h-0.5 w-full bg-slate-200 dark:bg-slate-800 overflow-hidden shrink-0">
          <div className="h-full w-2/5 bg-emerald-500 animate-pulse rounded-full" />
        </div>
      )}

      {/* Embedded page view */}
      <div className="relative flex-1 min-h-0 bg-white dark:bg-[#0f1116]">
        <iframe
          key={`${displaySrc}#${reloadNonce}`}
          ref={iframeRef}
          src={displaySrc}
          title={pageTitle || hostname || 'In-app browser page'}
          onLoad={() => setLoading(false)}
          onError={() => setLoading(false)}
          sandbox="allow-scripts allow-same-origin allow-forms allow-presentation allow-downloads"
          allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media"
          referrerPolicy="no-referrer-when-downgrade"
          className="h-full w-full border-0 bg-white"
        />

        {/* In-App Downloads Drawer */}
        {downloadsOpen && (
          <div className="absolute right-2 top-2 bottom-2 w-[min(320px,92vw)] rounded-2xl bg-white dark:bg-[#171a21] border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden z-10">
            <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800">
              <span className="text-xs font-semibold">In-App Downloads ({downloads.length})</span>
              <button
                type="button"
                onClick={() => setDownloadsOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                aria-label="Close downloads"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {downloads.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 text-center">
                  Files you tap to download inside the app appear here automatically — no Chrome redirect needed.
                </p>
              ) : (
                downloads.map((dl) => (
                  <div key={dl.id} className="p-3 space-y-1.5">
                    <div className="flex items-center gap-2">
                      {dl.status === 'downloading' ? (
                        <Loader2 className="h-4 w-4 text-emerald-500 animate-spin shrink-0" />
                      ) : (
                        <Download className="h-4 w-4 text-[var(--accent)] shrink-0" />
                      )}
                      <span className="text-xs font-medium truncate flex-1">{dl.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (dl.blobUrl) URL.revokeObjectURL(dl.blobUrl);
                          setDownloads((prev) => prev.filter((item) => item.id !== dl.id));
                        }}
                        className="p-1 text-slate-400 hover:text-red-500"
                        aria-label="Remove download"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {dl.status === 'downloading' && (
                      <p className="text-[11px] text-slate-500">Downloading inside app…</p>
                    )}
                    {dl.status === 'error' && (
                      <p className="text-[11px] text-red-500">{dl.error}</p>
                    )}
                    {dl.status === 'ready' && dl.blobUrl && (
                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setPreviewDl(dl)}
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-fg)]"
                        >
                          <Play className="h-3 w-3" /> Open in app
                        </button>
                        <a
                          href={dl.blobUrl}
                          download={dl.name}
                          data-external="true"
                          className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-medium"
                        >
                          Save copy
                        </a>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* In-App Preview for Downloaded Audio / Video / PDF */}
        {previewDl && previewDl.blobUrl && (
          <div className="absolute inset-0 bg-black/90 flex flex-col z-20 p-3">
            <div className="flex items-center justify-between text-white pb-2">
              <span className="text-xs font-medium truncate">{previewDl.name}</span>
              <button
                type="button"
                onClick={() => setPreviewDl(null)}
                className="p-1.5 rounded-full bg-white/10 hover:bg-white/20"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 flex items-center justify-center">
              {(previewDl.mimeType || '').startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(previewDl.name) ? (
                <audio controls autoPlay src={previewDl.blobUrl} className="w-full max-w-md" />
              ) : (previewDl.mimeType || '').startsWith('video/') || /\.(mp4|m4v|webm|mov)$/i.test(previewDl.name) ? (
                <video controls autoPlay playsInline src={previewDl.blobUrl} className="max-h-full max-w-full rounded-xl" />
              ) : (
                <iframe src={previewDl.blobUrl} title={previewDl.name} className="h-full w-full rounded-xl bg-white" />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
