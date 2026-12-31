export type MediaLinkMode = 'direct' | 'embed' | 'mega' | 'browser';

export interface ResolvedMediaLink {
  originalUrl: string;
  url: string;
  embedUrl?: string;
  mode: MediaLinkMode;
  provider: string;
  converted: boolean;
  inferredMediaType?: 'audio' | 'video' | 'document';
  isVertical?: boolean;
  note?: string;
}

function inferTypeFromUrl(url: string): 'audio' | 'video' | 'document' | undefined {
  if (/\.(mp4|m4v|webm|mov|mkv|3gp|ogv|avi|m3u8)(\?|$|#)/i.test(url)) return 'video';
  if (/\.(pdf|epub|txt|doc|docx)(\?|$|#)/i.test(url)) return 'document';
  if (/\.(mp3|m4a|wav|ogg|aac|flac|opus|m3u|pls)(\?|$|#)/i.test(url)) return 'audio';
  return undefined;
}

function extractGoogleDriveId(parsed: URL): string | null {
  const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
  if (fileMatch) return fileMatch[1];
  const dMatch = parsed.pathname.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (dMatch) return dMatch[1];
  const idParam = parsed.searchParams.get('id');
  if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) return idParam;
  return null;
}

function extractYouTubeId(parsed: URL): string | null {
  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  if (host === 'youtu.be') {
    const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
    if (parsed.pathname === '/watch') {
      const v = parsed.searchParams.get('v');
      return v && /^[a-zA-Z0-9_-]{6,20}$/.test(v) ? v : null;
    }
    const seg = parsed.pathname.match(/^\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{6,20})/);
    if (seg) return seg[1];
  }
  return null;
}

/**
 * Smartly converts share/page links from popular hosting & streaming sites
 * into direct playable URLs or official in-app embeds whenever possible.
 * Never alters `firestore://` or already-direct HTTPS media links.
 */
export function resolveMediaLink(rawInput: string | undefined | null): ResolvedMediaLink {
  const originalUrl = (rawInput || '').trim();
  if (!originalUrl) {
    return { originalUrl: '', url: '', mode: 'direct', provider: 'none', converted: false };
  }
  if (originalUrl.startsWith('firestore://') || originalUrl.startsWith('/')) {
    return {
      originalUrl,
      url: originalUrl,
      mode: 'direct',
      provider: 'app',
      converted: false,
      inferredMediaType: inferTypeFromUrl(originalUrl),
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(originalUrl);
  } catch {
    return {
      originalUrl,
      url: originalUrl,
      mode: 'direct',
      provider: 'custom',
      converted: false,
      inferredMediaType: inferTypeFromUrl(originalUrl),
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { originalUrl, url: '', mode: 'browser', provider: 'unsupported', converted: false };
  }

  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();

  // 1. Google Drive -> direct stream (via proxy) + preview embed fallback
  if (host === 'drive.google.com' || host === 'drive.usercontent.google.com') {
    const fileId = extractGoogleDriveId(parsed);
    if (fileId) {
      const directUrl = `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`;
      const embedUrl = `https://drive.google.com/file/d/${fileId}/preview`;
      return {
        originalUrl,
        url: directUrl,
        embedUrl,
        mode: 'direct',
        provider: 'Google Drive',
        converted: originalUrl !== directUrl,
        note: 'Converted Google Drive link for direct in-app playback (ensure sharing is set to "Anyone with the link").',
      };
    }
  }

  // 2. Dropbox -> force ?raw=1 direct stream
  if (host === 'dropbox.com' || host === 'dl.dropboxusercontent.com') {
    const cloned = new URL(parsed.toString());
    if (host === 'dropbox.com') {
      cloned.searchParams.delete('dl');
      cloned.searchParams.set('raw', '1');
      const convertedUrl = cloned.toString();
      return {
        originalUrl,
        url: convertedUrl,
        mode: 'direct',
        provider: 'Dropbox',
        converted: true,
        inferredMediaType: inferTypeFromUrl(convertedUrl),
        note: 'Converted Dropbox share link to a direct playable stream.',
      };
    }
    return {
      originalUrl,
      url: originalUrl,
      mode: 'direct',
      provider: 'Dropbox',
      converted: false,
      inferredMediaType: inferTypeFromUrl(originalUrl),
    };
  }

  // 3. GitHub blob -> raw.githubusercontent.com direct stream
  if (host === 'github.com') {
    const blobMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (blobMatch) {
      const directUrl = `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}/${blobMatch[3]}`;
      return {
        originalUrl,
        url: directUrl,
        mode: 'direct',
        provider: 'GitHub',
        converted: true,
        inferredMediaType: inferTypeFromUrl(directUrl),
        note: 'Converted GitHub file page to a direct raw media link.',
      };
    }
  }

  // 4. YouTube -> privacy-enhanced in-app embed player (default to highest HD quality, detect Shorts 9:16)
  const ytId = extractYouTubeId(parsed);
  if (ytId) {
    const isShort = /\/shorts\//i.test(parsed.pathname);
    const embedUrl = `https://www.youtube-nocookie.com/embed/${ytId}?rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&vq=hd1080&fs=0`;
    return {
      originalUrl,
      url: originalUrl,
      embedUrl,
      mode: 'embed',
      provider: 'YouTube',
      converted: true,
      inferredMediaType: 'video',
      isVertical: isShort,
      note: isShort
        ? 'YouTube Short plays vertically inside the app player.'
        : 'YouTube videos cannot be extracted as raw files, so this will play embedded right inside the app player.',
    };
  }

  // 5. Vimeo -> official player embed (default to 1080p)
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vm = parsed.pathname.match(/\/(?:video\/)?(\d{5,15})/);
    if (vm) {
      const embedUrl = `https://player.vimeo.com/video/${vm[1]}?quality=1080p`;
      return {
        originalUrl,
        url: originalUrl,
        embedUrl,
        mode: 'embed',
        provider: 'Vimeo',
        converted: host !== 'player.vimeo.com',
        inferredMediaType: 'video',
        note: 'Vimeo video will play embedded right inside the app player.',
      };
    }
  }

  // 6. SoundCloud -> official embed widget
  if (host === 'soundcloud.com' || host === 'on.soundcloud.com') {
    const embedUrl = `https://w.soundcloud.com/player/?url=${encodeURIComponent(originalUrl)}&color=%2310b981&auto_play=false&hide_related=true&show_comments=false&show_user=true`;
    return {
      originalUrl,
      url: originalUrl,
      embedUrl,
      mode: 'embed',
      provider: 'SoundCloud',
      converted: true,
      inferredMediaType: 'audio',
      note: 'SoundCloud track will play embedded right inside the app player.',
    };
  }

  // 7. Spotify -> official embed player
  if (host === 'open.spotify.com') {
    const sp = parsed.pathname.match(/^\/(track|album|playlist|episode|show)\/([a-zA-Z0-9]+)/);
    if (sp) {
      const embedUrl = `https://open.spotify.com/embed/${sp[1]}/${sp[2]}?utm_source=generator`;
      return {
        originalUrl,
        url: originalUrl,
        embedUrl,
        mode: 'embed',
        provider: 'Spotify',
        converted: true,
        inferredMediaType: 'audio',
        note: 'Spotify audio will play embedded inside the app player.',
      };
    }
  }

  // 7b. Apple Music -> official embed player
  if (host === 'music.apple.com' && parsed.pathname.length > 2) {
    const embedUrl = originalUrl.replace(/^https?:\/\/music\.apple\.com\//i, 'https://embed.music.apple.com/');
    return {
      originalUrl,
      url: originalUrl,
      embedUrl,
      mode: 'embed',
      provider: 'Apple Music',
      converted: true,
      inferredMediaType: 'audio',
      note: 'Apple Music track or playlist plays embedded inside the app player.',
    };
  }

  // 7c. TikTok -> official vertical embed player
  if (host === 'tiktok.com' || host === 'm.tiktok.com' || host === 'vt.tiktok.com') {
    const tt = parsed.pathname.match(/\/video\/(\d{6,25})/);
    if (tt) {
      return {
        originalUrl,
        url: originalUrl,
        embedUrl: `https://www.tiktok.com/embed/v2/${tt[1]}`,
        mode: 'embed',
        provider: 'TikTok',
        converted: true,
        inferredMediaType: 'video',
        isVertical: true,
        note: 'TikTok video plays vertically inside the app player.',
      };
    }
  }

  // 7d. Mixcloud -> official audio widget
  if (host === 'mixcloud.com') {
    const embedUrl = `https://www.mixcloud.com/widget/iframe/?hide_cover=1&light=0&feed=${encodeURIComponent(parsed.pathname)}`;
    return {
      originalUrl,
      url: originalUrl,
      embedUrl,
      mode: 'embed',
      provider: 'Mixcloud',
      converted: true,
      inferredMediaType: 'audio',
    };
  }

  // 7e. Streamable / Loom / TED / Twitch / Audiomack
  if (host === 'streamable.com') {
    const sid = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    if (sid && /^[a-zA-Z0-9]+$/.test(sid)) {
      return {
        originalUrl,
        url: originalUrl,
        embedUrl: `https://streamable.com/e/${sid}`,
        mode: 'embed',
        provider: 'Streamable',
        converted: true,
        inferredMediaType: 'video',
      };
    }
  }
  if (host === 'loom.com') {
    const lm = parsed.pathname.match(/\/share\/([a-zA-Z0-9]+)/);
    if (lm) {
      return {
        originalUrl,
        url: originalUrl,
        embedUrl: `https://www.loom.com/embed/${lm[1]}`,
        mode: 'embed',
        provider: 'Loom',
        converted: true,
        inferredMediaType: 'video',
      };
    }
  }
  if (host === 'ted.com' && parsed.pathname.startsWith('/talks/')) {
    return {
      originalUrl,
      url: originalUrl,
      embedUrl: `https://embed.ted.com${parsed.pathname}`,
      mode: 'embed',
      provider: 'TED',
      converted: true,
      inferredMediaType: 'video',
    };
  }
  if (host === 'audiomack.com' && parsed.pathname.split('/').filter(Boolean).length >= 3) {
    return {
      originalUrl,
      url: originalUrl,
      embedUrl: `https://audiomack.com/embed${parsed.pathname}`,
      mode: 'embed',
      provider: 'Audiomack',
      converted: true,
      inferredMediaType: 'audio',
    };
  }

  // 8. OneDrive -> add download=1 where supported
  if (host === 'onedrive.live.com' && parsed.pathname.includes('/embed')) {
    const dlUrl = originalUrl.replace('/embed', '/download');
    return {
      originalUrl,
      url: dlUrl,
      embedUrl: originalUrl,
      mode: 'embed',
      provider: 'OneDrive',
      converted: true,
      note: 'OneDrive link prepared for in-app playback.',
    };
  }
  if (host === '1drv.ms' || host === 'onedrive.live.com') {
    return {
      originalUrl,
      url: originalUrl,
      mode: 'direct',
      provider: 'OneDrive',
      converted: false,
      note: 'OneDrive link prepared for in-app streaming. For fastest playback, prefer Internet Archive, Dropbox (raw=1), or Google Drive.',
    };
  }

  // 9. Mega.nz (end-to-end encrypted — no browser <audio>/<video> can decrypt raw URLs)
  if (host === 'mega.nz' || host === 'mega.co.nz') {
    return {
      originalUrl,
      url: originalUrl,
      mode: 'mega',
      provider: 'MEGA',
      converted: false,
      note: 'MEGA encrypts every file, so apps cannot stream it as a raw audio/video link. Use Internet Archive, Dropbox, or Google Drive for direct in-app playback.',
    };
  }

  // 10. Internet Archive direct download / details
  if (host === 'archive.org') {
    if (parsed.pathname.startsWith('/details/')) {
      const itemId = parsed.pathname.replace('/details/', '').split('/')[0];
      const embedUrl = `https://archive.org/embed/${encodeURIComponent(itemId)}`;
      return {
        originalUrl,
        url: originalUrl,
        embedUrl,
        mode: 'direct',
        provider: 'Internet Archive',
        converted: true,
        note: 'Internet Archive item will be resolved to its direct video/audio stream inside the app player.',
      };
    }
    return {
      originalUrl,
      url: originalUrl,
      mode: 'direct',
      provider: 'Internet Archive',
      converted: false,
      inferredMediaType: inferTypeFromUrl(originalUrl),
    };
  }

  // 11. Dailymotion -> embed (default to 1080p)
  if (host === 'dailymotion.com' || host === 'dai.ly') {
    const dm = host === 'dai.ly'
      ? parsed.pathname.match(/^\/([a-zA-Z0-9]+)/)
      : parsed.pathname.match(/^\/video\/([a-zA-Z0-9]+)/);
    if (dm) {
      return {
        originalUrl,
        url: originalUrl,
        embedUrl: `https://www.dailymotion.com/embed/video/${dm[1]}?quality=1080`,
        mode: 'embed',
        provider: 'Dailymotion',
        converted: true,
        inferredMediaType: 'video',
        note: 'Dailymotion video will play embedded right inside the app player.',
      };
    }
  }

  // 12. Direct stream / radio / audio / video / PDF file URL
  return {
    originalUrl,
    url: originalUrl,
    mode: 'direct',
    provider: host,
    converted: false,
    inferredMediaType: inferTypeFromUrl(originalUrl),
  };
}

export type VideoQualityChoice = 'max' | '2160' | '1440' | '1080' | '720' | '480' | '360';

/**
 * Updates supported embed player URLs (YouTube, Vimeo, Dailymotion) with the chosen quality hint.
 * Defaults to highest quality (1080p).
 */
export function applyEmbedQuality(
  embedUrl: string | undefined,
  provider: string | undefined,
  quality: VideoQualityChoice,
): string | undefined {
  if (!embedUrl) return embedUrl;
  try {
    const u = new URL(embedUrl);
    if (provider === 'YouTube') {
      const vqMap: Record<VideoQualityChoice, string> = {
        max: 'hd1080',
        '2160': 'highres',
        '1440': 'hd1440',
        '1080': 'hd1080',
        '720': 'hd720',
        '480': 'large',
        '360': 'medium',
      };
      u.searchParams.set('vq', vqMap[quality] || 'hd1080');
      return u.toString();
    }
    if (provider === 'Vimeo') {
      const qMap: Record<VideoQualityChoice, string> = {
        max: '1080p',
        '2160': '2160p',
        '1440': '1440p',
        '1080': '1080p',
        '720': '720p',
        '480': '540p',
        '360': '360p',
      };
      u.searchParams.set('quality', qMap[quality] || '1080p');
      return u.toString();
    }
    if (provider === 'Dailymotion') {
      const qMap: Record<VideoQualityChoice, string> = {
        max: '1080',
        '2160': '1080',
        '1440': '1080',
        '1080': '1080',
        '720': '720',
        '480': '480',
        '360': '380',
      };
      u.searchParams.set('quality', qMap[quality] || '1080');
      return u.toString();
    }
    return embedUrl;
  } catch {
    return embedUrl;
  }
}
