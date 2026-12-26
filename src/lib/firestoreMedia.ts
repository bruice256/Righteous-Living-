import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, db } from './firebase';

const DEFAULT_CHUNK_BYTES = 128 * 1024; // ~170 KB base64 — safely under 900 KB rule & 1 MiB doc cap
const MAX_CHUNKS = 200; // Matches firestore.rules mediaFiles.chunkCount <= 200
const UPLOAD_CONCURRENCY = 2; // 2 parallel HTTP/2 requests — fast and reliable on mobile networks
const REQUEST_TIMEOUT_MS = 35000; // Per-chunk HTTP timeout with real XHR abort
const REQUEST_MAX_RETRIES = 3;
export const MAX_FREE_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB per file

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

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

async function getFreshIdToken(forceRefresh = false): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your owner account before uploading.');
  }
  const token = await user.getIdToken(forceRefresh);
  if (!token) {
    throw new Error('Could not verify your sign-in session. Please sign in again.');
  }
  return token;
}

interface HttpError extends Error {
  status?: number;
}

function parseFirestoreRestError(status: number, responseText: string): string {
  try {
    const json = JSON.parse(responseText) as { error?: { message?: string; status?: string } };
    const msg = json?.error?.message;
    if (msg) {
      if (status === 401 || status === 403 || /permission/i.test(msg)) {
        return 'Upload permission denied. Please verify your owner email address, sign out once, and sign back in.';
      }
      if (status === 429 || /quota/i.test(msg)) {
        return 'Daily free cloud write limit reached (resets at midnight Pacific Time). You can wait until reset or paste a direct HTTPS link below.';
      }
      return msg;
    }
  } catch {
    // Fallback below
  }
  if (status === 401 || status === 403) {
    return 'Upload permission denied. Please sign out once and sign back in with your owner account.';
  }
  if (status === 429) {
    return 'Daily free cloud write limit reached (resets at midnight Pacific Time). You can wait until reset or paste a direct HTTPS link below.';
  }
  if (status >= 500) {
    return 'Cloud server is temporarily busy. Please try again.';
  }
  return `Upload failed (code ${status}). Please try again.`;
}

function xhrPatchDocument(
  url: string,
  bodyJson: string,
  idToken: string,
  options?: {
    signal?: AbortSignal;
    onUploadProgress?: (fraction: number) => void;
  },
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (options?.signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const xhr = new XMLHttpRequest();
    let settled = false;

    const cleanup = () => {
      if (options?.signal) {
        options.signal.removeEventListener('abort', onAbort);
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        xhr.abort();
      } catch {
        // Ignore
      }
      reject(createAbortError());
    };

    if (options?.signal) {
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.open('PATCH', url, true);
    xhr.timeout = REQUEST_TIMEOUT_MS;
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);

    if (xhr.upload && options?.onUploadProgress) {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          options.onUploadProgress?.(Math.min(1, Math.max(0, ev.loaded / ev.total)));
        }
      };
    }

    xhr.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        options?.onUploadProgress?.(1);
        resolve();
        return;
      }
      const err: HttpError = new Error(parseFirestoreRestError(xhr.status, xhr.responseText));
      err.status = xhr.status;
      reject(err);
    };

    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Network error while uploading. Please check your internet connection and try again.'));
    };

    xhr.ontimeout = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Upload timed out. Please check your internet connection and try again.'));
    };

    xhr.onabort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(createAbortError());
    };

    xhr.send(bodyJson);
  });
}

function xhrDeleteDocument(url: string, idToken: string): Promise<void> {
  return new Promise<void>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('DELETE', url, true);
    xhr.timeout = 10000;
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    xhr.onload = () => resolve();
    xhr.onerror = () => resolve();
    xhr.ontimeout = () => resolve();
    xhr.send();
  });
}

