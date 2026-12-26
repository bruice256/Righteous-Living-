import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Lock,
  RotateCw,
  X,
} from 'lucide-react';

interface BrowserRequest {
  url: string;
  title?: string;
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

function toEmbeddableUrl(rawUrl: string, forcePdfViewer: boolean): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();

    // YouTube watch / shorts / youtu.be -> privacy-enhanced embed
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (parsed.pathname === '/watch') {
        const v = parsed.searchParams.get('v');
        if (v && /^[a-zA-Z0-9_-]{6,20}$/.test(v)) {
          return `https://www.youtube-nocookie.com/embed/${v}?rel=0&modestbranding=1`;
        }
      }
      if (parsed.pathname.startsWith('/shorts/')) {
        const id = parsed.pathname.split('/')[2];
        if (id && /^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
          return `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`;
        }
      }
      if (parsed.pathname.startsWith('/live/')) {
        const id = parsed.pathname.split('/')[2];
        if (id && /^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
          return `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`;
        }
      }
    }
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id && /^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
        return `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`;
      }
    }

    // Vimeo -> player embed
    if (host === 'vimeo.com') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id && /^\d{5,15}$/.test(id)) {
        return `https://player.vimeo.com/video/${id}`;
      }
    }

    // PDF viewer fallback (helpful on Android WebView when raw PDFs don't render inline)
    if (forcePdfViewer && /\.pdf(\?|$)/i.test(rawUrl)) {
      return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(rawUrl)}`;
    }
  } catch {
    // Fallback to original URL
  }
  return rawUrl;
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
 * Global In-App Browser Host.
 * Intercepts all clicked http(s) links across the entire app so they open
 * right inside the app without altering any other existing screens or components.
 */
export function InAppBrowserHost() {
  const [request, setRequest] = useState<BrowserRequest | null>(null);
  const [addressText, setAddressText] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [usePdfViewer, setUsePdfViewer] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    const handler: BrowserListener = (req) => {
      setRequest(req);
      if (req) {
        setAddressText(req.url);
        setLoading(true);
        setCopied(false);
        setUsePdfViewer(false);
        setReloadNonce((n) => n + 1);
      }
    };
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
    };
  }, []);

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

      // Resolve relative http links cleanly
      let resolvedHref = '';
      try {
        resolvedHref = new URL(rawHref, window.location.href).href;
      } catch {
        return;
      }
      if (!isValidBrowserUrl(resolvedHref)) return;

      // Skip same-origin internal app navigation unless explicitly targeting a new tab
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

  // Allow Escape key to close the in-app browser
  useEffect(() => {
    if (!request) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRequest(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [request]);

  const isPdfUrl = useMemo(() => Boolean(request && /\.pdf(\?|$)/i.test(request.url)), [request]);

  const displaySrc = useMemo(() => {
    if (!request) return '';
    return toEmbeddableUrl(request.url, usePdfViewer);
  }, [request, usePdfViewer]);

  const hostname = useMemo(() => {
    if (!request) return '';
    try {
      return new URL(request.url).hostname.replace(/^www\./i, '');
    } catch {
      return request.url;
    }
  }, [request]);

  const handleNavigate = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeBrowserInput(addressText);
    if (!normalized) return;
    setRequest({ url: normalized });
    setAddressText(normalized);
    setUsePdfViewer(false);
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const handleReload = () => {
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const handleCopy = async () => {
    if (!request) return;
    try {
      await navigator.clipboard.writeText(request.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures on restricted contexts
    }
  };

  if (!request) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-white dark:bg-[#0f1116] text-slate-900 dark:text-slate-100"
      role="dialog"
      aria-modal="true"
      aria-label="In-app browser"
    >
      {/* Top Browser Toolbar */}
      <div className="shrink-0 flex items-center gap-2 px-2.5 sm:px-3 py-2 pt-safe border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#14171d]/95 backdrop-blur-md">
        <button
          type="button"
          onClick={() => setRequest(null)}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
          aria-label="Close in-app browser"
          title="Back to app"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <form onSubmit={handleNavigate} className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800/90 px-3 h-9 border border-transparent focus-within:border-[var(--accent)]">
            {request.url.startsWith('https://') ? (
              <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            ) : (
              <Globe className="h-3.5 w-3.5 shrink-0 text-slate-400" />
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
          onClick={handleReload}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
          aria-label="Reload page"
          title="Reload"
        >
          <RotateCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
          aria-label="Copy link"
          title="Copy link"
        >
          {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={() => setRequest(null)}
          className="hidden sm:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
          aria-label="Close"
          title="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Subtle status / PDF viewer helper strip */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1 bg-slate-50 dark:bg-[#171b22] border-b border-slate-200/70 dark:border-slate-800/70 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="truncate">
          {request.title ? `${request.title} · ` : ''}
          {hostname}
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
          <a
            href={request.url}
            target="_blank"
            rel="noopener noreferrer"
            data-external="true"
            className="inline-flex items-center gap-1 font-medium hover:text-slate-800 dark:hover:text-slate-200"
            title="Use only if a site blocks in-app display"
          >
            External
            <ExternalLink className="h-3 w-3" />
          </a>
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
          title={request.title || hostname || 'In-app browser page'}
          onLoad={() => setLoading(false)}
          onError={() => setLoading(false)}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation allow-downloads"
          allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media"
          referrerPolicy="no-referrer-when-downgrade"
          className="h-full w-full border-0 bg-white"
        />
      </div>
    </div>
  );
}
