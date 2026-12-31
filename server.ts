import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import multer from 'multer';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import JSZip from 'jszip';
import 'dotenv/config';

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const UPLOADS_DIR = path.resolve(ROOT_DIR, 'uploads');
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Load Firebase projectId without TS import attributes so `node server.ts` works natively.
let firebaseProjectId = 'leafy-airfoil-g4cnq';
try {
  const cfgRaw = fs.readFileSync(path.resolve(ROOT_DIR, 'firebase-applet-config.json'), 'utf-8');
  const cfg = JSON.parse(cfgRaw) as { projectId?: string };
  if (cfg.projectId) {
    firebaseProjectId = cfg.projectId;
  }
} catch {
  // Fallback to default configured projectId above
}

const DEFAULT_OWNER_EMAIL = 'bruicetalentampereza@gmail.com';
const OWNER_EMAIL = (process.env.OWNER_EMAIL || DEFAULT_OWNER_EMAIL).trim().toLowerCase();

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

interface AuthedRequest extends Request {
  authUser?: {
    uid: string;
    email: string;
    emailVerified: boolean;
  };
}

async function verifyOwner(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sign in required to manage uploaded files.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'Missing authentication token.' });
      return;
    }
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${firebaseProjectId}`,
      audience: firebaseProjectId,
    });
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
    const emailVerified = payload.email_verified === true;
    const uid = typeof payload.sub === 'string' ? payload.sub : '';

    if (!uid || !emailVerified || email !== OWNER_EMAIL) {
      res.status(403).json({ error: 'Only the verified app owner can upload or remove files.' });
      return;
    }
    req.authUser = { uid, email, emailVerified };
    next();
  } catch (err) {
    console.error('Auth verification error:', err instanceof Error ? err.message : String(err));
    res.status(401).json({ error: 'Invalid or expired sign-in token.' });
  }
}

const ALLOWED_EXTENSIONS: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.lrc': 'text/plain; charset=utf-8',
  '.epub': 'application/epub+zip',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = Object.prototype.hasOwnProperty.call(ALLOWED_EXTENSIONS, ext) ? ext : '';
    const uniqueName = `${Date.now()}-${crypto.randomUUID()}${safeExt}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_EXTENSIONS, ext)) {
      cb(new Error(`Unsupported file format (${ext || 'unknown'}). Allowed: audio, video, PDF, text/subtitles, EPUB, and images.`));
      return;
    }
    cb(null, true);
  },
});

