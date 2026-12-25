import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from './firebase';

const RAW_CHUNK_BYTES = 520 * 1024; // ~693 KB base64 (< 1 MiB Firestore doc limit)
export const MAX_FREE_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB per file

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

/**
 * Uploads any audio, video, or PDF file directly to Firestore in safe ~520 KB chunks.
 * 100% free on Firebase Starter Tier — NO paid Storage upgrade, NO credit card needed!
 */
export async function uploadMediaToFirestore(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<{
  mediaId: string;
  mediaUrl: string;
  downloadUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
}> {
  if (file.size > MAX_FREE_UPLOAD_BYTES) {
    throw new Error('File is larger than 20 MB. Please compress it or paste a direct HTTPS link below.');
  }
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const chunkCount = Math.max(1, Math.ceil(bytes.length / RAW_CHUNK_BYTES));
  const mediaId = `mf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const mimeType = inferMimeType(file.name, file.type);
  const safeName = (file.name || 'media').slice(0, 180);

  // Write chunks sequentially with progress feedback
  for (let i = 0; i < chunkCount; i++) {
    const start = i * RAW_CHUNK_BYTES;
    const end = Math.min(bytes.length, start + RAW_CHUNK_BYTES);
    const slice = bytes.subarray(start, end);
    const b64 = uint8ToBase64(slice);
    await setDoc(doc(db, 'mediaFiles', mediaId, 'chunks', String(i)), {
      index: i,
      data: b64,
    });
    if (onProgress) {
      onProgress(Math.round(((i + 1) / chunkCount) * 100));
    }
  }

  await setDoc(doc(db, 'mediaFiles', mediaId), {
    mediaId,
    fileName: safeName,
    mimeType,
    sizeBytes: bytes.length,
    chunkCount,
    createdAt: serverTimestamp(),
  });

  // Also cache locally immediately so the owner can preview instantly with 0 reads
  await putCachedBlob(mediaId, new Blob([bytes], { type: mimeType }));

  const url = `firestore://${mediaId}`;
  return {
    mediaId,
    mediaUrl: url,
    downloadUrl: url,
    fileName: safeName,
    mimeType,
    sizeBytes: bytes.length,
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
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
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
