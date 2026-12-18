/**
 * Per-session-year cache of Track Admission rows, stored in IndexedDB.
 *
 * The saved entry keeps the year, the exact date range, the row count and the
 * fetch time, so a matching year + dates reloads without a second ERP fetch.
 * This is the browser analogue of the reference app's data/<year>.csv +
 * <year>_meta.json pair; a year has about 36,000 rows, which rules out
 * localStorage but fits IndexedDB.
 */

import type { AdmissionRecord } from "./types";

const DB_NAME = "k12-admission-cache";
const STORE = "years";
const MAX_CACHED_YEARS = 4;

export type AdmissionCacheEntry = {
  year: string;
  session: string;
  start: string;
  end: string;
  rowCount: number;
  fetchedAt: string;
  rows: AdmissionRecord[];
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: "year" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Read one year's saved entry, or null. Never throws. */
export async function readAdmissionCache(year: string): Promise<AdmissionCacheEntry | null> {
  try {
    const db = await openDb();
    return await new Promise<AdmissionCacheEntry | null>((resolve, reject) => {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(year);
      request.onsuccess = () => resolve((request.result as AdmissionCacheEntry) ?? null);
      request.onerror = () => reject(request.error);
    }).finally(() => db.close());
  } catch {
    return null; // private mode or storage blocked — the app works without cache
  }
}

/** Save one year's rows and drop the oldest entries beyond MAX_CACHED_YEARS. Never throws. */
export async function writeAdmissionCache(entry: AdmissionCacheEntry): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }).finally(() => db.close());
    await pruneCache();
  } catch {
    /* cache is best-effort */
  }
}

async function pruneCache(): Promise<void> {
  const db = await openDb();
  try {
    const all = await new Promise<AdmissionCacheEntry[]>((resolve, reject) => {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
      request.onsuccess = () => resolve((request.result as AdmissionCacheEntry[]) ?? []);
      request.onerror = () => reject(request.error);
    });
    if (all.length <= MAX_CACHED_YEARS) return;
    const evict = all
      .sort((a, b) => new Date(a.fetchedAt).getTime() - new Date(b.fetchedAt).getTime())
      .slice(0, all.length - MAX_CACHED_YEARS)
      .map((entry) => entry.year);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      for (const year of evict) store.delete(year);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Drop one year's cache entry. Never throws. */
export async function deleteAdmissionCache(year: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(year);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }).finally(() => db.close());
  } catch {
    /* ignore */
  }
}
