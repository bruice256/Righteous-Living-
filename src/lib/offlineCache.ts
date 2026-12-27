import type { ContentItem } from '../types';
import {
  clearAllCachedBlobs,
  extractMediaId,
  isFirestoreMediaUrl,
  loadFirestoreMediaBlob,
  removeCachedBlob,
} from './firestoreMedia';
import { resolveMediaLink } from './mediaLinkResolver';

const OFFLINE_CACHE_NAME = 'selah-offline-media-v1';
const OFFLINE_INDEX_KEY = 'selah_offline_items_v1';
const OFFLINE_BLOB_DB = 'selah_offline_blobs_v2';
const OFFLINE_BLOB_STORE = 'blobs';

export interface OfflineRecord {
  item: ContentItem;
  savedAt: string;
  cachedMediaUrl?: string;
  cachedBlobKey?: string;
  sizeBytes: number;
}

function openOfflineBlobDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OFFLINE_BLOB_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OFFLINE_BLOB_STORE)) {
        db.createObjectStore(OFFLINE_BLOB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function putOfflineBlob(key: string, blob: Blob): Promise<boolean> {
  try {
    const db = await openOfflineBlobDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_BLOB_STORE, 'readwrite');
      tx.objectStore(OFFLINE_BLOB_STORE).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

export async function getOfflineMediaBlob(contentId: string): Promise<Blob | null> {
  try {
    const db = await openOfflineBlobDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(OFFLINE_BLOB_STORE, 'readonly');
      const req = tx.objectStore(OFFLINE_BLOB_STORE).get(contentId);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function deleteOfflineBlob(key: string): Promise<void> {
  try {
    const db = await openOfflineBlobDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(OFFLINE_BLOB_STORE, 'readwrite');
      tx.objectStore(OFFLINE_BLOB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

async function clearOfflineBlobDb(): Promise<void> {
  try {
    const db = await openOfflineBlobDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(OFFLINE_BLOB_STORE, 'readwrite');
      tx.objectStore(OFFLINE_BLOB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

export function getOfflineRecords(): OfflineRecord[] {
  try {
    const raw = localStorage.getItem(OFFLINE_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function stripHeavyCoverForIndex(item: ContentItem): ContentItem {
  // Prevent large base64 cover images from overflowing localStorage quota
  if (item.coverImageUrl && item.coverImageUrl.startsWith('data:') && item.coverImageUrl.length > 4000) {
    return { ...item, coverImageUrl: '' };
  }
  return item;
}

function saveOfflineRecords(records: OfflineRecord[]): void {
  const sanitized = records.map((r) => ({ ...r, item: stripHeavyCoverForIndex(r.item) }));
  try {
    localStorage.setItem(OFFLINE_INDEX_KEY, JSON.stringify(sanitized));
  } catch {
    // If localStorage is full, drop older summaries/cues from metadata safely while preserving latest item
    const slim = sanitized.map((r) => ({
      ...r,
      item: { ...r.item, coverImageUrl: '', summary: (r.item.summary || '').slice(0, 400) },
    }));
    localStorage.setItem(OFFLINE_INDEX_KEY, JSON.stringify(slim));
  }
}

export function isItemSavedOffline(contentId: string): boolean {
  return getOfflineRecords().some((r) => r.item.id === contentId);
}

async function fetchExternalMediaBlob(rawUrl: string): Promise<Blob | null> {
  const resolved = resolveMediaLink(rawUrl);
  const candidate = resolved.url || rawUrl;
  if (!candidate || candidate.startsWith('firestore://')) return null;

  // Try direct fetch first (works on Internet Archive, Dropbox raw=1, GitHub raw, CORS-enabled hosts)
  if (resolved.mode === 'direct' || candidate.includes('drive.google.com/uc')) {
    try {
      const resp = await fetch(candidate, { mode: 'cors' });
      if (resp.ok) {
        const ct = resp.headers.get('content-type') || '';
        if (!ct.includes('text/html')) {
          const blob = await resp.blob();
          if (blob.size > 0) return blob;
        }
      }
    } catch {
      // Fall through to same-origin media proxy
    }

    // Fallback via app's own /api/media-proxy when running with the Express server
    if (typeof window !== 'undefined' && window.location.protocol.startsWith('http') && !window.location.hostname.includes('localhost.localdomain')) {
      try {
        const proxied = await fetch(`/api/media-proxy?url=${encodeURIComponent(candidate)}`);
        if (proxied.ok) {
          const ct = proxied.headers.get('content-type') || '';
          if (!ct.includes('text/html')) {
            const blob = await proxied.blob();
            if (blob.size > 0) return blob;
          }
        }
      } catch {
        // Standalone APK or network issue — fall through gracefully
      }
    }
  }

  return null;
}

export async function saveItemOffline(item: ContentItem): Promise<OfflineRecord & { mediaCached: boolean }> {
  let cachedMediaUrl: string | undefined;
  let cachedBlobKey: string | undefined;
  let mediaCached = false;
  let sizeBytes = item.fileSizeBytes || 0;

  if (item.mediaUrl && isFirestoreMediaUrl(item.mediaUrl)) {
    try {
      const res = await loadFirestoreMediaBlob(item.mediaUrl, item.mimeType);
      sizeBytes = res.sizeBytes || sizeBytes;
      cachedMediaUrl = item.mediaUrl;
      mediaCached = true;
    } catch (err) {
      console.warn('Could not cache Firestore media offline, saving synced text offline:', err);
    }
  } else if (item.mediaUrl && (item.mediaUrl.startsWith('https://') || item.mediaUrl.startsWith('http://') || item.mediaUrl.startsWith('/'))) {
    const absoluteUrl = item.mediaUrl.startsWith('/')
      ? `${window.location.origin}${item.mediaUrl}`
      : item.mediaUrl;
    const blob = await fetchExternalMediaBlob(absoluteUrl);
    if (blob && blob.size > 0) {
      const stored = await putOfflineBlob(item.id, blob);
      if (stored) {
        cachedBlobKey = item.id;
        cachedMediaUrl = item.mediaUrl;
        sizeBytes = blob.size;
        mediaCached = true;
      }
    }
    // Also attempt CacheStorage for same-origin URLs
    if (!mediaCached && 'caches' in window && (item.mediaUrl.startsWith('/') || item.mediaUrl.startsWith(window.location.origin))) {
      try {
        const cache = await caches.open(OFFLINE_CACHE_NAME);
        const response = await fetch(item.mediaUrl);
        if (response.ok) {
          const clone = response.clone();
          const b = await clone.blob();
          sizeBytes = b.size || sizeBytes;
          await cache.put(item.mediaUrl, response);
          cachedMediaUrl = item.mediaUrl;
          mediaCached = true;
        }
      } catch {
        // Ignore
      }
    }
  }

  // Approximate text JSON size if no media binary
  if (!sizeBytes) {
    sizeBytes = new Blob([JSON.stringify(stripHeavyCoverForIndex(item))]).size;
  }

  const record: OfflineRecord = {
    item: stripHeavyCoverForIndex(item),
    savedAt: new Date().toISOString(),
    cachedMediaUrl,
    cachedBlobKey,
    sizeBytes,
  };

  const existing = getOfflineRecords().filter((r) => r.item.id !== item.id);
  saveOfflineRecords([record, ...existing]);
  return { ...record, mediaCached };
}

export async function removeItemOffline(contentId: string): Promise<void> {
  const records = getOfflineRecords();
  const target = records.find((r) => r.item.id === contentId);
  if (target?.cachedBlobKey) {
    await deleteOfflineBlob(target.cachedBlobKey);
  }
  await deleteOfflineBlob(contentId);
  if (target?.cachedMediaUrl && isFirestoreMediaUrl(target.cachedMediaUrl)) {
    await removeCachedBlob(extractMediaId(target.cachedMediaUrl));
  } else if (target?.cachedMediaUrl && 'caches' in window) {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      await cache.delete(target.cachedMediaUrl);
    } catch {
      // Ignore cache delete errors
    }
  }
  saveOfflineRecords(records.filter((r) => r.item.id !== contentId));
}

export async function clearAllOfflineData(): Promise<void> {
  await clearAllCachedBlobs();
  await clearOfflineBlobDb();
  if ('caches' in window) {
    await caches.delete(OFFLINE_CACHE_NAME);
  }
  localStorage.removeItem(OFFLINE_INDEX_KEY);
}
