import { LEGACY_CATALOG_IMAGE_DB, LEGACY_FLOORPLAN_DB } from './legacyData.ts';
import type { LegacyBlob, LegacyRaw } from './legacyData.ts';

const STORE_NAME = 'images';

/** Opens an existing database without creating it as a side effect of looking. */
async function openExisting(name: string): Promise<IDBDatabase | null> {
  if (!globalThis.indexedDB) return null;
  if (typeof indexedDB.databases === 'function') {
    const databases = await indexedDB.databases();
    if (!databases.some(database => database.name === name)) return null;
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    let missing = false;
    request.onupgradeneeded = () => {
      // The database did not exist yet: abort so nothing is created in the user's browser.
      missing = true;
      request.transaction?.abort();
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => (missing ? resolve(null) : reject(request.error ?? new Error(`Could not open ${name}.`)));
    request.onblocked = () => reject(new Error(`${name} is busy in another tab. Close other tabs and retry.`));
  });
}

async function readImages(name: string): Promise<Record<string, LegacyBlob>> {
  const database = await openExisting(name);
  if (!database) return {};
  try {
    if (!database.objectStoreNames.contains(STORE_NAME)) return {};
    const records = await new Promise<Array<{ id: string; blob: Blob }>>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error(`Could not read ${name}.`));
    });
    return Object.fromEntries(
      records
        .filter(record => typeof record.id === 'string' && record.blob instanceof Blob)
        .map(record => [record.id, { blob: record.blob, name: (record.blob as File).name }])
    );
  } finally {
    database.close();
  }
}

/** Reads (never writes) the browser's old localStorage and IndexedDB data for this origin. */
export async function readLegacyRaw(): Promise<LegacyRaw> {
  const stored: Record<string, string> = {};
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith('spaceuse.')) {
      const value = localStorage.getItem(key);
      if (value !== null) stored[key] = value;
    }
  }
  const [floorPlanFiles, catalogPhotos] = await Promise.all([
    readImages(LEGACY_FLOORPLAN_DB),
    readImages(LEGACY_CATALOG_IMAGE_DB)
  ]);
  return { localStorage: stored, floorPlanFiles, catalogPhotos };
}