async function patchDocWithRetry(
  url: string,
  bodyJson: string,
  tokenRef: { value: string },
  options?: {
    signal?: AbortSignal;
    onUploadProgress?: (fraction: number) => void;
  },
): Promise<void> {
  let lastErr: unknown;
  let refreshedAuth = false;

  for (let attempt = 0; attempt <= REQUEST_MAX_RETRIES; attempt++) {
    throwIfAborted(options?.signal);
    if (attempt > 0) {
      options?.onUploadProgress?.(0);
      await sleep(Math.min(4000, 700 * Math.pow(1.8, attempt - 1)), options?.signal);
    }
    try {
      await xhrPatchDocument(url, bodyJson, tokenRef.value, options);
      return;
    } catch (err) {
      lastErr = err;
      if ((err as { name?: string })?.name === 'AbortError' || options?.signal?.aborted) {
        throw createAbortError();
      }
      const status = (err as HttpError)?.status;
      if (status === 401 || status === 403) {
        if (!refreshedAuth) {
          refreshedAuth = true;
          tokenRef.value = await getFreshIdToken(true);
          continue;
        }
        throw err;
      }
      if (status === 400 || status === 404 || status === 429) {
        throw err;
      }
      if (attempt >= REQUEST_MAX_RETRIES) {
        throw err;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upload failed. Please try again.');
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
 * Uploads any audio, video, or PDF file directly to Firestore via independent
 * HTTP REST requests with true byte-level progress (1% -> 100%), real abort
 * cancellation, and zero SDK write-queue stalls.
 * 100% free on Firebase Starter Tier — NO paid Storage upgrade needed!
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

  let highestPct = 1;
  const emitProgress = (rawPct: number) => {
    const clamped = Math.max(1, Math.min(100, Math.round(rawPct)));
    if (clamped >= highestPct) {
      highestPct = clamped;
      onProgress?.(highestPct);
    }
  };
  emitProgress(1);

  const tokenRef = { value: await getFreshIdToken(false) };
  throwIfAborted(options?.signal);

  const totalBytes = file.size;
  const chunkBytes = Math.max(DEFAULT_CHUNK_BYTES, Math.ceil(totalBytes / MAX_CHUNKS));
  const chunkCount = Math.max(1, Math.ceil(totalBytes / chunkBytes));
  const mediaId = `mf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const mimeType = inferMimeType(file.name, file.type).slice(0, 120);
  const safeName = (file.name || 'media').slice(0, 180);

  const chunkFractions = new Array<number>(chunkCount).fill(0);
  const chunkWeights = new Array<number>(chunkCount).fill(0).map((_, idx) => {
    const start = idx * chunkBytes;
    const end = Math.min(totalBytes, start + chunkBytes);
    return Math.max(1, end - start);
  });
  const totalWeight = chunkWeights.reduce((acc, w) => acc + w, 0);

  const updateAggregateProgress = () => {
    let weightedDone = 0;
    for (let idx = 0; idx < chunkCount; idx++) {
      weightedDone += chunkFractions[idx] * chunkWeights[idx];
    }
    const pct = 1 + (weightedDone / totalWeight) * 95; // 1% -> 96%
    emitProgress(pct);
  };

  const writtenChunks: number[] = [];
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

  const runWorker = async () => {
    while (true) {
      if (fatalError || localController.signal.aborted) return;
      const i = nextIndex++;
      if (i >= chunkCount) return;

      const start = i * chunkBytes;
      const end = Math.min(totalBytes, start + chunkBytes);

      let sliceBuf: ArrayBuffer;
      try {
        sliceBuf = await file.slice(start, end).arrayBuffer();
      } catch {
        if (!fatalError) {
          fatalError = new Error('Could not read the selected file from your device. Please pick it again.');
        }
        localController.abort();
        return;
      }

      const b64 = uint8ToBase64(new Uint8Array(sliceBuf));
      const chunkUrl = `${FIRESTORE_REST_BASE}/mediaFiles/${encodeURIComponent(mediaId)}/chunks/${i}`;
      const chunkBody = JSON.stringify({
        fields: {
          index: { integerValue: String(i) },
          data: { stringValue: b64 },
        },
      });

      try {
        await patchDocWithRetry(chunkUrl, chunkBody, tokenRef, {
          signal: localController.signal,
          onUploadProgress: (fraction) => {
            chunkFractions[i] = fraction;
            updateAggregateProgress();
          },
        });
      } catch (writeErr) {
        const isAbort = (writeErr as { name?: string })?.name === 'AbortError';
        if (!fatalError || ((fatalError as { name?: string })?.name === 'AbortError' && !isAbort)) {
          fatalError = writeErr;
        }
        localController.abort();
        return;
      }

      chunkFractions[i] = 1;
      writtenChunks.push(i);
      updateAggregateProgress();
    }
  };

  try {
    const workerCount = Math.min(UPLOAD_CONCURRENCY, chunkCount);
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

    if (fatalError) {
      throw fatalError;
    }
    throwIfAborted(options?.signal);

    emitProgress(97);

    const metaUrl = `${FIRESTORE_REST_BASE}/mediaFiles/${encodeURIComponent(mediaId)}`;
    const metaBody = JSON.stringify({
      fields: {
        mediaId: { stringValue: mediaId },
        fileName: { stringValue: safeName },
        mimeType: { stringValue: mimeType },
        sizeBytes: { integerValue: String(totalBytes) },
        chunkCount: { integerValue: String(chunkCount) },
        createdAt: { timestampValue: new Date().toISOString() },
      },
    });

    await patchDocWithRetry(metaUrl, metaBody, tokenRef, {
      signal: options?.signal,
    });
  } catch (err) {
    const errStatus = (err as HttpError)?.status;
    if (writtenChunks.length > 0 && errStatus !== 429) {
      const cleanupToken = tokenRef.value;
      void Promise.all(
        writtenChunks.map((idx) =>
          xhrDeleteDocument(
            `${FIRESTORE_REST_BASE}/mediaFiles/${encodeURIComponent(mediaId)}/chunks/${idx}`,
            cleanupToken,
          ),
        ),
      );
    }
    throw err;
  } finally {
    if (options?.signal) {
      options.signal.removeEventListener('abort', forwardAbort);
    }
  }

  // Cache the original File blob locally immediately so preview/replay is instantaneous
  await putCachedBlob(mediaId, file.slice(0, file.size, mimeType));
  emitProgress(100);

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
