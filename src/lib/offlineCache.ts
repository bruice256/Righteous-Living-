import type { ContentItem } from '../types';
import {
  clearAllCachedBlobs,
  extractMediaId,
  isFirestoreMediaUrl,
  loadFirestoreMediaBlob,
  removeCachedBlob,
} from './firestoreMedia';

const OFFLINE_CACHE_NAME = 'selah-offline-media-v1';
const OFFLINE_INDEX_KEY = 'selah_offline_items_v1';

export interface OfflineRecord {
  item: ContentItem;
  savedAt: string;
  cachedMediaUrl?: string;
  sizeBytes: number;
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

function saveOfflineRecords(records: OfflineRecord[]): void {
  localStorage.setItem(OFFLINE_INDEX_KEY, JSON.stringify(records));
}

export function isItemSavedOffline(contentId: string): boolean {
  return getOfflineRecords().some((r) => r.item.id === contentId);
}

export async function saveItemOffline(item: ContentItem): Promise<OfflineRecord> {
  let cachedMediaUrl: string | undefined;
  let sizeBytes = item.fileSizeBytes || 0;

  if (item.mediaUrl && isFirestoreMediaUrl(item.mediaUrl)) {
    try {
      const res = await loadFirestoreMediaBlob(item.mediaUrl, item.mimeType);
      sizeBytes = res.sizeBytes || sizeBytes;
      cachedMediaUrl = item.mediaUrl;
    } catch (err) {
      console.warn('Could not cache Firestore media offline, saving synced text offline:', err);
    }
  } else if (item.mediaUrl && 'caches' in window && (item.mediaUrl.startsWith('/') || item.mediaUrl.startsWith(window.location.origin))) {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      const response = await fetch(item.mediaUrl);
      if (response.ok) {
        const clone = response.clone();
        const blob = await clone.blob();
        sizeBytes = blob.size || sizeBytes;
        await cache.put(item.mediaUrl, response);
        cachedMediaUrl = item.mediaUrl;
      }
    } catch (err) {
      console.warn('Could not cache media binary offline, saving synced text offline:', err);
    }
  }

  // Approximate text JSON size if no media binary
  if (!sizeBytes) {
    sizeBytes = new Blob([JSON.stringify(item)]).size;
  }

  const record: OfflineRecord = {
    item,
    savedAt: new Date().toISOString(),
    cachedMediaUrl,
    sizeBytes,
  };

  const existing = getOfflineRecords().filter((r) => r.item.id !== item.id);
  saveOfflineRecords([record, ...existing]);
  return record;
}

export async function removeItemOffline(contentId: string): Promise<void> {
  const records = getOfflineRecords();
  const target = records.find((r) => r.item.id === contentId);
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
  if ('caches' in window) {
    await caches.delete(OFFLINE_CACHE_NAME);
  }
  localStorage.removeItem(OFFLINE_INDEX_KEY);
}
