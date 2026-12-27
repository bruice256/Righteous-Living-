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
import { GoogleGenAI } from '@google/genai';
import 'dotenv/config';

const PORT = Number(process.env.PORT || 3000);

// Shared server-side Gemini clients (never exposed to browser)
const geminiAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Audio transcription (gemini-3.5-transcribe) & TTS (gemini-3.8-flash*-tts) require v1beta
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const transcribeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 32 * 1024 * 1024 },
});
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

  // Stream public media/files cleanly with CORS for Save Offline & in-app downloads
  app.get('/api/media-proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url parameter.' });
      return;
    }
    try {
      let current = rawUrl;
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
      let resp: globalThis.Response | null = null;

      for (let hop = 0; hop <= 6; hop++) {
        await assertSafePublicUrl(current);
        const headers: Record<string, string> = {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: '*/*',
        };
        if (rangeHeader) headers.Range = rangeHeader;
        const r = await fetch(current, { redirect: 'manual', headers });
        if (r.status >= 300 && r.status < 400) {
          const loc = r.headers.get('location');
          if (!loc) {
            resp = r;
            break;
          }
          current = new URL(loc, current).href;
          continue;
        }
        resp = r;
        break;
      }

      if (!resp || !resp.ok) {
        res.status(resp?.status || 502).send('Could not fetch requested file.');
        return;
      }

      const contentType = resp.headers.get('content-type') || 'application/octet-stream';
      const contentLen = resp.headers.get('content-length');
      const contentRange = resp.headers.get('content-range');
      const acceptRanges = resp.headers.get('accept-ranges');

      // If Google Drive returns an HTML virus-scan confirmation page, extract the confirm link once
      if (contentType.toLowerCase().includes('text/html') && /drive\.google\.com|googleusercontent\.com/i.test(current)) {
        const html = await resp.text();
        const confirmMatch = html.match(/href="([^"]*confirm=[^"]+)"/i) || html.match(/action="([^"]*drive\.usercontent\.google\.com[^"]+)"/i);
        if (confirmMatch) {
          const nextUrl = new URL(confirmMatch[1].replace(/&amp;/g, '&'), current).href;
          await assertSafePublicUrl(nextUrl);
          const headers: Record<string, string> = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: '*/*',
          };
          if (rangeHeader) headers.Range = rangeHeader;
          resp = await fetch(nextUrl, { headers });
        } else {
          res.status(415).json({ error: 'Upstream returned a webpage instead of a direct media stream.' });
          return;
        }
      }

      const finalContentType = resp.headers.get('content-type') || contentType;
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', finalContentType);
      res.setHeader('Accept-Ranges', acceptRanges || 'bytes');
      if (contentLen) res.setHeader('Content-Length', contentLen);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (req.query.download === '1') {
        const fileName = path.basename(new URL(rawUrl).pathname || 'download').replace(/[^a-zA-Z0-9._-]/g, '_') || 'download';
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      }

      res.status(resp.status);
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

  // ---------- Gemini AI Server Routes (Ask Anything Chat, Audio Transcriber, Realistic TTS) ----------
  const formatGeminiError = (err: unknown): { status: number; message: string } => {
    const raw = err instanceof Error ? err.message : String(err);
    if (!process.env.GEMINI_API_KEY) {
      return {
        status: 500,
        message: 'Gemini API key is not configured yet. Please check Settings > Secrets.',
      };
    }
    if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(raw)) {
      return {
        status: 403,
        message: 'Please check your Gemini API key in Settings > Secrets.',
      };
    }
    if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
      return {
        status: 429,
        message: 'Gemini API rate limit reached briefly. Wait a few seconds and try again.',
      };
    }
    return { status: 502, message: raw.slice(0, 260) || 'Gemini request failed.' };
  };

  // Multi-turn streaming AI Chatbot (Ask Anything, like ChatGPT)
  app.post('/api/gemini/chat', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        messages?: { role: 'user' | 'model'; text: string }[];
        systemInstruction?: string;
        thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
        speedMode?: 'instant' | 'deep';
      };
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const cleanMessages = messages
        .filter((m) => m && typeof m.text === 'string' && m.text.trim())
        .slice(-20);
      if (cleanMessages.length === 0) {
        res.status(400).json({ error: 'Message text is required.' });
        return;
      }

      const systemInstruction =
        typeof body.systemInstruction === 'string' && body.systemInstruction.trim()
          ? body.systemInstruction.trim().slice(0, 2000)
          : 'You are a brilliant, warm, crystal-clear AI assistant built into Righteous Living. Answer any question in the world accurately, clearly, and helpfully using clean Markdown formatting.';

      // Default to ultra-fast gemini-3.5-flash-lite (<1s first token); use gemini-helium only when deep reasoning is chosen
      const useDeep = body.speedMode === 'deep';
      const modelId = useDeep ? 'gemini-helium' : 'gemini-3.5-flash-lite';
      const allowedLevels = new Set(['minimal', 'low', 'medium', 'high']);
      const thinkingLevel = useDeep && allowedLevels.has(body.thinkingLevel || '') ? body.thinkingLevel : undefined;

      const replayInput = cleanMessages.map((m) =>
        m.role === 'model'
          ? { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.text.slice(0, 12000) }] }
          : { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.text.slice(0, 12000) }] },
      );

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
      res.write(': connected\n\n');

      const heartbeat = setInterval(() => {
        if (!res.writableEnded) res.write(': ping\n\n');
      }, 4000);

      try {
        const stream = await geminiAi.interactions.create({
          model: modelId,
          input: replayInput.length === 1 ? cleanMessages[0].text.slice(0, 12000) : replayInput,
          system_instruction: systemInstruction,
          ...(thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
          stream: true,
          store: false,
        });

        let sentAny = false;
        for await (const event of stream) {
          if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
            sentAny = true;
            res.write(`data: ${JSON.stringify({ delta: event.delta.text })}\n\n`);
          }
        }
        if (!sentAny) {
          res.write(`data: ${JSON.stringify({ error: 'No response text was generated. Please try again.' })}\n\n`);
        }
        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
      } finally {
        clearInterval(heartbeat);
      }
    } catch (err) {
      const info = formatGeminiError(err);
      if (!res.headersSent) {
        res.status(info.status).json({ error: info.message });
      } else {
        res.write(`data: ${JSON.stringify({ error: info.message })}\n\n`);
        res.end();
      }
    }
  });

  // Normalize browser/Android audio MIME types for Gemini transcription
  const normalizeAudioMime = (rawMime: string | undefined, fileName: string | undefined): string => {
    const m = (rawMime || '').toLowerCase().trim();
    const ext = (fileName || '').split('.').pop()?.toLowerCase() || '';
    if (m === 'audio/mpeg' || m === 'audio/mp3' || ext === 'mp3') return 'audio/mp3';
    if (m === 'audio/x-m4a' || m === 'audio/m4a' || m === 'audio/mp4' || ext === 'm4a') return 'audio/mp4';
    if (m === 'audio/x-wav' || m === 'audio/wave' || m === 'audio/wav' || ext === 'wav') return 'audio/wav';
    if (m === 'audio/x-flac' || m === 'audio/flac' || ext === 'flac') return 'audio/flac';
    if (m === 'audio/ogg' || m === 'audio/opus' || ext === 'ogg' || ext === 'opus') return 'audio/ogg';
    if (m === 'audio/aac' || m === 'audio/x-aac' || ext === 'aac') return 'audio/aac';
    if (m.startsWith('audio/webm') || ext === 'webm') return 'audio/webm';
    if (m.startsWith('video/mp4') || ext === 'mp4') return 'video/mp4';
    if (m.startsWith('video/webm')) return 'video/webm';
    if (m.startsWith('audio/') || m.startsWith('video/')) return m.split(';')[0];
    return 'audio/mp3';
  };

  // Fastest Gemini Audio-to-Text Transcriber (gemini-3.5-transcribe on v1beta)
  app.post('/api/gemini/transcribe', transcribeUpload.single('file'), async (req: Request, res: Response) => {
    try {
      const file = req.file;
      if (!file || !file.buffer?.length) {
        res.status(400).json({ error: 'Please upload or record an audio file first.' });
        return;
      }
      const includeTimestamps = String(req.body?.includeTimestamps ?? 'true') === 'true';
      const speakerLabels = String(req.body?.speakerLabels ?? 'false') === 'true';
      const languageHint = typeof req.body?.language === 'string' ? req.body.language.trim().slice(0, 60) : '';

      const mimeType = normalizeAudioMime(file.mimetype, file.originalname);
      const base64Data = file.buffer.toString('base64');

      const instructions: string[] = ['Transcribe this audio accurately and completely with clean punctuation.'];
      if (includeTimestamps) {
        instructions.push('Prefix every paragraph or sentence group with a timestamp in [MM:SS] format.');
      } else {
        instructions.push('Do NOT include any timestamps or time codes.');
      }
      if (speakerLabels) {
        instructions.push('Label speaker changes cleanly (e.g. Speaker 1:, Speaker 2:).');
      }
      if (languageHint && languageHint !== 'auto') {
        instructions.push(`Primary language hint: ${languageHint}.`);
      }

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: base64Data,
            mime_type: mimeType,
          },
          {
            type: 'text',
            text: instructions.join(' '),
          },
        ],
        store: false,
      });

      let transcript = (interaction.output_text || '').trim();
      if (!transcript && Array.isArray(interaction.steps)) {
        transcript = interaction.steps
          .filter((s) => s.type === 'model_output' && Array.isArray((s as { content?: unknown[] }).content))
          .flatMap((s) => ((s as { content?: { type?: string; text?: string }[] }).content || []))
          .filter((c) => c?.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text!)
          .join('\n')
          .trim();
      }
      if (!transcript) {
        res.status(502).json({ error: 'No clear speech was detected in this audio file. Try a clearer recording or shorter clip.' });
        return;
      }
      res.json({ transcript });
    } catch (err) {
      console.error('[transcribe] error:', err instanceof Error ? err.message : String(err));
      const info = formatGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // Realistic Gemini Text-to-Speech — returns raw binary audio/wav (33% smaller, zero base64 JSON bloat)
  app.post('/api/gemini/tts', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        text?: string;
        voice?: string;
        language?: string;
        style?: string;
        model?: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
      };
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text) {
        res.status(400).json({ error: 'Text is required for speech generation.' });
        return;
      }
      if (text.length > 5000) {
        res.status(400).json({ error: 'Chunk too large. Split into chunks of up to 5000 characters.' });
        return;
      }

      const allowedVoices = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
      const voice = allowedVoices.has(body.voice || '') ? body.voice! : 'Kore';
      const language = typeof body.language === 'string' && body.language.trim() ? body.language.trim().slice(0, 16) : 'en-US';
      const style = typeof body.style === 'string' && body.style.trim() ? body.style.trim().slice(0, 200) : '';
      const selectedModel = body.model === 'gemini-3.8-flash-tts' ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';

      const interaction = await audioAi.interactions.create({
        model: selectedModel,
        input: [
          {
            type: 'text',
            text,
            ...(style
              ? {
                  annotations: [
                    {
                      type: 'speech_metadata' as const,
                      style,
                    },
                  ],
                }
              : {}),
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language,
              voice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'No audio was returned by the TTS engine for this text chunk.' });
        return;
      }
      const wavBuf = Buffer.from(audio.data, 'base64');
      res.setHeader('Content-Type', audio.mime_type || 'audio/wav');
      res.setHeader('Content-Length', String(wavBuf.byteLength));
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(wavBuf);
    } catch (err) {
      console.error('[tts] error:', err instanceof Error ? err.message : String(err));
      const info = formatGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // Self-sufficient in-app Desktop-Mode browser HTML proxy (keeps GRN, Digital Bible Society & ALL downloads inside the app)
  const DESKTOP_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
  const MOBILE_UA =
    'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

  const fetchSafeBrowser = async (initialUrl: string, desktopMode: boolean, maxRedirects = 5): Promise<{ resp: globalThis.Response; finalUrl: string }> => {
    let current = initialUrl;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      await assertSafePublicUrl(current);
      const resp = await fetch(current, {
        redirect: 'manual',
        headers: {
          'User-Agent': desktopMode ? DESKTOP_UA : MOBILE_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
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

  app.get('/api/browser-proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const desktopMode = String(req.query.desktop ?? '1') !== '0';
    if (!rawUrl) {
      res.status(400).send('Missing url parameter.');
      return;
    }
    try {
      const { resp, finalUrl } = await fetchSafeBrowser(rawUrl, desktopMode);
      const contentType = resp.headers.get('content-type') || '';

      if (!contentType.toLowerCase().includes('text/html')) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (contentType) res.setHeader('Content-Type', contentType);
        const buf = Buffer.from(await resp.arrayBuffer());
        res.status(resp.status).send(buf);
        return;
      }

      let html = await resp.text();
      const safeBase = finalUrl.replace(/"/g, '&quot;');
      const desktopViewportMeta =
        '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0" /><style>html,body{max-width:100% !important;overflow-x:hidden !important;box-sizing:border-box !important;}*,*::before,*::after{box-sizing:border-box;}img,video,iframe,svg,table,pre{max-width:100% !important;}</style>';

      const injected = `
<base href="${safeBase}" target="_self" />
${desktopViewportMeta}
<script>
(function(){
  var BASE = ${JSON.stringify(finalUrl)};
  var DOWNLOAD_RE = /\\.(mp3|m4a|wav|ogg|aac|flac|opus|mp4|m4v|webm|mov|mkv|3gp|pdf|epub|zip|rar|7z|tar|gz|doc|docx|xls|xlsx|ppt|pptx|csv|txt|srt|vtt|lrc|apk)(\\?|#|$)/i;
  var DL_PATH_RE = /([?&](download|dl|export|attachment)=1|\\/download\\/|\\/downloads\\/)/i;
  function abs(u){ try { return new URL(u, BASE).href; } catch(e){ return ''; } }
  function sendNav(u){ if (!u) return; window.parent.postMessage({ type: 'RL_BROWSER_NAV', url: u }, '*'); }
  function sendDownload(u, name){ if (!u) return; window.parent.postMessage({ type: 'RL_BROWSER_DOWNLOAD', url: u, filename: name || '' }, '*'); }
  function isDownloadUrl(u){ return DOWNLOAD_RE.test(u) || DL_PATH_RE.test(u); }

  // Intercept window.open & dynamic downloads completely so Chrome never opens
  window.open = function(u){
    if (u) {
      var full = abs(u);
      if (isDownloadUrl(full)) sendDownload(full, (full.split('/').pop() || '').split('?')[0]);
      else sendNav(full);
    }
    return null;
  };

  // Intercept programmatic anchor.click() used by GRN / Digital Bible Society download buttons
  var origAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function(){
    try {
      var raw = this.getAttribute('href') || this.href || '';
      var full = abs(raw);
      if (full && /^https?:\\/\\//i.test(full)) {
        if (this.hasAttribute('download') || isDownloadUrl(full)) {
          sendDownload(full, this.getAttribute('download') || (full.split('/').pop() || '').split('?')[0]);
          return;
        }
        sendNav(full);
        return;
      }
    } catch(e){}
    return origAnchorClick.apply(this, arguments);
  };

  document.addEventListener('click', function(ev){
    var el = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!el) return;
    var raw = el.getAttribute('href') || '';
    if (!raw || raw.charAt(0) === '#' || /^javascript:/i.test(raw) || /^mailto:/i.test(raw) || /^tel:/i.test(raw)) return;
    var full = abs(raw);
    if (!full || !/^https?:\\/\\//i.test(full)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (el.hasAttribute('download') || isDownloadUrl(full)) {
      sendDownload(full, el.getAttribute('download') || (full.split('/').pop() || '').split('?')[0]);
    } else {
      sendNav(full);
    }
  }, true);

  document.addEventListener('submit', function(ev){
    var form = ev.target;
    if (!form || !form.tagName || form.tagName.toLowerCase() !== 'form') return;
    var method = (form.getAttribute('method') || 'get').toLowerCase();
    if (method !== 'get') return;
    ev.preventDefault();
    try {
      var action = abs(form.getAttribute('action') || BASE);
      var url = new URL(action);
      var fd = new FormData(form);
      fd.forEach(function(v, k){ if (typeof v === 'string') url.searchParams.set(k, v); });
      sendNav(url.href);
    } catch(e){}
  }, true);

  try {
    if (document.title) {
      window.parent.postMessage({ type: 'RL_BROWSER_TITLE', title: document.title, url: BASE }, '*');
    }
  } catch(e){}
})();
</script>`;

      // Strip restrictive CSP and existing mobile viewport tags when desktop mode is enforced
      html = html.replace(/<meta[^>]+http-equiv=["']?content-security-policy["']?[^>]*>/gi, '');
      if (desktopMode) {
        html = html.replace(/<meta[^>]+name=["']?viewport["']?[^>]*>/gi, '');
      }
      if (/<head[^>]*>/i.test(html)) {
        html = html.replace(/<head([^>]*)>/i, `<head$1>${injected}`);
      } else {
        html = `${injected}${html}`;
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.removeHeader('X-Frame-Options');
      res.removeHeader('Content-Security-Policy');
      res.status(resp.status).send(html);
    } catch (err) {
      res.status(502).send(
        `<!doctype html><html><body style="font-family:sans-serif;padding:24px;color:#334155;"><h3>Could not open this page in proxy mode</h3><p>${String(err instanceof Error ? err.message : 'Network error').replace(/</g, '&lt;')}</p><p>Tap <strong>Direct</strong> in the top bar to load it directly.</p></body></html>`,
      );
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
