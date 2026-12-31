import { useEffect, useState } from 'react';
import {
  ExternalLink,
  FileText,
  Film,
  Globe,
  Headphones,
  Image as ImageIcon,
  Mail,
  Maximize2,
  PictureInPicture2,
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
  provider?: string;
}

const KNOWN_TLDS =
  'com|org|net|edu|gov|io|co|app|dev|me|tv|info|biz|xyz|site|online|live|media|church|bible|faith|audio|video|music|cloud|store|shop|blog|news|tech|ai|uk|us|ca|au|de|fr|es|it|nl|ch|se|no|dk|fi|pl|br|mx|in|jp|kr|cn|sg|ug|ke|tz|rw|ng|gh|za|zm|zw|eg|et|eu|int|mil|pro|name|mobi|asia|africa|link|click|page|world|life|today|love|space|studio|design|email|support|help|plus|one|top|club|fun|work|run|zip';

// Matches full URLs, emails, www. links, or bare domains ending in major TLDs
const RICH_LINK_REGEX = new RegExp(
  [
    // 1. Full URL (http/https)
    `(https?:\\/\\/[^\\s<>'")\\]]+)`,
    // 2. Email address
    `([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})`,
    // 3. www.domain.tld...
    `(\\bwww\\.[a-zA-Z0-9-]+(?:\\.[a-zA-Z0-9-]+)*(?:\\/(?:[^\\s<>'")\\]]*))?)`,
    // 4. Bare domain ending in major TLD (with optional path/query)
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

  // Embedded platforms (YouTube, Vimeo, SoundCloud, Spotify, Dailymotion, OneDrive embed)
  if (resolved.mode === 'embed' && resolved.embedUrl) {
    return {
      raw: rawHref,
      href: resolved.originalUrl,
      kind: 'url',
      mediaKind: 'embed',
      label: resolved.provider,
      host,
      embedUrl: resolved.embedUrl,
      provider: resolved.provider,
    };
  }

  // Google Drive files -> probe via /api/media-probe, with automatic /preview embed fallback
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

  // Internet Archive /details/ pages -> streamable via /api/media-proxy or embedded player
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

  return {
    raw: rawHref,
    href,
    kind: 'url',
    mediaKind: 'link',
    label: getFileLabel(href),
    host,
    provider: host,
  };
}

/**
 * Returns true if the link renders as an inline media player, embed, image, Google Drive viewer, or document card.
 * Those URLs are hidden from the sent bubble text so only the player/card shows (unless extra caption text was typed).
 */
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

    // Skip if inside a word prefix (avoid matching inside file paths/identifiers)
    if (start > 0 && /[a-zA-Z0-9_@/]/.test(text[start - 1])) {
      continue;
    }

    const { core, trailing } = trimTrailingPunctuation(rawMatched);
    if (!core) continue;

    if (start > lastIndex) {
      segments.push({ kind: 'text', text: text.slice(lastIndex, start) });
    }

    if (match[2] && !match[1]) {
      // Email address
      segments.push({
        kind: 'email',
        text: core,
        href: `mailto:${core}`,
      });
    } else {
      const href = /^https?:\/\//i.test(core) ? core : `https://${core}`;
      segments.push({
        kind: 'url',
        text: core,
        href,
      });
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

/**
 * Strips URLs that are already rendered inline as media/embed/player/document attachments
 * so sent bubbles show ONLY the video/audio/image/doc (plus any typed caption text).
 */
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

/**
 * Renders message text with clickable URLs, emails, bare domains, AND Bible references.
 */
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
 * Zero-cost inline rich media renderer for HTTPS links sent in 1-on-1 or Group chats.
 * Automatically renders images, videos, audio, YouTube/Vimeo/SoundCloud/Spotify/Archive embeds,
 * Google Drive files (via /api/media-probe + /api/media-proxy with automatic /preview fallback),
 * PDF/Office document previews, and one-tap Floating Window launch.
 */
export function ChatMediaAttachment({
  link,
  lightBubble,
  backendBaseUrl,
  onOpenFloating,
}: {
  link: DetectedChatLink;
  lightBubble: boolean;
  backendBaseUrl?: string;
  onOpenFloating?: (item: ChatFloatingMediaItem) => void;
}) {
  const [resolvedKind, setResolvedKind] = useState<RichMediaKind>(
    link.isGoogleDrive ? 'video' : link.mediaKind,
  );
  const [resolvedTitle, setResolvedTitle] = useState(link.label);
  const [driveFallbackEmbed, setDriveFallbackEmbed] = useState(false);
  const [probingDrive, setProbingDrive] = useState(Boolean(link.isGoogleDrive));
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);

  // Dynamically probe Google Drive links via /api/media-probe (with backendBaseUrl support for APKs)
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
        if (mime.startsWith('image/') || kind === 'image') {
          setResolvedKind('image');
        } else if (mime.startsWith('video/') || kind === 'video') {
          setResolvedKind('video');
        } else if (mime.startsWith('audio/') || kind === 'audio') {
          setResolvedKind('audio');
        } else if (mime.includes('pdf') || mime.includes('word') || mime.includes('sheet') || mime.includes('presentation') || kind === 'document') {
          setResolvedKind('document');
        } else {
          // Unknown/large/HTML Drive file -> show Google Drive's official embedded preview player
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

  const cardSurface = lightBubble
    ? 'bg-black/[0.045] dark:bg-black/25 border border-black/10 dark:border-white/10'
    : 'bg-white/15 border border-white/20';

  const mediaSrc = link.isGoogleDrive
    ? resolveMediaUrl(`/api/media-proxy?url=${encodeURIComponent(link.href)}`, backendBaseUrl)
    : link.href;
  const openHref = /^https?:\/\//i.test(link.raw) ? link.raw : link.href;

  const triggerFloat = (kind: ChatFloatingMediaItem['kind'], overrideEmbed?: string) => {
    if (!onOpenFloating) return;
    onOpenFloating({
      id: `${link.href}_${kind}`,
      kind,
      title: resolvedTitle,
      src: mediaSrc,
      openHref,
      embedUrl: overrideEmbed || link.embedUrl || link.drivePreviewUrl,
      altEmbedUrl: link.altEmbedUrl,
      drivePreviewUrl: link.drivePreviewUrl,
      provider: link.provider,
      isOfficeDoc: link.isOfficeDoc,
      isPdf: link.isPdf,
    });
  };

  // Embedded players (YouTube, Vimeo, SoundCloud, Spotify, Dailymotion, Internet Archive)
  if (resolvedKind === 'embed' && link.embedUrl) {
    const isAudioEmbed = link.provider === 'SoundCloud' || link.provider === 'Spotify';
    return (
      <div className={`mt-1 rounded-xl overflow-hidden ${cardSurface}`}>
        <iframe
          src={link.embedUrl}
          title={link.provider || 'Embedded media'}
          className={`w-full border-0 ${isAudioEmbed ? 'h-[152px]' : 'aspect-video min-w-[235px]'}`}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          loading="lazy"
        />
        {onOpenFloating && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1 text-[11px]">
            <span className="truncate opacity-80">{resolvedTitle}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerFloat('embed', link.embedUrl);
              }}
              className="inline-flex items-center gap-1 font-semibold shrink-0 hover:underline"
            >
              <PictureInPicture2 className="h-3 w-3" />
              Float
            </button>
          </div>
        )}
      </div>
    );
  }

  // Google Drive universal preview iframe (plays videos w/ HD selector, audios, PDFs, Office docs, images)
  if (link.isGoogleDrive && (driveFallbackEmbed || (mediaFailed && link.drivePreviewUrl)) && link.drivePreviewUrl) {
    return (
      <div className={`mt-1 rounded-xl overflow-hidden ${cardSurface}`}>
        <iframe
          src={link.drivePreviewUrl}
          title={resolvedTitle}
          className="w-full aspect-video min-w-[235px] border-0 bg-black"
          allow="autoplay; fullscreen"
          allowFullScreen
          loading="lazy"
        />
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
          <span className="truncate inline-flex items-center gap-1 opacity-85">
            <Film className="h-3 w-3 shrink-0" />
            {resolvedTitle}
          </span>
          <div className="flex items-center gap-2.5 shrink-0">
            {onOpenFloating && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerFloat('embed', link.drivePreviewUrl);
                }}
                className="inline-flex items-center gap-1 font-semibold hover:underline"
              >
                <PictureInPicture2 className="h-3 w-3" />
                Float
              </button>
            )}
            <a
              href={openHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-semibold hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              Open
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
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
            if (onOpenFloating) triggerFloat('image');
            else setLightboxOpen(true);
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
          <div className="absolute bottom-2 right-2 flex items-center gap-1">
            {onOpenFloating && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerFloat('image');
                }}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white opacity-90 hover:opacity-100"
                aria-label="Open in floating window"
              >
                <PictureInPicture2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxOpen(true);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white opacity-90 hover:opacity-100"
              aria-label="Fullscreen image"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        {lightboxOpen && (
          <div
            className="fixed inset-0 z-[95] bg-black/92 flex items-center justify-center p-4"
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

  // Inline Video
  if (resolvedKind === 'video' && (!probingDrive || !link.isGoogleDrive)) {
    return (
      <div className={`mt-1 rounded-xl overflow-hidden ${cardSurface}`}>
        <video
          controls
          playsInline
          preload="metadata"
          onError={() => {
            if (link.drivePreviewUrl) setDriveFallbackEmbed(true);
            else setMediaFailed(true);
          }}
          className="w-full max-h-64 min-w-[228px] bg-black rounded-t-xl"
        >
          <source src={mediaSrc} />
        </video>
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
          <span className="truncate inline-flex items-center gap-1 opacity-85">
            <Film className="h-3 w-3 shrink-0" />
            {resolvedTitle}
          </span>
          <div className="flex items-center gap-2.5 shrink-0">
            {onOpenFloating && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerFloat('video');
                }}
                className="inline-flex items-center gap-1 font-semibold hover:underline"
              >
                <PictureInPicture2 className="h-3 w-3" />
                Float
              </button>
            )}
            <a
              href={openHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-semibold hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              Open
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </div>
    );
  }

  // Inline Audio
  if (resolvedKind === 'audio' && !mediaFailed) {
    return (
      <div className={`mt-1 rounded-xl p-2.5 space-y-1.5 min-w-[225px] ${cardSurface}`}>
        <div className="flex items-center justify-between gap-2 text-xs font-medium">
          <div className="flex items-center gap-1.5 min-w-0">
            <Headphones className="h-3.5 w-3.5 shrink-0 opacity-85" />
            <span className="truncate">{resolvedTitle}</span>
          </div>
          {onOpenFloating && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerFloat('audio');
              }}
              className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold shrink-0 hover:underline"
            >
              <PictureInPicture2 className="h-3 w-3" />
              Float
            </button>
          )}
        </div>
        <audio
          controls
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

  // While probing Google Drive, show compact loading skeleton (never dead card)
  if (link.isGoogleDrive && probingDrive) {
    return (
      <div className={`mt-1 rounded-xl px-3 py-3 text-xs opacity-80 min-w-[210px] ${cardSurface}`}>
        Loading Google Drive preview…
      </div>
    );
  }

  // PDF / Office Document Card (with one-tap floating viewer!)
  if (resolvedKind === 'document') {
    const canFloatDoc = Boolean(link.embedUrl || link.drivePreviewUrl || link.isPdf || link.isOfficeDoc);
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
        <div className="flex items-center gap-1.5 shrink-0">
          {canFloatDoc && onOpenFloating && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerFloat('document', link.drivePreviewUrl || link.embedUrl);
              }}
              className="rounded-full bg-emerald-600/90 hover:bg-emerald-700 text-white px-2.5 py-1 text-[10.5px] font-semibold inline-flex items-center gap-1"
            >
              <PictureInPicture2 className="h-3 w-3" />
              View
            </button>
          )}
          <a
            href={openHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/10 opacity-80"
            aria-label="Open document externally"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    );
  }

  // Default Rich Link card for regular webpages
  return (
    <a
      href={openHref}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`mt-1 flex items-center gap-2.5 rounded-xl px-3 py-2 transition-opacity hover:opacity-90 ${cardSurface}`}
    >
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300 shrink-0">
        {link.isGoogleDrive ? <ImageIcon className="h-4 w-4" /> : <Globe className="h-4 w-4" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold truncate">{resolvedTitle}</p>
        <p className="text-[10px] opacity-70 truncate">{link.host}</p>
      </div>
      <ExternalLink className="h-3.5 w-3.5 opacity-70 shrink-0" />
    </a>
  );
}
