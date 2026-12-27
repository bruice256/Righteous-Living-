import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  Copy,
  Download,
  FileText,
  Globe,
  Home,
  Loader2,
  Lock,
  Monitor,
  Play,
  Plus,
  RotateCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { resolveMediaLink } from '../lib/mediaLinkResolver';

interface BrowserRequest {
  url: string;
  title?: string;
}

interface BrowserTab {
  id: string;
  history: string[];
  historyIdx: number;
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

const QUICK_SITES = [
  { label: 'Global Recordings Network', url: 'https://globalrecordings.net' },
  { label: 'Digital Bible Society', url: 'https://dbs.org' },
  { label: 'Internet Archive', url: 'https://archive.org' },
  { label: 'Bible Gateway', url: 'https://www.biblegateway.com' },
];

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
  if (/^https?:\/\//i.test(trimmed)) {
    return isValidBrowserUrl(trimmed) ? trimmed : null;
  }
  // Treat plain words/phrases with spaces or no dot as web search
  if (trimmed.includes(' ') || !trimmed.includes('.')) {
    return `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`;
  }
  const candidate = `https://${trimmed}`;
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
  return window.location.protocol === 'https:' || window.location.protocol === 'http:';
}

export function openInAppBrowser(url: string, title?: string): void {
  const safe = normalizeBrowserInput(url);
  if (!safe) return;
  listeners.forEach((fn) => fn({ url: safe, title }));
}

export function closeInAppBrowser(): void {
  listeners.forEach((fn) => fn(null));
}

