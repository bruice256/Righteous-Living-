import { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Film,
  Globe,
  Headphones,
  Mail,
  Maximize,
  Play,
  Video,
  X,
} from 'lucide-react';
import { resolveMediaLink } from './mediaLinkResolver';
import { parseBibleRefSegments, type BibleRefTarget } from './bibleRefParser';
import { resolveMediaUrl } from '../types';
import type { ChatFloatingMediaItem } from '../components/ChatFloatingViewer';

export type RichMediaKind = 'image' | 'video' | 'audio' | 'embed' | 'document' | 'link';

export interface DetectedChatLink {
  raw: string;
  href: string;
  kind: 'url' | 'email';
  mediaKind: RichMediaKind;
  label: string;
  host: string;
  embedUrl?: string;
  altEmbedUrl?: string;
  drivePreviewUrl?: string;
  isGoogleDrive?: boolean;
  isArchiveDetails?: boolean;
  isOfficeDoc?: boolean;
  isPdf?: boolean;
  isVertical?: boolean;
  isAudioEmbed?: boolean;
  needsResolve?: boolean;
  provider?: string;
}

const KNOWN_TLDS =
  'com|org|net|edu|gov|io|co|app|dev|me|tv|info|biz|xyz|site|online|live|media|church|bible|faith|audio|video|music|cloud|store|shop|blog|news|tech|ai|uk|us|ca|au|de|fr|es|it|nl|ch|se|no|dk|fi|pl|br|mx|in|jp|kr|cn|sg|ug|ke|tz|rw|ng|gh|za|zm|zw|eg|et|eu|int|mil|pro|name|mobi|asia|africa|link|click|page|world|life|today|love|space|studio|design|email|support|help|plus|one|top|club|fun|work|run|zip';

