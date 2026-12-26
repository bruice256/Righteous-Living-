import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db, ensureFreshAuthToken, isPermissionDeniedError } from './firebase';

const FAST_CHUNK_BYTES = 64 * 1024; // ~85 KB base64 — fast & smooth progress on mobile 4G/Wi-Fi
const MAX_CHUNKS = 200; // Matches firestore.rules mediaFiles.chunkCount <= 200
const UPLOAD_CONCURRENCY = 3; // Upload 3 chunks at once for ~3x faster transfers
const CHUNK_TIMEOUT_MS = 18000; // Fail fast & retry instead of freezing silently at 4%
const CHUNK_MAX_RETRIES = 4;
export const MAX_FREE_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB per file

export interface UploadMediaOptions {
  signal?: AbortSignal;
  onStatus?: (status: string) => void;
}

const IDB_NAME = 'selah_media_blobs_v1';
const IDB_STORE = 'blobs';

export function isFirestoreMediaUrl(url?: string): boolean {
  return Boolean(url && url.startsWith('firestore://'));
}

export function extractMediaId(url: string): string {
  return url.replace('firestore://', '').split('/')[0].trim();
}

function openBlobDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(IDB_STORE)) {
        database.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getCachedBlob(mediaId: string): Promise<Blob | null> {
  try {
    const database = await openBlobDb();
    return await new Promise((resolve) => {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(mediaId);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function putCachedBlob(mediaId: string, blob: Blob): Promise<void> {
  try {
    const database = await openBlobDb();
    await new Promise<void>((resolve) => {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(blob, mediaId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cache write errors
  }
}

export async function removeCachedBlob(mediaId: string): Promise<void> {
  try {
    const database = await openBlobDb();
    await new Promise<void>((resolve) => {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(mediaId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

export async function clearAllCachedBlobs(): Promise<void> {
  try {
    const database = await openBlobDb();
    await new Promise<void>((resolve) => {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Compresses an uploaded cover image into a crisp JPEG data URL (<= ~150 KB)
 * so cover art loads instantaneously on all devices with zero extra reads or billing.
 */
export async function compressCoverImageToDataUrl(file: File): Promise<string> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image file.'));
      el.src = bitmapUrl;
    });

    const maxW = 800;
    const scale = Math.min(1, maxW / img.width);
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing not available.');
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    if (dataUrl.length > 185000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.55);
    }
    if (dataUrl.length > 195000) {
      throw new Error('Image is too complex. Please choose a smaller photo.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

function createAbortError(): Error {
  const err = new Error('Upload cancelled.');
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    }, timeoutMs);

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    promise.then(
      (val) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      },
    );
  });
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function writeDocWithRetry(
  writeFn: () => Promise<void>,
  label: string,
  options?: UploadMediaOptions,
): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= CHUNK_MAX_RETRIES; attempt++) {
    throwIfAborted(options?.signal);
    if (attempt > 0) {
      const backoffMs = Math.min(5000, 700 * Math.pow(1.9, attempt - 1));
      options?.onStatus?.(`Reconnecting ${label} (${attempt}/${CHUNK_MAX_RETRIES})…`);
      await sleep(backoffMs, options?.signal);
    }
    try {
      await withTimeout(
        writeFn(),
        CHUNK_TIMEOUT_MS,
        `Connection paused while sending ${label}. Please check your internet signal and try again.`,
        options?.signal,
      );
      return;
    } catch (err) {
      lastErr = err;
      if ((err as { name?: string })?.name === 'AbortError' || options?.signal?.aborted) {
        throw createAbortError();
      }
      if (isPermissionDeniedError(err)) {
        if (attempt < 2) {
          options?.onStatus?.('Refreshing sign-in session…');
          await ensureFreshAuthToken(true);
          continue;
        }
        throw new Error(
          'Upload permission denied. Please verify your owner email address, sign out once, and sign back in.',
        );
      }
      if (attempt >= CHUNK_MAX_RETRIES) {
        throw err;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upload failed. Please try again.');
}

function formatUploadMb(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Safely probes local audio/video duration with a hard timeout so WebView
 * metadata quirks can never hang after an upload completes.
 */
export async function probeMediaDuration(
  file: File,
  mediaType: 'audio' | 'video',
  fallbackSec = 0,
  timeoutMs = 5000,
): Promise<number> {
  const tempUrl = URL.createObjectURL(file);
  try {
    return await new Promise<number>((resolve) => {
      const el = document.createElement(mediaType === 'video' ? 'video' : 'audio');
      el.preload = 'metadata';
      let done = false;
      const finish = (sec: number) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        el.onloadedmetadata = null;
        el.onerror = null;
        resolve(sec);
      };
      const timer = setTimeout(() => finish(fallbackSec), timeoutMs);
      el.onloadedmetadata = () => {
        finish(Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration) : fallbackSec);
      };
      el.onerror = () => finish(fallbackSec);
      el.src = tempUrl;
    });
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

/**
 * Uploads any audio, video, or PDF file directly to Firestore in small ~128 KB chunks.
 * 100% free on Firebase Starter Tier — NO paid Storage upgrade, NO credit card needed!
 * Includes immediate progress feedback, per-chunk timeouts, retries, token refresh, and cancel support.
 */
export async function uploadMediaToFirestore(
  file: File,
  onProgress?: (pct: number) => void,
  options?: UploadMediaOptions,
): Promise<{
  mediaId: string;
  mediaUrl: string;
  downloadUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
}> {
  if (!auth.currentUser) {
    throw new Error('Please sign in with your owner account before uploading.');
  }
  if (file.size > MAX_FREE_UPLOAD_BYTES) {
    throw new Error('File is larger than 20 MB. Please compress it or paste a direct HTTPS link below.');
  }
  if (file.size === 0) {
    throw new Error('Selected file appears to be empty. Please choose another file.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You appear to be offline. Connect to the internet to upload files.');
  }

  throwIfAborted(options?.signal);
  options?.onStatus?.('Preparing upload…');
  onProgress?.(2);

  await ensureFreshAuthToken(false);
  throwIfAborted(options?.signal);

  const totalBytes = file.size;
  // Use small 64 KB chunks for smooth fast feedback while never exceeding MAX_CHUNKS (200)
  const chunkBytes = Math.max(FAST_CHUNK_BYTES, Math.ceil(totalBytes / MAX_CHUNKS));
  const chunkCount = Math.max(1, Math.ceil(totalBytes / chunkBytes));
  const mediaId = `mf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const mimeType = inferMimeType(file.name, file.type);
  const safeName = (file.name || 'media').slice(0, 180);
  const writtenChunks: number[] = [];

  let completedChunks = 0;
  let completedBytes = 0;
  let nextIndex = 0;
  let fatalError: unknown = null;

  const localController = new AbortController();
  const forwardAbort = () => localController.abort();
  if (options?.signal) {
    if (options.signal.aborted) {
      throw createAbortError();
    }
    options.signal.addEventListener('abort', forwardAbort, { once: true });
  }
  const workerOptions: UploadMediaOptions = {
    signal: localController.signal,
    onStatus: options?.onStatus,
  };

  const totalLabel = formatUploadMb(totalBytes);
  onProgress?.(5);
  options?.onStatus?.(`Uploading 0 KB / ${totalLabel}…`);

  const runWorker = async () => {
    while (true) {
      if (fatalError || localController.signal.aborted) return;
      const i = nextIndex++;
      if (i >= chunkCount) return;

      const start = i * chunkBytes;
      const end = Math.min(totalBytes, start + chunkBytes);
      const partBytesLen = end - start;

      let sliceBuf: ArrayBuffer;
      try {
        sliceBuf = await withTimeout(
          file.slice(start, end).arrayBuffer(),
          12000,
          'Could not read the selected file from your device. Please pick it again.',
          localController.signal,
        );
      } catch (readErr) {
        fatalError = readErr;
        localController.abort();
        return;
      }

      const b64 = uint8ToBase64(new Uint8Array(sliceBuf));

      try {
        await writeDocWithRetry(
          () =>
            setDoc(doc(db, 'mediaFiles', mediaId, 'chunks', String(i)), {
              index: i,
              data: b64,
            }),
          `part ${i + 1}/${chunkCount}`,
          workerOptions,
        );
      } catch (writeErr) {
        fatalError = writeErr;
        localController.abort();
        return;
      }

      writtenChunks.push(i);
      completedChunks += 1;
      completedBytes = Math.min(totalBytes, completedBytes + partBytesLen);
      const pct = Math.max(6, Math.min(95, Math.round((completedChunks / chunkCount) * 90) + 5));
      onProgress?.(pct);
      options?.onStatus?.(
        `Uploading ${formatUploadMb(completedBytes)} / ${totalLabel} (${completedChunks}/${chunkCount})…`,
      );
    }
  };

  try {
    const workerCount = Math.min(UPLOAD_CONCURRENCY, chunkCount);
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

    if (fatalError) {
      throw fatalError;
    }
    throwIfAborted(options?.signal);

    options?.onStatus?.('Finishing upload…');
    onProgress?.(97);

    await writeDocWithRetry(
      () =>
        setDoc(doc(db, 'mediaFiles', mediaId), {
          mediaId,
          fileName: safeName,
          mimeType,
          sizeBytes: totalBytes,
          chunkCount,
          createdAt: serverTimestamp(),
        }),
      'file details',
      options,
    );
  } catch (err) {
    // Best-effort cleanup of partial orphan chunks if cancelled or failed midway
    if (writtenChunks.length > 0) {
      void Promise.all(
        writtenChunks.map((idx) =>
          deleteDoc(doc(db, 'mediaFiles', mediaId, 'chunks', String(idx))).catch(() => undefined),
        ),
      );
    }
    throw err;
  } finally {
    if (options?.signal) {
      options.signal.removeEventListener('abort', forwardAbort);
    }
  }

  // Cache the original File blob locally immediately so preview/replay is instantaneous with 0 reads
  await putCachedBlob(mediaId, file.slice(0, file.size, mimeType));
  onProgress?.(100);
  options?.onStatus?.('Upload complete!');

  const url = `firestore://${mediaId}`;
  return {
    mediaId,
    mediaUrl: url,
    downloadUrl: url,
    fileName: safeName,
    mimeType,
    sizeBytes: totalBytes,
    chunkCount,
  };
}

function inferMimeType(fileName: string, provided?: string): string {
  if (provided && provided !== 'application/octet-stream') return provided;
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.3gp')) return 'video/3gpp';
  if (lower.endsWith('.ogv')) return 'video/ogg';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.epub')) return 'application/epub+zip';
  if (lower.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}

/**
 * Fetches a chunked Firestore media file once, stitches it into a Blob,
 * and caches it permanently in IndexedDB for zero-cost offline replay.
 */
export async function loadFirestoreMediaBlob(
  mediaUrl: string,
  fallbackMimeType?: string,
  onProgress?: (pct: number) => void,
): Promise<{ blob: Blob; mimeType: string; sizeBytes: number }> {
  const mediaId = extractMediaId(mediaUrl);
  const cached = await getCachedBlob(mediaId);
  if (cached) {
    if (onProgress) onProgress(100);
    return {
      blob: cached,
      mimeType: cached.type || fallbackMimeType || 'application/octet-stream',
      sizeBytes: cached.size,
    };
  }

  const metaSnap = await getDoc(doc(db, 'mediaFiles', mediaId));
  if (!metaSnap.exists()) {
    throw new Error('This media file is no longer available.');
  }
  const meta = metaSnap.data() as { mimeType?: string; chunkCount?: number };
  const mimeType = meta.mimeType || fallbackMimeType || 'application/octet-stream';
  const expectedCount = meta.chunkCount || 1;

  const chunksSnap = await getDocs(collection(db, 'mediaFiles', mediaId, 'chunks'));
  const sorted = chunksSnap.docs
    .map((d) => d.data() as { index: number; data: string })
    .sort((a, b) => a.index - b.index);

  if (sorted.length === 0) {
    throw new Error('Media data could not be loaded.');
  }

  const parts: Uint8Array[] = [];
  let total = 0;
  for (let i = 0; i < sorted.length; i++) {
    const arr = base64ToUint8(sorted[i].data);
    parts.push(arr);
    total += arr.length;
    if (onProgress) {
      onProgress(Math.round(((i + 1) / Math.max(expectedCount, sorted.length)) * 100));
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.length;
  }

  const blob = new Blob([merged], { type: mimeType });
  await putCachedBlob(mediaId, blob);
  return { blob, mimeType, sizeBytes: blob.size };
}

export async function deleteFirestoreMedia(mediaUrl?: string): Promise<void> {
  if (!mediaUrl || !isFirestoreMediaUrl(mediaUrl)) return;
  const mediaId = extractMediaId(mediaUrl);
  await removeCachedBlob(mediaId);
  try {
    const chunksSnap = await getDocs(collection(db, 'mediaFiles', mediaId, 'chunks'));
    await Promise.all(chunksSnap.docs.map((d) => deleteDoc(d.ref).catch(() => undefined)));
    await deleteDoc(doc(db, 'mediaFiles', mediaId)).catch(() => undefined);
  } catch {
    // Best effort cleanup
  }
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'selah-media';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