function resolveSafeUploadPath(filename: string): string | null {
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
  if (filename.includes('..')) return null;
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

function sanitizeDownloadName(name: string, fallback: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._ -]/g, '').trim().slice(0, 120);
  return cleaned || fallback;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json({ ok: true, ownerConfigured: Boolean(OWNER_EMAIL) });
  });

  // Protected owner file upload
  app.post('/api/upload', verifyOwner, (req: AuthedRequest, res: Response) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'Upload failed.';
        res.status(400).json({ error: message });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No file was received.' });
        return;
      }
      const ext = path.extname(req.file.filename).toLowerCase();
      const mimeType = ALLOWED_EXTENSIONS[ext] || req.file.mimetype || 'application/octet-stream';
      const originalName = sanitizeDownloadName(req.file.originalname || req.file.filename, req.file.filename);
      const encodedOriginal = encodeURIComponent(originalName);

      res.status(201).json({
        fileName: req.file.filename,
        originalName,
        mimeType,
        sizeBytes: req.file.size,
        mediaUrl: `/api/media/${req.file.filename}`,
        downloadUrl: `/api/download/${req.file.filename}?name=${encodedOriginal}`,
      });
    });
  });

  // Media streaming endpoint with HTTP Range support for precise audio/video seeking
  app.get('/api/media/:filename', (req: Request, res: Response) => {
    const fileName = String(req.params.filename || '');
    const filePath = resolveSafeUploadPath(fileName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Media file not found.' });
      return;
    }
    const stat = fs.statSync(filePath);
    const totalSize = stat.size;
    const ext = path.extname(fileName).toLowerCase();
    const contentType = ALLOWED_EXTENSIONS[ext] || 'application/octet-stream';

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length');

    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Number.parseInt(match[2], 10) : totalSize - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const safeEnd = Math.min(end, totalSize - 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${totalSize}`);
      res.setHeader('Content-Length', safeEnd - start + 1);
      fs.createReadStream(filePath, { start, end: safeEnd }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', totalSize);
    fs.createReadStream(filePath).pipe(res);
  });

  // Attachment download endpoint for users saving files to their Android device
  app.get('/api/download/:filename', (req: Request, res: Response) => {
    const fileName = String(req.params.filename || '');
    const filePath = resolveSafeUploadPath(fileName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const requestedName = typeof req.query.name === 'string' ? req.query.name : fileName;
    const safeName = sanitizeDownloadName(requestedName, fileName);
    const ext = path.extname(fileName).toLowerCase();
    const contentType = ALLOWED_EXTENSIONS[ext] || 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Access-Control-Allow-Origin', '*');
    fs.createReadStream(filePath).pipe(res);
  });

  // Protected owner delete media endpoint
  app.delete('/api/media/:filename', verifyOwner, (req: AuthedRequest, res: Response) => {
    const fileName = String(req.params.filename || '');
    const filePath = resolveSafeUploadPath(fileName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    fs.unlinkSync(filePath);
    res.json({ deleted: true, fileName });
  });

  // List uploaded files (owner-only) for management & cleanup
  app.get('/api/uploads', verifyOwner, (_req: AuthedRequest, res: Response) => {
    try {
      const files = fs.readdirSync(UPLOADS_DIR)
        .filter((name) => /^[a-zA-Z0-9._-]+$/.test(name))
        .map((name) => {
          const full = path.resolve(UPLOADS_DIR, name);
          const st = fs.statSync(full);
          const ext = path.extname(name).toLowerCase();
          return {
            fileName: name,
            sizeBytes: st.size,
            mimeType: ALLOWED_EXTENSIONS[ext] || 'application/octet-stream',
            uploadedAt: st.mtime.toISOString(),
            mediaUrl: `/api/media/${name}`,
            downloadUrl: `/api/download/${name}`,
          };
        })
        .sort((a, b) => (a.uploadedAt < b.uploadedAt ? 1 : -1));
      res.json({ files });
    } catch {
      res.status(500).json({ error: 'Could not read uploads directory.' });
    }
  });

  // Helper to recursively add a directory to a JSZip folder
  function addDirToZip(zipFolder: JSZip, localDir: string, baseRelative = ''): void {
    const entries = fs.readdirSync(localDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(localDir, entry.name);
      const relPath = baseRelative ? `${baseRelative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        addDirToZip(zipFolder, fullPath, relPath);
      } else if (entry.isFile()) {
        zipFolder.file(relPath, fs.readFileSync(fullPath));
      }
    }
  }

  // Download a standalone, 100% offline-bundled Capacitor Android APK Kit (.zip)
  // Bundles the compiled dist/ app directly into www/ with NO remote server.url.
  app.get('/api/export-android-kit', async (req: Request, res: Response) => {
    try {
      const rawAppName = typeof req.query.appName === 'string' ? req.query.appName.trim().slice(0, 48) : 'Selah';
      const safeAppName = rawAppName.replace(/[^a-zA-Z0-9 -]/g, '') || 'Selah';
      const rawPkg = typeof req.query.packageId === 'string' ? req.query.packageId.trim() : 'com.selah.dailyprayer';
      const safePkg = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,4}$/.test(rawPkg) ? rawPkg : 'com.selah.dailyprayer';

      if (!fs.existsSync(DIST_DIR) || !fs.existsSync(path.resolve(DIST_DIR, 'index.html'))) {
        res.status(500).json({ error: 'Compiled web bundle (dist/) not found. Please build the app first.' });
        return;
      }

      const zip = new JSZip();

      zip.file(
        'package.json',
        JSON.stringify(
          {
            name: safePkg.replace(/\./g, '-'),
            version: '2.0.0',
            private: true,
            scripts: {
              'cap:add': 'npx cap add android',
              'cap:sync': 'npx cap sync android',
              'cap:open': 'npx cap open android',
              'build:apk': 'cd android && ./gradlew assembleDebug',
            },
            dependencies: {
              '@capacitor/android': '^6.1.2',
              '@capacitor/cli': '^6.1.2',
              '@capacitor/core': '^6.1.2',
            },
          },
          null,
          2,
        ),
      );

      // CRITICAL: No server.url! App loads 100% locally from bundled www/ inside the APK.
      zip.file(
        'capacitor.config.json',
        JSON.stringify(
          {
            appId: safePkg,
            appName: safeAppName,
            webDir: 'www',
            server: {
              androidScheme: 'https',
            },
            android: {
              backgroundColor: '#1a73e8',
              allowMixedContent: false,
            },
          },
          null,
          2,
        ),
      );

      const wwwFolder = zip.folder('www');
      if (wwwFolder) {
        addDirToZip(wwwFolder, DIST_DIR);
      }

      const iconFiles = ['icon.svg', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'];
      for (const name of iconFiles) {
        const iconPath = path.resolve(PUBLIC_DIR, name);
        if (fs.existsSync(iconPath)) {
          zip.file(`icons/${name}`, fs.readFileSync(iconPath));
        }
      }

      // Full native Android permissions & system PiP/Overlay template
      zip.file(
        'android-template/AndroidManifest.permissions.xml',
        `<?xml version="1.0" encoding="utf-8"?>
<!-- Merge these permissions & activity flags into android/app/src/main/AndroidManifest.xml after running "npx cap add android" -->
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.INTERNET" />
  <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
  <uses-permission android:name="android.permission.WAKE_LOCK" />
  <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
  <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
  <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />
  <!-- Display over other apps / Floating Window -->
  <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
  <!-- Camera, Microphone & Contacts -->
  <uses-permission android:name="android.permission.CAMERA" />
  <uses-permission android:name="android.permission.RECORD_AUDIO" />
  <uses-permission android:name="android.permission.READ_CONTACTS" />
  <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
  <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
  <!-- Full Media & Internal Storage Access -->
  <uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />
  <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />
  <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />
  <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
  <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
  <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />

  <!-- Add these attributes to <activity android:name=".MainActivity"> for real floating Picture-in-Picture over other apps: -->
  <!--
    android:supportsPictureInPicture="true"
    android:resizeableActivity="true"
    android:configChanges="screenSize|smallestScreenSize|screenLayout|orientation|keyboardHidden|keyboard|locale|fontScale|uiMode"
  -->
</manifest>
`,
      );

      zip.file(
        '.github/workflows/build-android-apk.yml',
        `name: Build Offline Android APK

on:
  workflow_dispatch:
  push:
    branches: [ main ]

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Setup Java 17
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'

      - name: Install Capacitor & Generate Android Project
        run: |
          npm install
          npx cap add android
          if [ -f icons/pwa-512x512.png ]; then
            for dir in mipmap-mdpi mipmap-hdpi mipmap-xhdpi mipmap-xxhdpi mipmap-xxxhdpi; do
              mkdir -p "android/app/src/main/res/$dir"
              cp icons/pwa-512x512.png "android/app/src/main/res/$dir/ic_launcher.png"
              cp icons/pwa-512x512.png "android/app/src/main/res/$dir/ic_launcher_round.png"
              cp icons/pwa-512x512.png "android/app/src/main/res/$dir/ic_launcher_foreground.png"
            done
          fi
          npx cap sync android

      - name: Build Standalone Debug APK
        run: |
          cd android
          chmod +x gradlew
          ./gradlew assembleDebug

      - name: Upload APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: ${safeAppName.replace(/\s+/g, '-')}-offline-apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
`,
      );

      zip.file(
        'BUILD_APK_README.md',
        `# Building Your Standalone Offline Android APK for ${safeAppName}

This kit bundles the **entire compiled ${safeAppName} app** locally inside \`www/\` with **NO remote \`server.url\`**.
It installs as a real standalone Android app that opens instantaneously **even with zero internet / Airplane Mode** — showing the full interface, all 6 Material You themes, Daily Examen, Lectio Divina, Breath Prayer, Journal, Quotes bank, and 8 built-in synced template sessions. Online uploaded content syncs automatically whenever connected.

## Option 1: Build in GitHub Actions (No Android Studio needed)
1. Push the unzipped contents of this kit (including \`www/\`, \`capacitor.config.json\`, \`package.json\`, \`icons/\`, and \`.github/\`) to your GitHub repository.
2. Open the **Actions** tab and wait for **Build Offline Android APK** to turn green (~3 minutes).
3. Download **${safeAppName.replace(/\s+/g, '-')}-offline-apk** and install \`app-debug.apk\` on your Android phone.

## Option 2: Build Locally with Android Studio
\`\`\`bash
npm install
npx cap add android
npx cap sync android
npx cap open android
\`\`\`
Then click **Build > Build Bundle(s) / APK(s) > Build APK(s)**.

## Streaming Uploaded Media Files From a Deployed Server
Firestore and built-in offline templates work out of the box inside the APK. If you upload custom MP3/MP4/PDF files to a deployed backend server, enter that public server URL in **Settings → Remote Media Server** inside the app.
`,
      );

      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      const zipName = `${safeAppName.replace(/\s+/g, '-').toLowerCase()}-offline-android-apk-kit.zip`;
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
      res.send(buffer);
    } catch (err) {
      console.error('Export Android kit error:', err instanceof Error ? err.message : String(err));
      res.status(500).json({ error: 'Failed to generate offline Android APK project kit.' });
    }
  });

  // ---------- Safe SSRF-guarded helpers for In-App Browser & Offline Media ----------
  const isPrivateIp = (ip: string): boolean => {
    if (net.isIPv4(ip)) {
      const [a, b] = ip.split('.').map(Number);
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
      return false;
    }
    if (net.isIPv6(ip)) {
      const lower = ip.toLowerCase();
      if (lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
        return true;
      }
      if (lower.startsWith('::ffff:')) {
        return isPrivateIp(lower.slice(7));
      }
    }
    return false;
  };

  const assertSafePublicUrl = async (rawUrl: string): Promise<URL> => {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Only http and https URLs are allowed.');
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
      throw new Error('Blocked internal host.');
    }
    if (net.isIP(host)) {
      if (isPrivateIp(host)) throw new Error('Blocked private IP address.');
      return parsed;
    }
    const records = await dns.lookup(host, { all: true });
    if (!records.length) throw new Error('Could not resolve host.');
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        throw new Error('Blocked private network address.');
      }
    }
    return parsed;
  };

  const fetchSafeFollowingRedirects = async (initialUrl: string, maxRedirects = 5): Promise<{ resp: globalThis.Response; finalUrl: string }> => {
    let current = initialUrl;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      await assertSafePublicUrl(current);
      const resp = await fetch(current, {
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
          Accept: '*/*',
        },
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) return { resp, finalUrl: current };
        current = new URL(loc, current).href;
        continue;
      }
      return { resp, finalUrl: current };
    }
    throw new Error('Too many redirects.');
  };

  interface ArchiveQualityOption {
    id: string;
    label: string;
    height: number;
    sizeBytes: number;
    url: string;
  }

  const resolveArchiveMediaOptions = async (itemId: string): Promise<{
    videos: ArchiveQualityOption[];
    audioUrl: string;
  }> => {
    const metaUrl = `https://archive.org/metadata/${encodeURIComponent(itemId)}`;
    await assertSafePublicUrl(metaUrl);
    const metaResp = await fetch(metaUrl, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/126.0.0.0' } });
    if (!metaResp.ok) return { videos: [], audioUrl: '' };
    const meta = (await metaResp.json()) as {
      files?: { name?: string; format?: string; size?: string; height?: string | number; width?: string | number }[];
    };
    const files = Array.isArray(meta.files) ? meta.files : [];

    const rawVideos = files
      .filter((f) => f.name && /\.(mp4|m4v|webm)$/i.test(f.name))
      .map((f) => {
        const name = f.name as string;
        const sizeBytes = Number(f.size || 0) || 0;
        let height = Number(f.height || 0) || 0;
        if (!height) {
          const hm = name.match(/(?:^|[^0-9])(2160|1440|1080|720|540|480|360|240)p?(?:[^0-9]|$)/i);
          if (hm) height = Number(hm[1]);
        }
        const url = `https://archive.org/download/${encodeURIComponent(itemId)}/${name.split('/').map(encodeURIComponent).join('/')}`;
        const isDerivative = /\.ia\.mp4$/i.test(name);
        return { name, height, sizeBytes, url, isDerivative };
      })
      // Sort highest resolution first, then larger file size (higher bitrate), preferring original non-derivative MP4s
      .sort((a, b) => {
        if (b.height !== a.height) return b.height - a.height;
        if (a.isDerivative !== b.isDerivative) return a.isDerivative ? 1 : -1;
        return b.sizeBytes - a.sizeBytes;
      });

    // Deduplicate by resolution label while preserving highest bitrate file for each tier
    const seen = new Set<string>();
    const videos: ArchiveQualityOption[] = [];
    for (const v of rawVideos) {
      const label = v.height >= 2160 ? '4K' : v.height > 0 ? `${v.height}p` : videos.length === 0 ? 'Original' : `Alt ${videos.length + 1}`;
      const dedupKey = v.height > 0 ? String(v.height) : v.name;
      if (v.height > 0 && seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      videos.push({
        id: v.height > 0 ? String(v.height) : 'max',
        label,
        height: v.height,
        sizeBytes: v.sizeBytes,
        url: v.url,
      });
    }

    const audioFile = files.find((f) => f.name && /\.(mp3|m4a|ogg|opus|wav)$/i.test(f.name));
    const audioUrl = audioFile?.name
      ? `https://archive.org/download/${encodeURIComponent(itemId)}/${audioFile.name.split('/').map(encodeURIComponent).join('/')}`
      : '';

    return { videos, audioUrl };
  };

  // Shared CORS helper so downloaded Android APKs (https://localhost) can seek & stream cross-origin without preflight errors
  const applyCorsHeaders = (res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length, Content-Type');
  };

  app.options(['/api/media-proxy', '/api/media-qualities', '/api/resolve-embed'], (_req: Request, res: Response) => {
    applyCorsHeaders(res);
    res.status(204).end();
  });

  // Return available video quality options (highest quality first) for multi-resolution sources (e.g. Internet Archive)
  app.get('/api/media-qualities', async (req: Request, res: Response) => {
    applyCorsHeaders(res);
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url parameter.', options: [] });
      return;
    }
    try {
      await assertSafePublicUrl(rawUrl);
      const itemMatch = rawUrl.match(/^https?:\/\/(?:www\.)?archive\.org\/details\/([^/?#]+)/i);
      if (itemMatch?.[1]) {
        const { videos } = await resolveArchiveMediaOptions(itemMatch[1]);
        res.json({ options: videos });
        return;
      }
      res.json({ options: [] });
    } catch {
      res.json({ options: [] });
    }
  });

  // Resolve official embed URLs for SoundCloud AND any public webpage exposing oEmbed, twitter:player, og:video, or an embeddable player iframe
  app.get('/api/resolve-embed', async (req: Request, res: Response) => {
    applyCorsHeaders(res);
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url parameter.', embedUrl: '' });
      return;
    }
    try {
      await assertSafePublicUrl(rawUrl);
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();

      // Helper: safely follow redirects
      const resolveFinal = async (start: string): Promise<string> => {
        let current = start;
        for (let hop = 0; hop <= 5; hop++) {
          await assertSafePublicUrl(current);
          const r = await fetch(current, {
            method: 'GET',
            redirect: 'manual',
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            },
          });
          if (r.status >= 300 && r.status < 400) {
            const loc = r.headers.get('location');
            if (!loc) break;
            current = new URL(loc, current).href;
            continue;
          }
          break;
        }
        return current;
      };

      // Helper: safely extract HTML attribute/meta value
      const decodeHtml = (s: string) =>
        s
          .replace(/&amp;/g, '&')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .trim();

      // 1. SoundCloud (incl. on.soundcloud.com short links) via official oEmbed
      if (host === 'soundcloud.com' || host === 'on.soundcloud.com' || host === 'm.soundcloud.com') {
        const target = await resolveFinal(rawUrl);
        const oembedUrl = `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(target)}`;
        const oeResp = await fetch(oembedUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 Chrome/126.0.0.0' },
        });
        if (oeResp.ok) {
          const data = (await oeResp.json()) as { html?: string; title?: string; thumbnail_url?: string };
          const srcMatch = data.html?.match(/src=["']([^"']+)["']/i);
          if (srcMatch?.[1]) {
            res.json({
              embedUrl: decodeHtml(srcMatch[1]),
              provider: 'SoundCloud',
              mediaType: 'audio',
              title: data.title || 'SoundCloud',
              image: data.thumbnail_url || '',
              canEmbed: true,
            });
            return;
          }
        }
      }

      // 2. Apple Music -> official embed.music.apple.com player
      if (host === 'music.apple.com') {
        const embedUrl = rawUrl.replace(/^https?:\/\/music\.apple\.com\//i, 'https://embed.music.apple.com/');
        if (/^https:\/\/embed\.music\.apple\.com\/.+/i.test(embedUrl)) {
          res.json({
            embedUrl,
            provider: 'Apple Music',
            mediaType: 'audio',
            title: 'Apple Music',
            canEmbed: true,
          });
          return;
        }
      }

      // 3. Universal webpage discovery (oEmbed, twitter:player, og:video/audio, <video>/<audio>, JSON-LD, <iframe>, metadata, frameability)
      const finalUrl = await resolveFinal(rawUrl);
      await assertSafePublicUrl(finalUrl);
      const finalParsed = new URL(finalUrl);
      const finalHost = finalParsed.hostname.replace(/^www\./i, '').toLowerCase();

      // Re-check SoundCloud / Apple Music after shortlink redirects
      if (finalHost === 'soundcloud.com' || finalHost === 'm.soundcloud.com') {
        try {
          const oembedUrl = `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(finalUrl)}`;
          const oeResp = await fetch(oembedUrl, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/126.0.0.0' } });
          if (oeResp.ok) {
            const data = (await oeResp.json()) as { html?: string; title?: string; thumbnail_url?: string };
            const srcMatch = data.html?.match(/src=["']([^"']+)["']/i);
            if (srcMatch?.[1]) {
              res.json({
                embedUrl: decodeHtml(srcMatch[1]),
                provider: 'SoundCloud',
                mediaType: 'audio',
                title: data.title || 'SoundCloud',
                image: data.thumbnail_url || '',
                canEmbed: true,
              });
              return;
            }
          }
        } catch {
          // continue
        }
      }

      if (finalHost === 'music.apple.com') {
        res.json({
          embedUrl: finalUrl.replace(/^https?:\/\/music\.apple\.com\//i, 'https://embed.music.apple.com/'),
          provider: 'Apple Music',
          mediaType: 'audio',
          title: 'Apple Music',
          canEmbed: true,
        });
        return;
      }

      const pageResp = await fetch(finalUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,*/*',
        },
      });
      const xfo = (pageResp.headers.get('x-frame-options') || '').toLowerCase();
      const csp = (pageResp.headers.get('content-security-policy') || '').toLowerCase();
      const blocksFrame =
        xfo.includes('deny') ||
        xfo.includes('sameorigin') ||
        /frame-ancestors\s+(?:'none'|'self')/.test(csp);
      const canEmbed = !blocksFrame && pageResp.ok;

      const contentType = (pageResp.headers.get('content-type') || '').toLowerCase();
      if (pageResp.ok && (contentType.startsWith('video/') || contentType.startsWith('audio/') || contentType.startsWith('image/'))) {
        const mType = contentType.startsWith('video/') ? 'video' : contentType.startsWith('audio/') ? 'audio' : 'image';
        res.json({
          embedUrl: '',
          mediaUrl: finalUrl,
          mediaType: mType,
          provider: finalHost,
          title: finalParsed.pathname.split('/').filter(Boolean).pop() || finalHost,
          canEmbed: true,
        });
        return;
      }

      if (pageResp.ok && contentType.includes('text/html')) {
        const html = (await pageResp.text()).slice(0, 350_000);

        const title = decodeHtml(
          html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
            html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i)?.[1] ||
            html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ||
            '',
        ).slice(0, 140);

        const description = decodeHtml(
          html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
            html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
            '',
        ).slice(0, 220);

        const rawImage =
          html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
          html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
          '';
        let image = '';
        if (rawImage) {
          try {
            image = new URL(decodeHtml(rawImage), finalUrl).href;
          } catch {
            image = '';
          }
        }

        const isVertical =
          /\/shorts\//i.test(finalUrl) ||
          /tiktok\.com/i.test(finalHost) ||
          (() => {
            const w = Number.parseInt(html.match(/property=["']og:video:width["'][^>]+content=["'](\d+)["']/i)?.[1] || '', 10);
            const h = Number.parseInt(html.match(/property=["']og:video:height["'][^>]+content=["'](\d+)["']/i)?.[1] || '', 10);
            return Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > w;
          })();

        // 3a. Direct playable stream extraction (og:video / og:audio / twitter:player:stream / <video>/<audio>/<source> / JSON-LD contentUrl)
        const directCandidates: { url: string; mediaType: 'video' | 'audio' }[] = [];
        const addDirect = (raw: string | undefined, kind: 'video' | 'audio') => {
          if (!raw) return;
          const clean = decodeHtml(raw);
          if (!clean || /^blob:|^data:/i.test(clean)) return;
          try {
            const abs = new URL(clean, finalUrl).href;
            if (!/^https?:\/\//i.test(abs)) return;
            if (/\.(mp4|m4v|webm|mov|m3u8)(\?|#|$)/i.test(abs)) {
              directCandidates.push({ url: abs, mediaType: 'video' });
            } else if (/\.(mp3|m4a|wav|ogg|aac|flac|opus)(\?|#|$)/i.test(abs)) {
              directCandidates.push({ url: abs, mediaType: 'audio' });
            } else if (kind === 'audio' && /stream|listen|radio|podcast|audio/i.test(abs)) {
              directCandidates.push({ url: abs, mediaType: 'audio' });
            }
          } catch {
            // skip
          }
        };

        for (const m of html.matchAll(/<meta[^>]+property=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/gi)) addDirect(m[1], 'video');
        for (const m of html.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url|:url)?["']/gi)) addDirect(m[1], 'video');
        for (const m of html.matchAll(/<meta[^>]+property=["']og:audio(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/gi)) addDirect(m[1], 'audio');
        for (const m of html.matchAll(/<meta[^>]+name=["']twitter:player:stream["'][^>]+content=["']([^"']+)["']/gi)) addDirect(m[1], 'video');
        for (const m of html.matchAll(/<(?:video|source)[^>]+src=["']([^"']+)["']/gi)) addDirect(m[1], 'video');
        for (const m of html.matchAll(/<audio[^>]+src=["']([^"']+)["']/gi)) addDirect(m[1], 'audio');
        for (const m of html.matchAll(/"contentUrl"\s*:\s*"([^"]+)"/gi)) addDirect(m[1].replace(/\\\//g, '/'), 'video');

        if (directCandidates.length > 0) {
          res.json({
            embedUrl: '',
            mediaUrl: directCandidates[0].url,
            mediaType: directCandidates[0].mediaType,
            provider: finalHost,
            title,
            description,
            image,
            isVertical,
            canEmbed,
          });
          return;
        }

        // 3b. <link rel="alternate" type="application/json+oembed" href="...">
        const oeLinkMatch =
          html.match(/<link[^>]+type=["']application\/json\+oembed["'][^>]+href=["']([^"']+)["']/i) ||
          html.match(/<link[^>]+href=["']([^"']+)["'][^>]+type=["']application\/json\+oembed["']/i);
        if (oeLinkMatch?.[1]) {
          try {
            const oeEndpoint = new URL(decodeHtml(oeLinkMatch[1]), finalUrl).href;
            await assertSafePublicUrl(oeEndpoint);
            const oeResp = await fetch(oeEndpoint, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/126.0.0.0' } });
            if (oeResp.ok) {
              const oeData = (await oeResp.json()) as { html?: string; provider_name?: string; title?: string; thumbnail_url?: string; width?: number; height?: number; type?: string };
              const iframeSrc = oeData.html?.match(/src=["']([^"']+)["']/i)?.[1];
              if (iframeSrc && /^https?:\/\//i.test(iframeSrc)) {
                const oeVertical = Boolean(oeData.width && oeData.height && oeData.height > oeData.width);
                res.json({
                  embedUrl: decodeHtml(iframeSrc),
                  provider: oeData.provider_name || finalHost,
                  mediaType: oeData.type === 'video' ? 'video' : /audio|music|sound/i.test(oeData.provider_name || '') ? 'audio' : 'embed',
                  title: oeData.title || title,
                  description,
                  image: oeData.thumbnail_url || image,
                  isVertical: isVertical || oeVertical,
                  canEmbed: true,
                });
                return;
              }
            }
          } catch {
            // Continue to meta/iframe checks
          }
        }

        // 3c. twitter:player
        const metaPlayer =
          html.match(/<meta[^>]+name=["']twitter:player["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
          html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:player["']/i)?.[1];
        if (metaPlayer) {
          const abs = new URL(decodeHtml(metaPlayer), finalUrl).href;
          if (/^https?:\/\//i.test(abs)) {
            res.json({
              embedUrl: abs,
              provider: finalHost,
              mediaType: 'video',
              title,
              description,
              image,
              isVertical,
              canEmbed: true,
            });
            return;
          }
        }

        // 3d. First legitimate media <iframe> (skip trackers/ads/captchas)
        const skipIframeRe = /googletagmanager|doubleclick|googlesyndication|facebook\.com\/tr|recaptcha|hcaptcha|analytics|ads\.|adservice|cookie|consent|ns\.html|about:blank/i;
        for (const m of html.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi)) {
          const rawSrc = m[1] ? decodeHtml(m[1]) : '';
          if (!rawSrc || skipIframeRe.test(rawSrc)) continue;
          try {
            const abs = new URL(rawSrc, finalUrl).href;
            if (/^https:\/\//i.test(abs)) {
              res.json({
                embedUrl: abs,
                provider: finalHost,
                mediaType: 'embed',
                title,
                description,
                image,
                isVertical,
                canEmbed: true,
              });
              return;
            }
          } catch {
            // skip invalid URL
          }
        }

        // 3e. Return rich metadata & whether this webpage permits in-app iframe viewing
        res.json({
          embedUrl: canEmbed ? finalUrl : '',
          provider: finalHost,
          mediaType: 'webpage',
          title,
          description,
          image,
          canEmbed,
        });
        return;
      }

      res.json({ embedUrl: '', provider: finalHost, canEmbed: false });
    } catch {
      res.json({ embedUrl: '', provider: '', canEmbed: false });
    }
  });

  // Helper to extract filename from Content-Disposition header
  function extractFilenameFromDisposition(disposition: string | null): string {
    if (!disposition) return '';
    const utf8Match = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
    if (utf8Match?.[1]) {
      try {
        return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
      } catch {
        return utf8Match[1].trim();
      }
    }
    const plainMatch = disposition.match(/filename\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i);
    return (plainMatch?.[1] || plainMatch?.[2] || plainMatch?.[3] || '').trim();
  }

  function inferMimeFromFilenameOrUrl(nameOrUrl: string, fallbackHint?: string): string {
    const lower = nameOrUrl.toLowerCase();
    if (/\.(mp4|m4v)(\?|$|#)/.test(lower) || lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
    if (/\.(webm)(\?|$|#)/.test(lower) || lower.endsWith('.webm')) return 'video/webm';
    if (/\.(mov)(\?|$|#)/.test(lower) || lower.endsWith('.mov')) return 'video/quicktime';
    if (/\.(mkv)(\?|$|#)/.test(lower) || lower.endsWith('.mkv')) return 'video/x-matroska';
    if (/\.(3gp)(\?|$|#)/.test(lower) || lower.endsWith('.3gp')) return 'video/3gpp';
    if (/\.(ogv)(\?|$|#)/.test(lower) || lower.endsWith('.ogv')) return 'video/ogg';
    if (/\.(avi)(\?|$|#)/.test(lower) || lower.endsWith('.avi')) return 'video/x-msvideo';
    if (/\.(mp3)(\?|$|#)/.test(lower) || lower.endsWith('.mp3')) return 'audio/mpeg';
    if (/\.(m4a)(\?|$|#)/.test(lower) || lower.endsWith('.m4a')) return 'audio/mp4';
    if (/\.(aac)(\?|$|#)/.test(lower) || lower.endsWith('.aac')) return 'audio/aac';
    if (/\.(ogg|opus)(\?|$|#)/.test(lower) || lower.endsWith('.ogg') || lower.endsWith('.opus')) return 'audio/ogg';
    if (/\.(wav)(\?|$|#)/.test(lower) || lower.endsWith('.wav')) return 'audio/wav';
    if (/\.(flac)(\?|$|#)/.test(lower) || lower.endsWith('.flac')) return 'audio/flac';
    if (/\.(jpe?g)(\?|$|#)/.test(lower) || lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (/\.(png)(\?|$|#)/.test(lower) || lower.endsWith('.png')) return 'image/png';
    if (/\.(webp)(\?|$|#)/.test(lower) || lower.endsWith('.webp')) return 'image/webp';
    if (/\.(gif)(\?|$|#)/.test(lower) || lower.endsWith('.gif')) return 'image/gif';
    if (/\.(bmp)(\?|$|#)/.test(lower) || lower.endsWith('.bmp')) return 'image/bmp';
    if (/\.(avif)(\?|$|#)/.test(lower) || lower.endsWith('.avif')) return 'image/avif';
    if (/\.(svg)(\?|$|#)/.test(lower) || lower.endsWith('.svg')) return 'image/svg+xml';
    if (/\.(pdf)(\?|$|#)/.test(lower) || lower.endsWith('.pdf')) return 'application/pdf';
    if (/\.(docx)(\?|$|#)/.test(lower) || lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (/\.(doc)(\?|$|#)/.test(lower) || lower.endsWith('.doc')) return 'application/msword';
    if (/\.(xlsx)(\?|$|#)/.test(lower) || lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (/\.(xls)(\?|$|#)/.test(lower) || lower.endsWith('.xls')) return 'application/vnd.ms-excel';
    if (/\.(pptx)(\?|$|#)/.test(lower) || lower.endsWith('.pptx')) return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    if (/\.(ppt)(\?|$|#)/.test(lower) || lower.endsWith('.ppt')) return 'application/vnd.ms-powerpoint';
    if (/\.(csv)(\?|$|#)/.test(lower) || lower.endsWith('.csv')) return 'text/csv';
    if (/\.(txt)(\?|$|#)/.test(lower) || lower.endsWith('.txt')) return 'text/plain';
    if (/\.(epub)(\?|$|#)/.test(lower) || lower.endsWith('.epub')) return 'application/epub+zip';
    if (fallbackHint === 'audio') return 'audio/mpeg';
    if (fallbackHint === 'image') return 'image/jpeg';
    if (fallbackHint === 'document') return 'application/pdf';
    return 'application/octet-stream';
  }

  function inferMediaTypeFromMimeOrName(mime: string, fileName: string): 'image' | 'video' | 'audio' | 'document' | null {
    const m = mime.toLowerCase();
    const f = fileName.toLowerCase();
    if (m.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/.test(f)) return 'image';
    if (m.startsWith('video/') || /\.(mp4|m4v|webm|mov|mkv|3gp|ogv|avi|m3u8)$/.test(f)) return 'video';
    if (m.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|flac|opus|weba)$/.test(f)) return 'audio';
    if (
      m === 'application/pdf' ||
      m.includes('wordprocessingml') ||
      m.includes('spreadsheetml') ||
      m.includes('presentationml') ||
      m === 'application/msword' ||
      m === 'application/vnd.ms-excel' ||
      m === 'application/vnd.ms-powerpoint' ||
      m === 'text/plain' ||
      m === 'text/csv' ||
      m === 'application/rtf' ||
      m === 'application/epub+zip' ||
      /\.(pdf|epub|txt|doc|docx|xls|xlsx|ppt|pptx|csv|rtf|odt|ods|odp|zip|rar|7z|apk)$/.test(f)
    ) {
      return 'document';
    }
    return null;
  }

  // Lightweight probe endpoint to detect real mediaType (video vs audio) & filename for Google Drive / extensionless links
  app.options('/api/media-probe', (_req: Request, res: Response) => {
    applyCorsHeaders(res);
    res.status(204).end();
  });

  app.get('/api/media-probe', async (req: Request, res: Response) => {
    applyCorsHeaders(res);
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url parameter.' });
      return;
    }
    try {
      const fetchHeadish = async (startUrl: string): Promise<{ r: globalThis.Response; finalUrl: string }> => {
        let url = startUrl;
        let lastResp: globalThis.Response | null = null;
        for (let hop = 0; hop <= 6; hop++) {
          await assertSafePublicUrl(url);
          const r = await fetch(url, {
            redirect: 'manual',
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
              Accept: '*/*',
              Range: 'bytes=0-1',
            },
          });
          if (r.status >= 300 && r.status < 400) {
            const loc = r.headers.get('location');
            if (r.body) void r.body.cancel().catch(() => {});
            if (!loc) {
              lastResp = r;
              break;
            }
            url = new URL(loc, url).href;
            continue;
          }
          lastResp = r;
          break;
        }
        if (!lastResp) throw new Error('Too many redirects.');
        return { r: lastResp, finalUrl: url };
      };

      let { r, finalUrl } = await fetchHeadish(rawUrl);
      let ct = (r.headers.get('content-type') || '').toLowerCase();
      let disp = r.headers.get('content-disposition');
      let fileName = extractFilenameFromDisposition(disp);

      // Follow Google Drive virus-scan confirmation form if HTML came back
      const isDrive = /drive\.google\.com|drive\.usercontent\.google\.com|googleusercontent\.com/i.test(finalUrl) ||
        /drive\.google\.com|drive\.usercontent\.google\.com/i.test(rawUrl);
      if (ct.includes('text/html') && isDrive) {
        const html = await r.text();
        let nextUrl = '';
        const formMatch = html.match(/<form[^>]+action=["']([^"']+)["'][^>]*>([\s\S]*?)<\/form>/i);
        if (formMatch?.[1]) {
          try {
            const actionUrl = new URL(formMatch[1].replace(/&amp;/g, '&'), finalUrl);
            for (const im of formMatch[2].matchAll(/<input[^>]+name=["']([^"']+)["'][^>]*value=["']([^"']*)["'][^>]*>/gi)) {
              actionUrl.searchParams.set(im[1], im[2].replace(/&amp;/g, '&'));
            }
            for (const im of formMatch[2].matchAll(/<input[^>]+value=["']([^"']*)["'][^>]*name=["']([^"']+)["'][^>]*>/gi)) {
              if (!actionUrl.searchParams.has(im[2])) actionUrl.searchParams.set(im[2], im[1].replace(/&amp;/g, '&'));
            }
            if (!actionUrl.searchParams.has('confirm')) actionUrl.searchParams.set('confirm', 't');
            nextUrl = actionUrl.toString();
          } catch {
            nextUrl = '';
          }
        }
        // Fallback: grab filename from Google Drive HTML title/notice if present
        const htmlFileMatch = html.match(/class=["']uc-name-size["'][^>]*>\s*<a[^>]*>([^<]+)<\/a>/i) ||
          html.match(/<title>([^<]+?)\s*-\s*Google Drive<\/title>/i);
        if (htmlFileMatch?.[1] && !fileName) {
          fileName = htmlFileMatch[1].trim();
        }
        if (nextUrl) {
          const followed = await fetchHeadish(nextUrl);
          r = followed.r;
          finalUrl = followed.finalUrl;
          ct = (r.headers.get('content-type') || '').toLowerCase();
          disp = r.headers.get('content-disposition');
          fileName = extractFilenameFromDisposition(disp) || fileName;
        }
      }

      if (r.body) void r.body.cancel().catch(() => {});
      const sizeHeader = r.headers.get('content-range')?.split('/')[1] || r.headers.get('content-length') || '';
      const sizeBytes = Number.parseInt(sizeHeader, 10) || 0;
      const mimeType = ct.includes('octet-stream')
        ? inferMimeFromFilenameOrUrl(fileName || finalUrl)
        : ct.split(';')[0]?.trim() || '';
      const mediaType = inferMediaTypeFromMimeOrName(mimeType, fileName || finalUrl);
      if (isDrive && r.ok && !ct.includes('text/html')) {
        const gid = extractDriveIdForCache(rawUrl) || extractDriveIdForCache(finalUrl);
        if (gid) setCachedDriveUrl(gid, finalUrl, []);
      }
      res.json({ mediaType, mimeType, fileName, sizeBytes });
    } catch {
      res.json({ mediaType: null, mimeType: '', fileName: '', sizeBytes: 0 });
    }
  });

  // In-memory 10-minute cache for confirmed Google Drive download URLs + cookies so
  // Range seeks, replays, and repeat opens skip the redirect & virus-scan round-trip.
  const driveResolvedCache = new Map<string, { resolvedUrl: string; cookies: string[]; expiresAt: number }>();
  const DRIVE_CACHE_TTL_MS = 10 * 60 * 1000;
  function extractDriveIdForCache(u: string): string {
    const m =
      u.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/) ||
      u.match(/\/d\/([a-zA-Z0-9_-]{10,})/) ||
      u.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
    return m?.[1] || '';
  }
  function setCachedDriveUrl(id: string, resolvedUrl: string, cookies: string[]) {
    if (!id || !/^https?:\/\//i.test(resolvedUrl)) return;
    if (driveResolvedCache.size >= 80) {
      const oldestKey = driveResolvedCache.keys().next().value;
      if (oldestKey) driveResolvedCache.delete(oldestKey);
    }
    driveResolvedCache.set(id, { resolvedUrl, cookies: [...cookies], expiresAt: Date.now() + DRIVE_CACHE_TTL_MS });
  }
  function getCachedDriveUrl(id: string): { resolvedUrl: string; cookies: string[] } | null {
    if (!id) return null;
    const hit = driveResolvedCache.get(id);
    if (!hit) return null;
    if (Date.now() > hit.expiresAt) {
      driveResolvedCache.delete(id);
      return null;
    }
    return hit;
  }

  // Stream public media/files cleanly with CORS, Range seeking & highest-quality default selection
  app.get('/api/media-proxy', async (req: Request, res: Response) => {
    applyCorsHeaders(res);
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const requestedQuality = typeof req.query.quality === 'string' ? req.query.quality.trim().toLowerCase() : 'max';
    const mediaHint = typeof req.query.hint === 'string' ? req.query.hint.trim().toLowerCase() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url parameter.' });
      return;
    }
    try {
      let current = rawUrl;
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
      let resp: globalThis.Response | null = null;
      const cookieJar: string[] = [];
      const captureCookies = (r: globalThis.Response) => {
        const hdrs = r.headers as Headers & { getSetCookie?: () => string[] };
        const rawCookies = typeof hdrs.getSetCookie === 'function' ? hdrs.getSetCookie() : [];
        for (const c of rawCookies) {
          const pair = c.split(';')[0]?.trim();
          if (pair && !cookieJar.includes(pair)) cookieJar.push(pair);
        }
      };

      const fetchFollowing = async (startUrl: string, includeRange: boolean, referer?: string): Promise<{ r: globalThis.Response; finalUrl: string }> => {
        let url = startUrl;
        let lastResp: globalThis.Response | null = null;
        for (let hop = 0; hop <= 6; hop++) {
          await assertSafePublicUrl(url);
          const headers: Record<string, string> = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: '*/*',
          };
          if (includeRange && rangeHeader) headers.Range = rangeHeader;
          if (referer) headers.Referer = referer;
          if (cookieJar.length > 0) headers.Cookie = cookieJar.join('; ');
          const r = await fetch(url, { redirect: 'manual', headers });
          captureCookies(r);
          if (r.status >= 300 && r.status < 400) {
            const loc = r.headers.get('location');
            if (!loc) {
              lastResp = r;
              break;
            }
            url = new URL(loc, url).href;
            continue;
          }
          lastResp = r;
          break;
        }
        if (!lastResp) throw new Error('Too many redirects.');
        return { r: lastResp, finalUrl: url };
      };

      // Fast-path Internet Archive /details/<id> directly to highest-quality (or user-selected) video/audio stream
      const archivePreMatch = current.match(/^https?:\/\/(?:www\.)?archive\.org\/details\/([^/?#]+)/i);
      if (archivePreMatch?.[1]) {
        const { videos, audioUrl } = await resolveArchiveMediaOptions(archivePreMatch[1]);
        let chosenUrl = '';
        if (videos.length > 0) {
          if (requestedQuality && requestedQuality !== 'max') {
            const targetH = Number.parseInt(requestedQuality, 10);
            if (Number.isFinite(targetH)) {
              const exact = videos.find((v) => v.height === targetH);
              const closestBelow = videos.find((v) => v.height > 0 && v.height <= targetH);
              chosenUrl = (exact || closestBelow || videos[0]).url;
            } else {
              chosenUrl = videos[0].url;
            }
          } else {
            chosenUrl = videos[0].url;
          }
        } else if (audioUrl) {
          chosenUrl = audioUrl;
        }
        if (chosenUrl) {
          current = chosenUrl;
        }
      }

      const driveCacheId =
        /drive\.google\.com|drive\.usercontent\.google\.com/i.test(rawUrl)
          ? extractDriveIdForCache(rawUrl)
          : '';
      const cachedDrive = driveCacheId ? getCachedDriveUrl(driveCacheId) : null;
      let usedDriveCache = false;
      if (cachedDrive) {
        for (const c of cachedDrive.cookies) {
          if (!cookieJar.includes(c)) cookieJar.push(c);
        }
        try {
          let hit = await fetchFollowing(cachedDrive.resolvedUrl, true);
          if (hit.r.status === 416 && rangeHeader) {
            hit = await fetchFollowing(cachedDrive.resolvedUrl, false);
          }
          const hitCt = (hit.r.headers.get('content-type') || '').toLowerCase();
          if (hit.r.ok && !hitCt.includes('text/html')) {
            resp = hit.r;
            current = hit.finalUrl;
            usedDriveCache = true;
          } else {
            if (hit.r.body) void hit.r.body.cancel().catch(() => {});
            driveResolvedCache.delete(driveCacheId);
          }
        } catch {
          driveResolvedCache.delete(driveCacheId);
        }
      }

      if (!usedDriveCache) {
        let first = await fetchFollowing(current, true);
        if (first.r.status === 416 && rangeHeader) {
          first = await fetchFollowing(current, false);
        }
        resp = first.r;
        current = first.finalUrl;
      }

      if (!resp || !resp.ok) {
        res.status(resp?.status || 502).send('Could not fetch requested file.');
        return;
      }

      const contentType = resp.headers.get('content-type') || 'application/octet-stream';
      const ctLower = contentType.toLowerCase();

      // Parse .pls / .m3u radio playlists directly into live stream URLs
      if (
        ctLower.includes('audio/x-scpls') ||
        ctLower.includes('audio/x-mpegurl') ||
        ctLower.includes('application/x-mpegurl') ||
        /\.(pls|m3u)(\?|$)/i.test(current)
      ) {
        const playlistText = await resp.text();
        let streamCandidate = '';
        const plsMatch = playlistText.match(/^File\d+\s*=\s*(https?:\/\/\S+)/im);
        if (plsMatch?.[1]) {
          streamCandidate = plsMatch[1].trim();
        } else {
          const m3uLine = playlistText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .find((l) => l && !l.startsWith('#') && /^https?:\/\//i.test(l));
          if (m3uLine) streamCandidate = m3uLine;
        }
        if (streamCandidate) {
          const followed = await fetchFollowing(streamCandidate, true, current);
          resp = followed.r;
          current = followed.finalUrl;
        }
      }

      const afterPlaylistCt = (resp.headers.get('content-type') || contentType).toLowerCase();

      // If Google Drive returns an HTML virus-scan confirmation page (including drive.usercontent.google.com!), extract ALL hidden form fields & follow redirects
      // If a generic HTTPS webpage is passed, extract the highest-quality direct video/audio/radio URL
      if (afterPlaylistCt.includes('text/html')) {
        const isGoogleDriveHost = /drive\.google\.com|drive\.usercontent\.google\.com|googleusercontent\.com/i.test(current) ||
          /drive\.google\.com|drive\.usercontent\.google\.com/i.test(rawUrl);

        if (isGoogleDriveHost) {
          const html = await resp.text();
          let nextUrl = '';

          // 1. Parse Google Drive's <form id="download-form" action="..."> and all hidden inputs (id, export, confirm, uuid, at)
          const formMatch = html.match(/<form[^>]+action=["']([^"']+)["'][^>]*>([\s\S]*?)<\/form>/i);
          if (formMatch?.[1]) {
            try {
              const actionUrl = new URL(formMatch[1].replace(/&amp;/g, '&'), current);
              const inputMatches = formMatch[2].matchAll(/<input[^>]+name=["']([^"']+)["'][^>]*value=["']([^"']*)["'][^>]*>/gi);
              for (const im of inputMatches) {
                actionUrl.searchParams.set(im[1], im[2].replace(/&amp;/g, '&'));
              }
              const inputRevMatches = formMatch[2].matchAll(/<input[^>]+value=["']([^"']*)["'][^>]*name=["']([^"']+)["'][^>]*>/gi);
              for (const im of inputRevMatches) {
                if (!actionUrl.searchParams.has(im[2])) {
                  actionUrl.searchParams.set(im[2], im[1].replace(/&amp;/g, '&'));
                }
              }
              if (!actionUrl.searchParams.has('confirm')) actionUrl.searchParams.set('confirm', 't');
              nextUrl = actionUrl.toString();
            } catch {
              nextUrl = '';
            }
          }

          // 2. Legacy confirm link pattern
          if (!nextUrl) {
            const confirmMatch = html.match(/href=["']([^"']*confirm=[^"']+)["']/i);
            if (confirmMatch?.[1]) {
              nextUrl = new URL(confirmMatch[1].replace(/&amp;/g, '&'), current).href;
            }
          }

          // 3. Direct drive.usercontent.google.com fallback using id + uuid
          if (!nextUrl) {
            const uuidMatch = html.match(/name=["']uuid["']\s+value=["']([^"']+)["']/i);
            const idMatch =
              current.match(/[?&]id=([a-zA-Z0-9_-]{10,})/) ||
              rawUrl.match(/[?&]id=([a-zA-Z0-9_-]{10,})/) ||
              html.match(/name=["']id["']\s+value=["']([^"']{10,})["']/i);
            if (idMatch?.[1]) {
              nextUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(idMatch[1])}&export=download&confirm=t${uuidMatch?.[1] ? `&uuid=${encodeURIComponent(uuidMatch[1])}` : ''}`;
            }
          }

          if (nextUrl) {
            let followed = await fetchFollowing(nextUrl, true, current);
            if (followed.r.status === 416 && rangeHeader) {
              followed = await fetchFollowing(nextUrl, false, current);
            }
            resp = followed.r;
            current = followed.finalUrl;
          }

          // If still HTML (virus-scan page didn't parse cleanly or cookie required), try drive.google.com/uc once
          const retryCt = (resp.headers.get('content-type') || '').toLowerCase();
          if (retryCt.includes('text/html')) {
            const idFallback =
              current.match(/[?&]id=([a-zA-Z0-9_-]{10,})/) ||
              rawUrl.match(/[?&]id=([a-zA-Z0-9_-]{10,})/) ||
              rawUrl.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
            if (idFallback?.[1]) {
              const ucUrl = `https://drive.google.com/uc?export=download&confirm=t&id=${encodeURIComponent(idFallback[1])}`;
              let ucResp = await fetchFollowing(ucUrl, true, 'https://drive.google.com/');
              if (ucResp.r.status === 416 && rangeHeader) {
                ucResp = await fetchFollowing(ucUrl, false, 'https://drive.google.com/');
              }
              resp = ucResp.r;
              current = ucResp.finalUrl;
            }
          }

          if ((resp.headers.get('content-type') || '').toLowerCase().includes('text/html')) {
            res.status(415).json({ error: 'Google Drive returned a webpage instead of a direct media stream. Ensure the file is shared as "Anyone with the link".' });
            return;
          }
          if (driveCacheId && resp.ok) {
            setCachedDriveUrl(driveCacheId, current, cookieJar);
          }
        } else {
          // Generic HTTPS webpage: attempt to extract og:video / og:audio / twitter:player:stream / JSON-LD contentUrl / <video> / <audio> / <source> / radio streams
          const html = await resp.text();
          const candidates: string[] = [];
          const pushMatches = (regex: RegExp) => {
            const matches = html.matchAll(regex);
            for (const m of matches) {
              if (m?.[1]) candidates.push(m[1].replace(/&amp;/g, '&').replace(/\\\//g, '/').trim());
            }
          };
          pushMatches(/<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/gi);
          pushMatches(/<meta[^>]+property=["']og:video(?::url)?["'][^>]+content=["']([^"']+)["']/gi);
          pushMatches(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url|:url)?["']/gi);
          pushMatches(/<meta[^>]+property=["']og:audio:secure_url["'][^>]+content=["']([^"']+)["']/gi);
          pushMatches(/<meta[^>]+property=["']og:audio(?::url)?["'][^>]+content=["']([^"']+)["']/gi);
          pushMatches(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:audio(?::secure_url|:url)?["']/gi);
          pushMatches(/<meta[^>]+name=["']twitter:player:stream["'][^>]+content=["']([^"']+)["']/gi);
          pushMatches(/"contentUrl"\s*:\s*"(https?:\/\/[^"]+)"/gi);
          pushMatches(/<video[^>]+src=["']([^"']+)["']/gi);
          pushMatches(/<audio[^>]+src=["']([^"']+)["']/gi);
          pushMatches(/<source[^>]+src=["']([^"']+\.(?:mp4|m4v|webm|mov|mp3|m4a|ogg|aac|wav|opus|m3u8)[^"']*)["']/gi);
          pushMatches(/data-(?:src|video-url|audio-url|stream)=["'](https?:\/\/[^"']+\.(?:mp4|m4v|webm|mov|mp3|m4a|ogg|aac|wav|opus|m3u8)[^"']*)["']/gi);
          pushMatches(/["'](?:file|mediaUrl|streamUrl|videoUrl|audioUrl)["']\s*:\s*["'](https?:\/\/[^"'\\]+\.(?:mp4|m4v|webm|mp3|m4a|ogg|aac|opus)[^"'\\]*)["']/gi);
          pushMatches(/["'](https?:\/\/[^"'\\]+\.(?:mp4|m4v|webm|mp3|m4a|ogg|aac|opus)(?:\?[^"'\\]*)?)["']/gi);

          // Score candidates so 1080p/720p/HD links beat low-res previews by default
          const scoreUrl = (u: string): number => {
            const l = u.toLowerCase();
            if (/2160|4k/.test(l)) return 2160;
            if (/1440/.test(l)) return 1440;
            if (/1080/.test(l)) return 1080;
            if (/720|hd/.test(l)) return 720;
            if (/540/.test(l)) return 540;
            if (/480/.test(l)) return 480;
            if (/360/.test(l)) return 360;
            if (/240|thumb|preview|low/.test(l)) return 240;
            return 600;
          };

          const validAbs = candidates
            .map((rawCand) => {
              try {
                const abs = new URL(rawCand, current).href;
                return /^https?:\/\//i.test(abs) ? abs : '';
              } catch {
                return '';
              }
            })
            .filter(Boolean)
            .sort((a, b) => scoreUrl(b) - scoreUrl(a));

          const resolvedStream = validAbs[0] || '';
          if (!resolvedStream) {
            res.status(415).json({ error: 'Could not extract a direct audio/video stream from this webpage.' });
            return;
          }
          const followed = await fetchFollowing(resolvedStream, true, current);
          resp = followed.r;
          current = followed.finalUrl;
        }
      }

      if (!resp.ok) {
        res.status(resp.status).json({ error: 'Could not stream the resolved media URL.' });
        return;
      }

      let finalContentType = resp.headers.get('content-type') || contentType;
      if (finalContentType.toLowerCase().includes('text/html')) {
        res.status(415).json({ error: 'Upstream returned HTML instead of a direct media stream.' });
        return;
      }
      // Help Android Chrome play octet-stream videos/audios returned by Google Drive / CDNs using Content-Disposition filename first!
      const dispositionFilename = extractFilenameFromDisposition(resp.headers.get('content-disposition'));
      if (finalContentType.toLowerCase().includes('octet-stream')) {
        const inferred = inferMimeFromFilenameOrUrl(dispositionFilename || current, mediaHint);
        finalContentType = inferred === 'application/octet-stream' ? (mediaHint === 'audio' ? 'audio/mpeg' : 'video/mp4') : inferred;
      }

      const finalLen = resp.headers.get('content-length');
      const finalRange = resp.headers.get('content-range');
      const finalAcceptRanges = resp.headers.get('accept-ranges');

      applyCorsHeaders(res);
      res.setHeader('Content-Type', finalContentType);
      res.setHeader('Accept-Ranges', finalAcceptRanges || 'bytes');
      if (finalLen) res.setHeader('Content-Length', finalLen);
      if (finalRange) res.setHeader('Content-Range', finalRange);
      if (req.query.download === '1') {
        const fileName = path.basename(new URL(current).pathname || 'download').replace(/[^a-zA-Z0-9._-]/g, '_') || 'download';
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      }

      res.status(resp.status);
      if (req.method === 'HEAD') {
        if (resp.body) {
          void resp.body.cancel().catch(() => {});
        }
        res.end();
        return;
      }

      if (resp.body) {
        const { Readable } = await import('stream');
        const nodeStream = Readable.fromWeb(resp.body as unknown as import('stream/web').ReadableStream);
        nodeStream.on('error', () => {
          if (!res.headersSent) res.status(502).end();
          else res.end();
        });
        req.on('close', () => nodeStream.destroy());
        nodeStream.pipe(res);
      } else {
        const arrayBuf = await resp.arrayBuffer();
        res.send(Buffer.from(arrayBuf));
      }
    } catch (err) {
      if (!res.headersSent) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Proxy fetch failed.' });
      }
    }
  });

  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(DIST_DIR));
    app.use('/src/assets', express.static(path.resolve(DIST_DIR, 'src/assets')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(DIST_DIR, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Selah server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