const RICH_LINK_REGEX = new RegExp(
  [
    `(https?:\\/\\/[^\\s<>'")\\]]+)`,
    `([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})`,
    `(\\bwww\\.[a-zA-Z0-9-]+(?:\\.[a-zA-Z0-9-]+)*(?:\\/(?:[^\\s<>'")\\]]*))?)`,
    `(\\b(?:[a-zA-Z0-9-]+\\.)+(?:${KNOWN_TLDS})(?::\\d{2,5})?(?:\\/[^\\s<>'")\\]]*)?\\b)`,
  ].join('|'),
  'gi',
);

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif|svg)(\?|#|$)/i;
const VIDEO_EXT_RE = /\.(mp4|m4v|webm|mov|mkv|3gp|ogv|avi|m3u8)(\?|#|$)/i;
const AUDIO_EXT_RE = /\.(mp3|m4a|wav|ogg|aac|flac|opus|weba)(\?|#|$)/i;
const PDF_EXT_RE = /\.pdf(\?|#|$)/i;
const OFFICE_EXT_RE = /\.(docx?|xlsx?|pptx?|odt|ods|odp)(\?|#|$)/i;
const DOC_EXT_RE = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|epub|txt|csv|rtf|zip|rar|7z|apk)(\?|#|$)/i;

const AUDIO_EMBED_PROVIDERS = new Set(['SoundCloud', 'Spotify', 'Apple Music', 'Mixcloud', 'Audiomack']);

function trimTrailingPunctuation(raw: string): { core: string; trailing: string } {
  let core = raw;
  let trailing = '';
  while (core.length > 0 && /[.,;:!?)]$/.test(core)) {
    trailing = core[core.length - 1] + trailing;
    core = core.slice(0, -1);
  }
  return { core, trailing };
}

function getFileLabel(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    const parts = u.pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1];
    if (last && last.length <= 72) {
      return decodeURIComponent(last);
    }
    return u.hostname.replace(/^www\./i, '');
  } catch {
    return urlStr.slice(0, 48);
  }
}

export function extractGoogleDriveFileId(urlStr: string): string {
  const m =
    urlStr.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/) ||
    urlStr.match(/\/d\/([a-zA-Z0-9_-]{10,})/) ||
    urlStr.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  return m?.[1] || '';
}

export function classifyUrl(rawHref: string): DetectedChatLink {
  const href = /^https?:\/\//i.test(rawHref) ? rawHref : `https://${rawHref}`;
  let parsed: URL | null = null;
  try {
    parsed = new URL(href);
  } catch {
    return {
      raw: rawHref,
      href,
      kind: 'url',
      mediaKind: 'link',
      label: rawHref,
      host: rawHref,
    };
  }

  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  const isGoogleDrive =
    host === 'drive.google.com' ||
    host === 'drive.usercontent.google.com' ||
    host === 'docs.google.com';
  const resolved = resolveMediaLink(href);

  // Embedded platforms (YouTube, Vimeo, SoundCloud, Spotify, Apple Music, TikTok, Mixcloud, Dailymotion, Streamable, Loom, TED, Audiomack)
  if (resolved.mode === 'embed' && resolved.embedUrl) {
    const isShortSoundCloud = host === 'on.soundcloud.com';
    return {
      raw: rawHref,
      href: resolved.originalUrl,
      kind: 'url',
      mediaKind: 'embed',
      label: resolved.provider,
      host,
      embedUrl: resolved.embedUrl,
      provider: resolved.provider,
      isVertical: Boolean(resolved.isVertical),
      isAudioEmbed: AUDIO_EMBED_PROVIDERS.has(resolved.provider) || resolved.inferredMediaType === 'audio',
      needsResolve: isShortSoundCloud,
    };
  }

  // Google Drive files -> native /api/media-proxy stream first (no Drive pop-out button!), /preview iframe as fallback
  if (isGoogleDrive) {
    const fileId = extractGoogleDriveFileId(href);
    const previewUrl =
      resolved.embedUrl || (fileId ? `https://drive.google.com/file/d/${fileId}/preview` : undefined);
    const directUrl =
      resolved.converted && resolved.url
        ? resolved.url
        : fileId
          ? `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`
          : href;
    if (fileId || host === 'docs.google.com') {
      return {
        raw: rawHref,
        href: directUrl,
        kind: 'url',
        mediaKind: host === 'docs.google.com' ? 'document' : 'video',
        label: host === 'docs.google.com' ? 'Google Docs file' : 'Google Drive media',
        host,
        drivePreviewUrl: previewUrl || href,
        embedUrl: previewUrl || href,
        isGoogleDrive: host !== 'docs.google.com',
        provider: 'Google Drive',
      };
    }
  }

  // Internet Archive /details/ pages -> embedded player
  if (host === 'archive.org' && parsed.pathname.startsWith('/details/') && resolved.embedUrl) {
    return {
      raw: rawHref,
      href: resolved.originalUrl,
      kind: 'url',
      mediaKind: 'embed',
      label: getFileLabel(resolved.originalUrl),
      host,
      embedUrl: resolved.embedUrl,
      isArchiveDetails: true,
      provider: 'Internet Archive',
    };
  }

  const checkTarget = resolved.url || href;
  if (IMAGE_EXT_RE.test(checkTarget)) {
    return {
      raw: rawHref,
      href: checkTarget,
      kind: 'url',
      mediaKind: 'image',
      label: getFileLabel(checkTarget),
      host,
      provider: resolved.provider,
    };
  }
  if (VIDEO_EXT_RE.test(checkTarget) || resolved.inferredMediaType === 'video') {
    return {
      raw: rawHref,
      href: checkTarget,
      kind: 'url',
      mediaKind: 'video',
      label: getFileLabel(checkTarget),
      host,
      provider: resolved.provider,
    };
  }
  if (AUDIO_EXT_RE.test(checkTarget) || resolved.inferredMediaType === 'audio') {
    return {
      raw: rawHref,
      href: checkTarget,
      kind: 'url',
      mediaKind: 'audio',
      label: getFileLabel(checkTarget),
      host,
      provider: resolved.provider,
    };
  }
  if (DOC_EXT_RE.test(checkTarget) || resolved.inferredMediaType === 'document') {
    const isPdf = PDF_EXT_RE.test(checkTarget);
    const isOfficeDoc = OFFICE_EXT_RE.test(checkTarget);
    const gviewUrl = `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(checkTarget)}`;
    const officeUrl = `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(checkTarget)}`;
    return {
      raw: rawHref,
      href: checkTarget,
      kind: 'url',
      mediaKind: 'document',
      label: getFileLabel(checkTarget),
      host,
      provider: resolved.provider,
      isPdf,
      isOfficeDoc,
      embedUrl: isOfficeDoc ? officeUrl : isPdf ? gviewUrl : undefined,
      altEmbedUrl: isOfficeDoc ? gviewUrl : isPdf ? checkTarget : undefined,
    };
  }

  // Generic webpage -> automatically resolve via /api/resolve-embed for streams, embeds, or rich metadata card
  return {
    raw: rawHref,
    href,
    kind: 'url',
    mediaKind: 'link',
    label: getFileLabel(href),
    host,
    provider: host,
    needsResolve: true,
  };
}

export function isRenderedMediaLink(link: DetectedChatLink): boolean {
  return link.mediaKind !== 'link' || Boolean(link.isGoogleDrive) || Boolean(link.embedUrl);
}

export interface MessageSegment {
  kind: 'text' | 'url' | 'email';
  text: string;
  href?: string;
}

export function splitTextWithLinks(text: string): MessageSegment[] {
  if (!text) return [];
  const segments: MessageSegment[] = [];
  let lastIndex = 0;
  RICH_LINK_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = RICH_LINK_REGEX.exec(text)) !== null) {
    const start = match.index;
    const rawMatched = match[0];

    if (start > 0 && /[a-zA-Z0-9_@/]/.test(text[start - 1])) {
      continue;
    }

    const { core, trailing } = trimTrailingPunctuation(rawMatched);
    if (!core) continue;

    if (start > lastIndex) {
      segments.push({ kind: 'text', text: text.slice(lastIndex, start) });
    }

    if (match[2] && !match[1]) {
      segments.push({ kind: 'email', text: core, href: `mailto:${core}` });
    } else {
      const href = /^https?:\/\//i.test(core) ? core : `https://${core}`;
      segments.push({ kind: 'url', text: core, href });
    }

    if (trailing) {
      segments.push({ kind: 'text', text: trailing });
    }
    lastIndex = start + rawMatched.length;
  }

  if (lastIndex < text.length) {
    segments.push({ kind: 'text', text: text.slice(lastIndex) });
  }
  return segments;
}