function makeTab(url: string, title?: string): BrowserTab {
  return {
    id: `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    history: [url],
    historyIdx: 0,
    title,
  };
}

/**
 * Self-sufficient Desktop-Mode In-App Browser.
 * - Completely hidden (renders null) when not in use — stays in background.
 * - Defaults to Desktop Mode for every website.
 * - Keeps all links, window.open calls, and file downloads (GRN, DBS, etc.) inside the app.
 */
export function InAppBrowserHost() {
  const [visible, setVisible] = useState(false);
  const [tabs, setTabs] = useState<BrowserTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [addressText, setAddressText] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [usePdfViewer, setUsePdfViewer] = useState(false);
  const [desktopMode, setDesktopMode] = useState(true);
  const [proxyMode, setProxyMode] = useState(() => canUseServerProxy());
  const [reloadNonce, setReloadNonce] = useState(0);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [downloads, setDownloads] = useState<InAppDownloadItem[]>([]);
  const [previewDl, setPreviewDl] = useState<InAppDownloadItem | null>(null);
  const [savedSites, setSavedSites] = useState<{ label: string; url: string }[]>(() => {
    try {
      const raw = localStorage.getItem('rl_browser_bookmarks_v1');
      if (raw) return JSON.parse(raw) as { label: string; url: string }[];
    } catch {
      // ignore
    }
    return QUICK_SITES;
  });

  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0] || null,
    [tabs, activeTabId],
  );
  const currentUrl = activeTab && activeTab.historyIdx >= 0 ? activeTab.history[activeTab.historyIdx] : null;

  const navigateActiveTab = useCallback((url: string, title?: string) => {
    const safe = normalizeBrowserInput(url);
    if (!safe) return;
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTabId) return tab;
        const sliced = tab.history.slice(0, tab.historyIdx + 1);
        if (sliced[sliced.length - 1] === safe) {
          return { ...tab, title: title ?? tab.title };
        }
        const nextHistory = [...sliced, safe];
        return {
          ...tab,
          history: nextHistory,
          historyIdx: nextHistory.length - 1,
          title: title ?? tab.title,
        };
      }),
    );
    setAddressText(safe);
    setUsePdfViewer(false);
    setProxyMode(canUseServerProxy() && !shouldPreferDirectEmbed(safe));
    setLoading(true);
    setReloadNonce((n) => n + 1);
  }, [activeTabId]);

  const startInAppDownload = useCallback(async (url: string, suggestedName?: string) => {
    const safe = normalizeBrowserInput(url);
    if (!safe) return;
    const cleanName = (suggestedName || safe.split('/').pop()?.split('?')[0] || 'download').slice(0, 120);
    const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const entry: InAppDownloadItem = { id, name: cleanName, url: safe, status: 'downloading' };
    setDownloads((prev) => [entry, ...prev]);
    setDownloadsOpen(true);

    try {
      const resolved = resolveMediaLink(safe);
      const target = resolved.url || safe;
      const fetchTarget = canUseServerProxy()
        ? `/api/media-proxy?url=${encodeURIComponent(target)}`
        : target;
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
        setVisible(false);
        setDownloadsOpen(false);
        setBookmarksOpen(false);
        setPreviewDl(null);
        return;
      }
      const tab = makeTab(req.url, req.title);
      setTabs((prev) => [...prev.slice(-7), tab]);
      setActiveTabId(tab.id);
      setAddressText(req.url);
      setVisible(true);
      setLoading(true);
      setCopied(false);
      setUsePdfViewer(false);
      setDesktopMode(true);
      setProxyMode(canUseServerProxy() && !shouldPreferDirectEmbed(req.url));
      setReloadNonce((n) => n + 1);
    };
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
    };
  }, []);

  // Listen for navigation, title, & download messages from proxied pages
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: string; url?: string; filename?: string; title?: string } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'RL_BROWSER_NAV' && typeof data.url === 'string') {
        navigateActiveTab(data.url);
      } else if (data.type === 'RL_BROWSER_DOWNLOAD' && typeof data.url === 'string') {
        void startInAppDownload(data.url, data.filename);
      } else if (data.type === 'RL_BROWSER_TITLE' && typeof data.title === 'string') {
        setTabs((prev) =>
          prev.map((t) => (t.id === activeTabId ? { ...t, title: data.title } : t)),
        );
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [navigateActiveTab, startInAppDownload, activeTabId]);

  // Intercept every external http(s) link click inside the app so Chrome never launches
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
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewDl) setPreviewDl(null);
        else if (downloadsOpen) setDownloadsOpen(false);
        else if (bookmarksOpen) setBookmarksOpen(false);
        else setVisible(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, downloadsOpen, bookmarksOpen, previewDl]);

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
      return `/api/browser-proxy?desktop=${desktopMode ? '1' : '0'}&url=${encodeURIComponent(currentUrl)}`;
    }
    return currentUrl;
  }, [currentUrl, usePdfViewer, isPdfUrl, proxyMode, desktopMode]);

  const hostname = useMemo(() => {
    if (!currentUrl) return '';
    try {
      return new URL(currentUrl).hostname.replace(/^www\./i, '');
    } catch {
      return currentUrl;
    }
  }, [currentUrl]);

  const canGoBack = Boolean(activeTab && activeTab.historyIdx > 0);
  const canGoForward = Boolean(activeTab && activeTab.historyIdx < activeTab.history.length - 1);

  const handleGoBack = () => {
    if (!activeTab || activeTab.historyIdx <= 0) return;
    const nextIdx = activeTab.historyIdx - 1;
    const nextUrl = activeTab.history[nextIdx];
    setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, historyIdx: nextIdx } : t)));
    setAddressText(nextUrl);
    setUsePdfViewer(false);
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const handleGoForward = () => {
    if (!activeTab || activeTab.historyIdx >= activeTab.history.length - 1) return;
    const nextIdx = activeTab.historyIdx + 1;
    const nextUrl = activeTab.history[nextIdx];
    setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, historyIdx: nextIdx } : t)));
    setAddressText(nextUrl);
    setUsePdfViewer(false);
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const handleBookmarkCurrent = () => {
    if (!currentUrl) return;
    setSavedSites((prev) => {
      if (prev.some((s) => s.url === currentUrl)) return prev;
      const next = [{ label: activeTab?.title || hostname || currentUrl, url: currentUrl }, ...prev].slice(0, 30);
      try {
        localStorage.setItem('rl_browser_bookmarks_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    setBookmarksOpen(true);
  };

  const handleAddressSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeBrowserInput(addressText);
    if (!normalized) return;
    navigateActiveTab(normalized);
  };

  const handleNewTab = () => {
    const tab = makeTab('https://globalrecordings.net', 'New Tab');
    setTabs((prev) => [...prev, tab]);
    setActiveTabId(tab.id);
    setAddressText(tab.history[0]);
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const handleCloseTab = (tabId: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== tabId);
      if (next.length === 0) {
        setVisible(false);
        setActiveTabId('');
        return [];
      }
      if (tabId === activeTabId) {
        const last = next[next.length - 1];
        setActiveTabId(last.id);
        setAddressText(last.history[last.historyIdx] || '');
      }
      return next;
    });
  };

  const handleCopy = async () => {
    if (!currentUrl) return;
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  // Stay completely invisible in background when not being used
  if (!visible || !currentUrl) return null;

  return (
    <div
      className="fixed inset-0 z-[95] flex flex-col w-full max-w-full overflow-x-hidden bg-white dark:bg-[#0f1116] text-slate-900 dark:text-slate-100"
      role="dialog"
      aria-modal="true"
      aria-label="In-app browser"
    >
      {/* Tab Bar (Chrome-like) */}
      <div className="shrink-0 flex items-center gap-1 px-2 pt-safe pt-1.5 bg-slate-100 dark:bg-[#1a1d24] border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setVisible(false)}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
          title="Back to app (keeps browser running in background)"
          aria-label="Back to app"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        {tabs.map((tab) => {
          const isActive = tab.id === activeTab?.id;
          let label = tab.title || '';
          if (!label) {
            try {
              label = new URL(tab.history[tab.historyIdx]).hostname.replace(/^www\./i, '');
            } catch {
              label = 'Tab';
            }
          }
          return (
            <div
              key={tab.id}
              onClick={() => {
                setActiveTabId(tab.id);
                setAddressText(tab.history[tab.historyIdx] || '');
                setLoading(false);
              }}
              className={`group flex items-center gap-1.5 rounded-t-lg px-2.5 h-7 max-w-[160px] shrink-0 cursor-pointer text-[11px] font-medium transition-colors ${
                isActive
                  ? 'bg-white dark:bg-[#0f1116] text-slate-900 dark:text-white border-t border-x border-slate-200 dark:border-slate-700'
                  : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Globe className="h-3 w-3 shrink-0 opacity-60" />
              <span className="truncate flex-1">{label}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCloseTab(tab.id);
                }}
                className="p-0.5 rounded hover:bg-slate-300 dark:hover:bg-slate-700"
                aria-label="Close tab"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={handleNewTab}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
          title="New tab"
          aria-label="New tab"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <div className="flex-1" />
        <button
          type="button"
          onClick={() => setVisible(false)}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-red-100 dark:hover:bg-red-950/60 text-slate-600 hover:text-red-600"
          title="Hide browser"
          aria-label="Close browser"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Main Navigation Toolbar */}
      <div className="shrink-0 flex items-center gap-1.5 px-2 sm:px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#14171d]">
        <button
          type="button"
          onClick={handleGoBack}
          disabled={!canGoBack}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
          title="Back"
          aria-label="Back"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={handleGoForward}
          disabled={!canGoForward}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
          title="Forward"
          aria-label="Forward"
        >
          <ArrowRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            setReloadNonce((n) => n + 1);
          }}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          title="Reload"
          aria-label="Reload"
        >
          <RotateCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <button
          type="button"
          onClick={() => setBookmarksOpen((v) => !v)}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          title="Quick sites & bookmarks"
          aria-label="Quick sites"
        >
          <Home className="h-3.5 w-3.5" />
        </button>

        <form onSubmit={handleAddressSubmit} className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800/90 px-3 h-8 border border-transparent focus-within:border-[var(--accent)]">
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
              placeholder="Search or enter website URL"
              className="w-full min-w-0 bg-transparent text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none truncate"
            />
          </div>
        </form>

        <button
          type="button"
          onClick={handleBookmarkCurrent}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          title="Bookmark page"
          aria-label="Bookmark page"
        >
          <Bookmark className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setDownloadsOpen((v) => !v)}
          className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          title="In-app downloads"
          aria-label="In-app downloads"
        >
          <Download className="h-3.5 w-3.5" />
          {downloads.length > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] rounded-full bg-emerald-500 text-white text-[9px] font-bold flex items-center justify-center px-0.5">
              {downloads.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="hidden sm:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          title="Copy link"
          aria-label="Copy link"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Desktop Mode & Anti-Redirect Strip */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1 bg-slate-50 dark:bg-[#171b22] border-b border-slate-200/70 dark:border-slate-800/70 text-[11px] text-slate-600 dark:text-slate-400">
        <span className="truncate flex items-center gap-1.5">
          <ShieldCheck className="h-3 w-3 text-emerald-500 shrink-0" />
          <span className="truncate">
            {desktopMode ? 'Desktop Site' : 'Mobile Site'} · {hostname} · Stays in app
          </span>
        </span>
        <div className="flex items-center gap-3 shrink-0">
          {isPdfUrl && (
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setUsePdfViewer((p) => !p);
                setReloadNonce((n) => n + 1);
              }}
              className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
            >
              <FileText className="h-3 w-3" />
              {usePdfViewer ? 'Direct' : 'PDF viewer'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setDesktopMode((d) => !d);
              setReloadNonce((n) => n + 1);
            }}
            className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
            title="Switch between Desktop and Mobile website layout"
          >
            {desktopMode ? <Monitor className="h-3 w-3" /> : <Smartphone className="h-3 w-3" />}
            {desktopMode ? 'Desktop UA' : 'Mobile UA'}
          </button>
          {canUseServerProxy() && !shouldPreferDirectEmbed(currentUrl) && (
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setProxyMode((p) => !p);
                setReloadNonce((n) => n + 1);
              }}
              className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
              title="Proxy keeps all navigation and downloads strictly inside the app"
            >
              {proxyMode ? 'Shield: On' : 'Direct'}
            </button>
          )}
        </div>
      </div>

      {loading && (
        <div className="h-0.5 w-full bg-slate-200 dark:bg-slate-800 overflow-hidden shrink-0">
          <div className="h-full w-2/5 bg-indigo-500 animate-pulse rounded-full" />
        </div>
      )}

      {/* Main Browser Viewport — locked to phone width, vertical scroll only */}
      <div className="relative flex-1 min-h-0 w-full max-w-full bg-white dark:bg-[#0f1116] overflow-y-auto overflow-x-hidden">
        <iframe
          key={`${displaySrc}#${reloadNonce}`}
          ref={iframeRef}
          src={displaySrc}
          title={activeTab?.title || hostname || 'In-app browser'}
          onLoad={() => setLoading(false)}
          onError={() => setLoading(false)}
          sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
          allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media"
          referrerPolicy="no-referrer-when-downgrade"
          className="block h-full w-full max-w-full border-0 bg-white"
        />

        {/* Quick Sites & Bookmarks Drawer */}
        {bookmarksOpen && (
          <div className="absolute left-2 top-2 bottom-2 w-[min(300px,90vw)] rounded-2xl bg-white dark:bg-[#171a21] border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden z-10">
            <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800">
              <span className="text-xs font-semibold">Bookmarks & Quick Sites</span>
              <button
                type="button"
                onClick={() => setBookmarksOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                aria-label="Close bookmarks"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {savedSites.map((s) => (
                <div key={s.url} className="flex items-center gap-2 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <button
                    type="button"
                    onClick={() => {
                      navigateActiveTab(s.url, s.label);
                      setBookmarksOpen(false);
                    }}
                    className="flex-1 min-w-0 text-left"
                  >
                    <p className="text-xs font-semibold truncate">{s.label}</p>
                    <p className="text-[10px] text-slate-500 truncate">{s.url}</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = savedSites.filter((item) => item.url !== s.url);
                      setSavedSites(next);
                      try {
                        localStorage.setItem('rl_browser_bookmarks_v1', JSON.stringify(next));
                      } catch {
                        // ignore
                      }
                    }}
                    className="p-1 text-slate-400 hover:text-red-500"
                    aria-label="Remove bookmark"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* In-App Downloads Drawer (zero Chrome redirect) */}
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
                  Downloads tapped on Global Recordings Network, Digital Bible Society, or any site are captured right here inside the app — Chrome will never open.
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
                    {dl.status === 'error' && <p className="text-[11px] text-red-500">{dl.error}</p>}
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
                          Save file
                        </a>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Inline Previewer for Downloaded Audio / Video / Image / PDF */}
        {previewDl && previewDl.blobUrl && (
          <div className="absolute inset-0 bg-black/92 flex flex-col z-20 p-3">
            <div className="flex items-center justify-between text-white pb-2 gap-2">
              <button
                type="button"
                onClick={() => setPreviewDl(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-xs"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </button>
              <span className="text-xs font-medium truncate flex-1 text-center">{previewDl.name}</span>
              <button
                type="button"
                onClick={() => setPreviewDl(null)}
                className="p-1.5 rounded-full bg-white/15 hover:bg-white/25"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 flex items-center justify-center">
              {(previewDl.mimeType || '').startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|flac|opus)$/i.test(previewDl.name) ? (
                <audio controls autoPlay src={previewDl.blobUrl} className="w-full max-w-md" />
              ) : (previewDl.mimeType || '').startsWith('video/') || /\.(mp4|m4v|webm|mov)$/i.test(previewDl.name) ? (
                <video controls autoPlay playsInline src={previewDl.blobUrl} className="max-h-full max-w-full rounded-xl" />
              ) : (previewDl.mimeType || '').startsWith('image/') || /\.(png|jpg|jpeg|webp|gif)$/i.test(previewDl.name) ? (
                <img src={previewDl.blobUrl} alt={previewDl.name} className="max-h-full max-w-full rounded-xl object-contain" />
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
