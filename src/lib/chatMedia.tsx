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
  X,
} from 'lucide-react';
import { resolveMediaLink } from './mediaLinkResolver';
import { parseBibleRefSegments, type BibleRefTarget } from './bibleRefParser';

export type RichMediaKind = 'image' | 'video' | 'audio' | 'embed' | 'document' | 'link';

export interface DetectedChatLink {
  raw: string;
  href: string;
  kind: 'url' | 'email';
  mediaKind: RichMediaKind;
  label: string;
  host: string;
  embedUrl?: string;
  drivePreviewUrl?: string;
  isGoogleDrive?: boolean;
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
const DOC_EXT_RE = /\.(pdf|docx?|xlsx?|pptx?|epub|txt|csv|rtf|zip|rar|7z|apk)(\?|#|$)/i;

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
  const isGoogleDrive = host === 'drive.google.com' || host === 'drive.usercontent.google.com';
  const resolved = resolveMediaLink(href);

  // Embedded platforms (YouTube, Vimeo, SoundCloud, Spotify, Dailymotion)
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

  // Google Drive files -> probed dynamically at render time (video/audio/image/pdf)
  if (isGoogleDrive && resolved.converted) {
    return {
      raw: rawHref,
      href: resolved.url,
      kind: 'url',
      mediaKind: 'link',
      label: 'Google Drive file',
      host,
      drivePreviewUrl: resolved.embedUrl,
      isGoogleDrive: true,
      provider: 'Google Drive',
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
    return {
      raw: rawHref,
      href: checkTarget,
      kind: 'url',
      mediaKind: 'document',
      label: getFileLabel(checkTarget),
      host,
      provider: resolved.provider,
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
 * Automatically renders images, videos, audio, YouTube/Vimeo/SoundCloud/Spotify embeds,
 * Google Drive files (via existing /api/media-probe + /api/media-proxy), and document cards.
 */
export function ChatMediaAttachment({
  link,
  lightBubble,
}: {
  link: DetectedChatLink;
  lightBubble: boolean;
}) {
  const [resolvedKind, setResolvedKind] = useState<RichMediaKind>(link.mediaKind);
  const [resolvedTitle, setResolvedTitle] = useState(link.label);
  const [driveFallbackEmbed, setDriveFallbackEmbed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);

  // Dynamically probe Google Drive links via the app's existing server endpoint
  useEffect(() => {
    if (!link.isGoogleDrive) return;
    let active = true;
    const probe = async () => {
      try {
        const res = await fetch(`/api/media-probe?url=${encodeURIComponent(link.href)}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          mimeType?: string;
          mediaType?: string;
          fileName?: string;
          kind?: string;
        };
        if (!active) return;
        const mime = (data.mimeType || '').toLowerCase();
        const kind = (data.mediaType || data.kind || '').toLowerCase();
        if (data.fileName) setResolvedTitle(data.fileName);
        if (mime.startsWith('image/')) setResolvedKind('image');
        else if (mime.startsWith('video/') || kind === 'video') setResolvedKind('video');
        else if (mime.startsWith('audio/') || kind === 'audio') setResolvedKind('audio');
        else if (mime.includes('pdf') || kind === 'document') setResolvedKind('document');
      } catch {
        // Leave as link / preview card
      }
    };
    void probe();
    return () => {
      active = false;
    };
  }, [link.href, link.isGoogleDrive]);

  const cardSurface = lightBubble
    ? 'bg-black/[0.045] dark:bg-black/25 border border-black/10 dark:border-white/10'
    : 'bg-white/15 border border-white/20';

  const mediaSrc = link.isGoogleDrive
    ? `/api/media-proxy?url=${encodeURIComponent(link.href)}`
    : link.href;
  const openHref = /^https?:\/\//i.test(link.raw) ? link.raw : link.href;

  // Embedded players (YouTube, Vimeo, SoundCloud, Spotify, Dailymotion)
  if (resolvedKind === 'embed' && link.embedUrl) {
    const isAudioEmbed = link.provider === 'SoundCloud' || link.provider === 'Spotify';
    return (
      <div className={`mt-1.5 rounded-xl overflow-hidden ${cardSurface}`}>
        <iframe
          src={link.embedUrl}
          title={link.provider || 'Embedded media'}
          className={`w-full border-0 ${isAudioEmbed ? 'h-[152px]' : 'aspect-video min-w-[230px]'}`}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          loading="lazy"
        />
      </div>
    );
  }

  // Inline Image
  if (resolvedKind === 'image' && !mediaFailed) {
    return (
      <>
        <div className="mt-1.5 rounded-xl overflow-hidden relative group cursor-pointer" onClick={() => setLightboxOpen(true)}>
          <img
            src={mediaSrc}
            alt={resolvedTitle}
            loading="lazy"
            onError={() => setMediaFailed(true)}
            className="max-h-72 w-full object-cover rounded-xl bg-black/10"
          />
          <button
            type="button"
            className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white opacity-85 hover:opacity-100"
            aria-label="Open image"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
        {lightboxOpen && (
          <div
            className="fixed inset-0 z-[90] bg-black/90 flex items-center justify-center p-4"
            onClick={() => setLightboxOpen(false)}
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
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
  if (resolvedKind === 'video') {
    if ((mediaFailed || driveFallbackEmbed) && link.drivePreviewUrl) {
      return (
        <div className={`mt-1.5 rounded-xl overflow-hidden ${cardSurface}`}>
          <iframe
            src={link.drivePreviewUrl}
            title={resolvedTitle}
            className="w-full aspect-video min-w-[230px] border-0"
            allow="autoplay; fullscreen"
            allowFullScreen
          />
        </div>
      );
    }
    return (
      <div className={`mt-1.5 rounded-xl overflow-hidden ${cardSurface}`}>
        <video
          controls
          playsInline
          preload="metadata"
          onError={() => {
            if (link.drivePreviewUrl) setDriveFallbackEmbed(true);
            else setMediaFailed(true);
          }}
          className="w-full max-h-64 min-w-[220px] bg-black rounded-t-xl"
        >
          <source src={mediaSrc} />
        </video>
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
          <span className="truncate inline-flex items-center gap-1 opacity-85">
            <Film className="h-3 w-3 shrink-0" />
            {resolvedTitle}
          </span>
          <a
            href={openHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-semibold shrink-0 hover:underline"
            onClick={(e) => e.stopPropagation()}
          >
            Open
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    );
  }

  // Inline Audio
  if (resolvedKind === 'audio' && !mediaFailed) {
    return (
      <div className={`mt-1.5 rounded-xl p-2.5 space-y-1.5 min-w-[220px] ${cardSurface}`}>
        <div className="flex items-center gap-2 text-xs font-medium">
          <Headphones className="h-3.5 w-3.5 shrink-0 opacity-85" />
          <span className="truncate">{resolvedTitle}</span>
        </div>
        <audio
          controls
          preload="metadata"
          src={mediaSrc}
          onError={() => setMediaFailed(true)}
          className="w-full h-9"
        />
      </div>
    );
  }

  // PDF / Document Card
  if (resolvedKind === 'document') {
    return (
      <a
        href={openHref}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className={`mt-1.5 flex items-center gap-2.5 rounded-xl px-3 py-2.5 transition-opacity hover:opacity-90 ${cardSurface}`}
      >
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 shrink-0">
          <FileText className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold truncate">{resolvedTitle}</p>
          <p className="text-[10px] opacity-70 truncate">Document · {link.host}</p>
        </div>
        <ExternalLink className="h-3.5 w-3.5 opacity-70 shrink-0" />
      </a>
    );
  }

  // Default Rich Link / Google Drive preview card
  return (
    <a
      href={openHref}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`mt-1.5 flex items-center gap-2.5 rounded-xl px-3 py-2 transition-opacity hover:opacity-90 ${cardSurface}`}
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