export function extractMediaLinksFromText(text: string): DetectedChatLink[] {
  const segs = splitTextWithLinks(text);
  const seen = new Set<string>();
  const results: DetectedChatLink[] = [];
  for (const s of segs) {
    if (s.kind !== 'url' || !s.href) continue;
    if (seen.has(s.href)) continue;
    seen.add(s.href);
    results.push(classifyUrl(s.href));
  }
  return results.slice(0, 3);
}

export function stripRenderedUrlsFromText(text: string, renderedLinks: DetectedChatLink[]): string {
  if (!text || renderedLinks.length === 0) return text;
  const hideSet = new Set<string>();
  for (const l of renderedLinks) {
    if (!isRenderedMediaLink(l)) continue;
    if (l.raw) hideSet.add(l.raw.toLowerCase());
    if (l.href) hideSet.add(l.href.toLowerCase());
  }
  if (hideSet.size === 0) return text;

  const segs = splitTextWithLinks(text);
  const kept = segs
    .filter((s) => {
      if (s.kind !== 'url') return true;
      const t = s.text.toLowerCase();
      const h = (s.href || '').toLowerCase();
      return !hideSet.has(t) && !hideSet.has(h);
    })
    .map((s) => s.text)
    .join('');

  return kept.replace(/\n{3,}/g, '\n\n').trim();
}

export function RichMessageText({
  text,
  lightBubble,
  onOpenBibleRef,
}: {
  text: string;
  lightBubble: boolean;
  onOpenBibleRef?: (target: BibleRefTarget) => void;
}) {
  const segments = splitTextWithLinks(text);
  const linkClass = lightBubble
    ? 'underline underline-offset-2 text-emerald-800 dark:text-[#7dd3fc] hover:opacity-80 break-all font-medium'
    : 'underline underline-offset-2 text-white/95 hover:opacity-80 break-all font-medium';

  return (
    <>
      {segments.map((seg, i) => {
        if (seg.kind === 'email' && seg.href) {
          return (
            <a
              key={i}
              href={seg.href}
              className={`inline-flex items-center gap-0.5 ${linkClass}`}
              onClick={(e) => e.stopPropagation()}
            >
              <Mail className="h-3 w-3 inline shrink-0" />
              {seg.text}
            </a>
          );
        }
        if (seg.kind === 'url' && seg.href) {
          return (
            <a
              key={i}
              href={seg.href}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
              onClick={(e) => e.stopPropagation()}
            >
              {seg.text}
            </a>
          );
        }
        if (onOpenBibleRef) {
          return (
            <span key={i}>
              {parseBibleRefSegments(seg.text).map((bs, bi) =>
                bs.kind === 'ref' && bs.target ? (
                  <button
                    key={bi}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenBibleRef(bs.target!);
                    }}
                    className={`inline font-medium underline underline-offset-2 ${
                      lightBubble
                        ? 'text-[var(--accent)] decoration-[var(--accent)]/60'
                        : 'text-white decoration-white/80'
                    }`}
                  >
                    {bs.text}
                  </button>
                ) : (
                  <span key={bi}>{bs.text}</span>
                ),
              )}
            </span>
          );
        }
        return <span key={i}>{seg.text}</span>;
      })}
    </>
  );
}

/**
 * In-app rich media renderer for Chat links:
 * - Zero old PiP/Float icons and zero external Open/YouTube/Drive pop-out buttons on chat media.
 * - Direct inline controls on every video: Audio Mode (Headphones), 9:16/16:9 orientation, and Fullscreen (Maximize).
 * - Automatically detects YouTube Shorts & TikTok as vertical 9:16.
 * - Sandbox prevents iframe taps from jumping out to YouTube/Drive apps.
 * - Automatically resolves SoundCloud shortlinks, Apple Music, and ANY webpage via /api/resolve-embed.
 * - Automatically stops inline playback whenever the same item is playing in the Fullscreen/Floating viewer.
 */
export function ChatMediaAttachment({
  link,
  lightBubble,
  backendBaseUrl,
  activeFloatingId,
  onOpenFloating,
  onCloseFloating,
}: {
  link: DetectedChatLink;
  lightBubble: boolean;
  backendBaseUrl?: string;
  activeFloatingId?: string | null;
  onOpenFloating?: (item: ChatFloatingMediaItem) => void;
  onCloseFloating?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [resolvedKind, setResolvedKind] = useState<RichMediaKind>(
    link.isGoogleDrive ? 'video' : link.mediaKind,
  );
  const [resolvedTitle, setResolvedTitle] = useState(link.label);
  const [resolvedEmbedUrl, setResolvedEmbedUrl] = useState(link.embedUrl || '');
  const [resolvedStreamUrl, setResolvedStreamUrl] = useState('');
  const [resolvedDescription, setResolvedDescription] = useState('');
  const [resolvedImage, setResolvedImage] = useState('');
  const [resolvedProvider, setResolvedProvider] = useState(link.provider || link.host);
  const [isAudioEmbed, setIsAudioEmbed] = useState(Boolean(link.isAudioEmbed));
  const [isVertical, setIsVertical] = useState(Boolean(link.isVertical));
  const [canEmbedPage, setCanEmbedPage] = useState(true);
  const [audioOnly, setAudioOnly] = useState(false);
  const [driveFallbackEmbed, setDriveFallbackEmbed] = useState(false);
  const [probingDrive, setProbingDrive] = useState(Boolean(link.isGoogleDrive));
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);

  const itemId = `${link.href}_${resolvedKind === 'document' ? 'doc' : resolvedKind === 'audio' ? 'audio' : 'media'}`;
  const isPlayingInViewer = Boolean(activeFloatingId && activeFloatingId === itemId);

  // Probe Google Drive links via /api/media-probe (native stream first, /preview fallback)
  useEffect(() => {
    if (!link.isGoogleDrive) {
      setProbingDrive(false);
      return;
    }
    let active = true;
    setProbingDrive(true);
    const probe = async () => {
      try {
        const probePath = resolveMediaUrl(
          `/api/media-probe?url=${encodeURIComponent(link.href)}`,
          backendBaseUrl,
        );
        const res = await fetch(probePath);
        if (!res.ok) {
          if (active) setDriveFallbackEmbed(true);
          return;
        }
        const data = (await res.json()) as {
          mimeType?: string;
          mediaType?: string | null;
          fileName?: string;
        };
        if (!active) return;
        const mime = (data.mimeType || '').toLowerCase();
        const kind = (data.mediaType || '').toLowerCase();
        if (data.fileName) setResolvedTitle(data.fileName);
        if (mime.startsWith('image/') || kind === 'image') setResolvedKind('image');
        else if (mime.startsWith('video/') || kind === 'video') setResolvedKind('video');
        else if (mime.startsWith('audio/') || kind === 'audio') setResolvedKind('audio');
        else if (
          mime.includes('pdf') ||
          mime.includes('word') ||
          mime.includes('sheet') ||
          mime.includes('presentation') ||
          kind === 'document'
        ) {
          setResolvedKind('document');
        } else {
          setDriveFallbackEmbed(true);
        }
      } catch {
        if (active) setDriveFallbackEmbed(true);
      } finally {
        if (active) setProbingDrive(false);
      }
    };
    void probe();
    return () => {
      active = false;
    };
  }, [link.href, link.isGoogleDrive, backendBaseUrl]);

  // Universal webpage / SoundCloud shortlink resolver via /api/resolve-embed
  useEffect(() => {
    if (!link.needsResolve || link.isGoogleDrive) return;
    let active = true;
    const resolvePage = async () => {
      try {
        const apiPath = resolveMediaUrl(
          `/api/resolve-embed?url=${encodeURIComponent(link.href)}`,
          backendBaseUrl,
        );
        const res = await fetch(apiPath);
        if (!res.ok) return;
        const data = (await res.json()) as {
          embedUrl?: string;
          mediaUrl?: string;
          mediaType?: string;
          provider?: string;
          title?: string;
          description?: string;
          image?: string;
          isVertical?: boolean;
          canEmbed?: boolean;
        };
        if (!active) return;
        if (data.title) setResolvedTitle(data.title);
        if (data.description) setResolvedDescription(data.description);
        if (data.image) setResolvedImage(data.image);
        if (data.provider) setResolvedProvider(data.provider);
        if (typeof data.isVertical === 'boolean') setIsVertical(data.isVertical);
        if (typeof data.canEmbed === 'boolean') setCanEmbedPage(data.canEmbed);

        if (data.mediaUrl) {
          setResolvedStreamUrl(data.mediaUrl);
          if (data.mediaType === 'audio') setResolvedKind('audio');
          else if (data.mediaType === 'image') setResolvedKind('image');
          else setResolvedKind('video');
          return;
        }
        if (data.embedUrl && data.mediaType !== 'webpage') {
          setResolvedEmbedUrl(data.embedUrl);
          setResolvedKind('embed');
          if (data.mediaType === 'audio') setIsAudioEmbed(true);
          return;
        }
        if (data.embedUrl && data.mediaType === 'webpage') {
          setResolvedEmbedUrl(data.embedUrl);
        }
      } catch {
        // Keep clean fallback card
      }
    };
    void resolvePage();
    return () => {
      active = false;
    };
  }, [link.href, link.needsResolve, link.isGoogleDrive, backendBaseUrl]);

  const cardSurface = lightBubble
    ? 'bg-black/[0.045] dark:bg-black/25 border border-black/10 dark:border-white/10'
    : 'bg-white/15 border border-white/20';

  const mediaSrc =
    resolvedStreamUrl ||
    (link.isGoogleDrive
      ? resolveMediaUrl(`/api/media-proxy?url=${encodeURIComponent(link.href)}`, backendBaseUrl)
      : link.href);
  const openHref = /^https?:\/\//i.test(link.raw) ? link.raw : link.href;

  const openViewer = (
    kind: ChatFloatingMediaItem['kind'],
    opts?: { fullscreen?: boolean; audio?: boolean; overrideEmbed?: string },
  ) => {
    if (!onOpenFloating) return;
    let startTimeSec = 0;
    if (videoRef.current && Number.isFinite(videoRef.current.currentTime)) {
      startTimeSec = videoRef.current.currentTime;
      videoRef.current.pause();
    }
    onOpenFloating({
      id: itemId,
      kind,
      title: resolvedTitle,
      src: mediaSrc,
      openHref,
      embedUrl: opts?.overrideEmbed || resolvedEmbedUrl || link.drivePreviewUrl,
      altEmbedUrl: link.altEmbedUrl,
      drivePreviewUrl: link.drivePreviewUrl,
      provider: resolvedProvider,
      isOfficeDoc: link.isOfficeDoc,
      isPdf: link.isPdf,
      isVertical,
      isAudioEmbed,
      initialFullscreen: opts?.fullscreen ?? true,
      initialAudioOnly: opts?.audio ?? audioOnly,
      initialAspect: isVertical ? '9:16' : kind === 'document' ? 'doc' : '16:9',
      startTimeSec,
    });
  };

  // Single-active-media handoff: while playing in Fullscreen/Floating mode, stop inline player immediately!
  if (isPlayingInViewer) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onCloseFloating?.();
        }}
        className={`mt-1 w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs ${cardSurface}`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <Play className="h-3.5 w-3.5 text-emerald-500 shrink-0 fill-current" />
          <span className="truncate font-medium">Playing in floating / full screen</span>
        </span>
        <span className="text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
          Return
        </span>
      </button>
    );
  }

  const videoBoxClass = isVertical
    ? 'w-full max-w-[240px] aspect-[9/16] max-h-[420px] mx-auto bg-black'
    : 'w-full aspect-video min-w-[235px] bg-black';

  // Reusable clean inline controls bar directly on every video (NO external link, NO old PiP icon!)
  const renderVideoControlsBar = (viewerKind: 'embed' | 'video', overrideEmbed?: string) => (
    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
      <span className="truncate inline-flex items-center gap-1 opacity-85 min-w-0">
        {audioOnly ? <Headphones className="h-3 w-3 shrink-0 text-emerald-500" /> : <Film className="h-3 w-3 shrink-0" />}
        <span className="truncate">{resolvedTitle}</span>
      </span>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setAudioOnly((p) => !p);
          }}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
            audioOnly
              ? 'bg-emerald-600 text-white'
              : 'bg-black/10 dark:bg-white/15 hover:bg-black/20 dark:hover:bg-white/25'
          }`}
          title={audioOnly ? 'Show video' : 'Play as audio'}
          aria-label={audioOnly ? 'Show video' : 'Play as audio'}
        >
          {audioOnly ? <Video className="h-3 w-3" /> : <Headphones className="h-3 w-3" />}
          <span>{audioOnly ? 'Video' : 'Audio'}</span>
        </button>

        {!audioOnly && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsVertical((p) => !p);
            }}
            className="rounded-full bg-black/10 dark:bg-white/15 hover:bg-black/20 dark:hover:bg-white/25 px-1.5 py-0.5 text-[10px] font-bold tabular-nums"
            title="Switch between horizontal (16:9) and vertical (9:16)"
            aria-label="Toggle video orientation"
          >
            {isVertical ? '9:16' : '16:9'}
          </button>
        )}

        {onOpenFloating && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openViewer(viewerKind, { fullscreen: !audioOnly, audio: audioOnly, overrideEmbed });
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/10 dark:bg-white/15 hover:bg-black/20 dark:hover:bg-white/25"
            title="Full screen"
            aria-label="Full screen"
          >
            <Maximize className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  // Embedded players (YouTube, Vimeo, SoundCloud, Spotify, Apple Music, TikTok, Mixcloud, Dailymotion, Archive.org, discovered embeds)
  if (resolvedKind === 'embed' && resolvedEmbedUrl) {
    const iframeFrameClass = audioOnly
      ? 'w-px h-px opacity-0 pointer-events-none absolute'
      : isAudioEmbed
        ? 'w-full h-[152px] border-0'
        : `${videoBoxClass} border-0`;

    return (
      <div className={`mt-1 rounded-xl overflow-hidden relative ${cardSurface}`}>
        {audioOnly && (
          <div className="px-3 py-2.5 flex items-center gap-2.5 bg-gradient-to-r from-emerald-950/60 to-slate-900/60 text-white">
            <div className="h-8 w-8 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
              <Headphones className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">{resolvedTitle}</p>
              <p className="text-[10px] text-emerald-300">Audio Mode · Playing in app</p>
            </div>
          </div>
        )}
        <iframe
          src={resolvedEmbedUrl}
          title={resolvedProvider || 'Embedded media'}
          sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"
          className={iframeFrameClass}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          loading="lazy"
        />
        {!isAudioEmbed ? (
          renderVideoControlsBar('embed', resolvedEmbedUrl)
        ) : (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1 text-[11px]">
            <span className="truncate opacity-80">{resolvedTitle}</span>
            {onOpenFloating && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openViewer('embed', { fullscreen: false, audio: false, overrideEmbed: resolvedEmbedUrl });
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/10 dark:bg-white/15 hover:bg-black/20"
                title="Expand player"
                aria-label="Expand player"
              >
                <Maximize className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // Google Drive fallback preview iframe (only used if native /api/media-proxy fails; sandboxed to stay inside app!)
  if (link.isGoogleDrive && (driveFallbackEmbed || (mediaFailed && link.drivePreviewUrl)) && link.drivePreviewUrl) {
    return (
      <div className={`mt-1 rounded-xl overflow-hidden relative ${cardSurface}`}>
        {audioOnly && (
          <div className="px-3 py-2.5 flex items-center gap-2.5 bg-gradient-to-r from-emerald-950/60 to-slate-900/60 text-white">
            <div className="h-8 w-8 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
              <Headphones className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">{resolvedTitle}</p>
              <p className="text-[10px] text-emerald-300">Audio Mode · Playing in app</p>
            </div>
          </div>
        )}
        <iframe
          src={link.drivePreviewUrl}
          title={resolvedTitle}
          sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"
          className={audioOnly ? 'w-px h-px opacity-0 pointer-events-none absolute' : `${videoBoxClass} border-0`}
          allow="autoplay; fullscreen"
          allowFullScreen
          loading="lazy"
        />
        {renderVideoControlsBar('embed', link.drivePreviewUrl)}
      </div>
    );
  }

  // Inline Image
  if (resolvedKind === 'image' && !mediaFailed) {
    return (
      <>
        <div
          className="mt-1 rounded-xl overflow-hidden relative group cursor-pointer"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxOpen(true);
          }}
        >
          <img
            src={mediaSrc}
            alt={resolvedTitle}
            loading="lazy"
            onError={() => {
              if (link.drivePreviewUrl) setDriveFallbackEmbed(true);
              else setMediaFailed(true);
            }}
            className="max-h-72 w-full object-cover rounded-xl bg-black/10"
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxOpen(true);
            }}
            className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white opacity-90 hover:opacity-100"
            aria-label="Full screen image"
          >
            <Maximize className="h-3.5 w-3.5" />
          </button>
        </div>
        {lightboxOpen && (
          <div
            className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center p-4"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxOpen(false);
            }}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxOpen(false);
              }}
              className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              aria-label="Close image preview"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={mediaSrc}
              alt={resolvedTitle}
              className="max-h-[88vh] max-w-full rounded-xl object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        )}
      </>
    );
  }

  // Inline Native Video (direct MP4/WebM, Google Drive /api/media-proxy stream, or extracted webpage stream!)
  if (resolvedKind === 'video' && (!probingDrive || !link.isGoogleDrive)) {
    return (
      <div className={`mt-1 rounded-xl overflow-hidden relative ${cardSurface}`}>
        {audioOnly && (
          <div className="px-3 py-2 flex items-center gap-2 bg-gradient-to-r from-emerald-950/60 to-slate-900/60 text-white">
            <Headphones className="h-4 w-4 text-emerald-300 shrink-0" />
            <span className="text-[11px] font-medium truncate">Audio Mode active</span>
          </div>
        )}
        <video
          ref={videoRef}
          controls
          controlsList="nodownload"
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth > 0 && v.videoHeight > 0) {
              setIsVertical(v.videoHeight > v.videoWidth);
            }
          }}
          onError={() => {
            if (link.drivePreviewUrl) setDriveFallbackEmbed(true);
            else setMediaFailed(true);
          }}
          className={
            audioOnly
              ? 'w-full h-10 bg-slate-900'
              : isVertical
                ? 'w-full max-w-[240px] max-h-[420px] mx-auto bg-black rounded-t-xl'
                : 'w-full max-h-64 min-w-[228px] bg-black rounded-t-xl'
          }
        >
          <source src={mediaSrc} />
        </video>
        {renderVideoControlsBar('video')}
      </div>
    );
  }

  // Inline Native Audio
  if (resolvedKind === 'audio' && !mediaFailed) {
    return (
      <div className={`mt-1 rounded-xl p-2.5 space-y-1.5 min-w-[225px] ${cardSurface}`}>
        <div className="flex items-center gap-1.5 text-xs font-medium min-w-0">
          <Headphones className="h-3.5 w-3.5 shrink-0 opacity-85" />
          <span className="truncate">{resolvedTitle}</span>
        </div>
        <audio
          controls
          controlsList="nodownload"
          preload="metadata"
          src={mediaSrc}
          onError={() => {
            if (link.drivePreviewUrl) setDriveFallbackEmbed(true);
            else setMediaFailed(true);
          }}
          className="w-full h-9"
        />
      </div>
    );
  }

  // While probing Google Drive, show compact loading skeleton
  if (link.isGoogleDrive && probingDrive) {
    return (
      <div className={`mt-1 rounded-xl px-3 py-3 text-xs opacity-80 min-w-[210px] ${cardSurface}`}>
        Loading Google Drive preview…
      </div>
    );
  }

  // PDF / Office Document Card (in-app viewer via Maximize icon!)
  if (resolvedKind === 'document') {
    const canViewDoc = Boolean(resolvedEmbedUrl || link.drivePreviewUrl || link.isPdf || link.isOfficeDoc);
    return (
      <div className={`mt-1 flex items-center gap-2.5 rounded-xl px-3 py-2.5 min-w-[220px] ${cardSurface}`}>
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 shrink-0">
          <FileText className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold truncate">{resolvedTitle}</p>
          <p className="text-[10px] opacity-70 truncate">
            {link.isOfficeDoc ? 'Office Document' : link.isPdf ? 'PDF Document' : 'Document'} · {link.host}
          </p>
        </div>
        {canViewDoc && onOpenFloating && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openViewer('document', { fullscreen: true, audio: false, overrideEmbed: link.drivePreviewUrl || resolvedEmbedUrl });
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 hover:bg-emerald-700 text-white shrink-0"
            title="View document"
            aria-label="View document"
          >
            <Maximize className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  }

  // Rich Webpage Card (opens inside in-app viewer when frameable, or keeps clean clickable card if site restricts framing)
  return (
    <div
      onClick={(e) => {
        if (canEmbedPage && resolvedEmbedUrl && onOpenFloating) {
          e.stopPropagation();
          openViewer('document', { fullscreen: true, audio: false, overrideEmbed: resolvedEmbedUrl });
        }
      }}
      className={`mt-1 rounded-xl overflow-hidden transition-opacity hover:opacity-95 ${
        canEmbedPage && resolvedEmbedUrl && onOpenFloating ? 'cursor-pointer' : ''
      } ${cardSurface}`}
    >
      {resolvedImage && (
        <img
          src={resolvedImage}
          alt={resolvedTitle}
          loading="lazy"
          className="w-full max-h-36 object-cover bg-black/10"
        />
      )}
      <div className="flex items-center gap-2.5 px-3 py-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300 shrink-0">
          <Globe className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold truncate">{resolvedTitle}</p>
          {resolvedDescription && (
            <p className="text-[10.5px] opacity-75 line-clamp-2 leading-snug">{resolvedDescription}</p>
          )}
          <p className="text-[10px] opacity-65 truncate">
            {resolvedProvider}
            {!canEmbedPage ? ' · Site blocks in-app framing' : ''}
          </p>
        </div>
        {canEmbedPage && resolvedEmbedUrl && onOpenFloating ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openViewer('document', { fullscreen: true, audio: false, overrideEmbed: resolvedEmbedUrl });
            }}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/10 dark:bg-white/15 shrink-0"
            title="Open in app"
            aria-label="Open in app"
          >
            <Maximize className="h-3.5 w-3.5" />
          </button>
        ) : (
          <a
            href={openHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="rounded-full bg-black/10 dark:bg-white/15 px-2.5 py-1 text-[10px] font-semibold shrink-0"
          >
            Open
          </a>
        )}
      </div>
    </div>
  );
}
