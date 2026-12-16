/**
 * IndexedDB storage for the custom fairy `.glb` binary (Charter A3).
 * The binary is only ever rendered client-side, so it lives in the browser —
 * zero SQLite schema change, fully reversible.
 */

const DB_NAME = 'manor-glb';
const STORE_NAME = 'avatars';
const KEY = 'manor.custom-glb';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed.'));
  });
}

function tx<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_NAME, mode);
    const request = run(t.objectStore(STORE_NAME));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

/** Persist the custom GLB bytes. */
export async function saveCustomGlb(buffer: ArrayBuffer): Promise<void> {
  const db = await openDb();
  try {
    await tx(db, 'readwrite', (store) => store.put(buffer, KEY));
  } finally {
    db.close();
  }
}

/** Load the persisted custom GLB bytes, or null when absent. */
export async function loadCustomGlb(): Promise<ArrayBuffer | null> {
  const db = await openDb();
  try {
    const value = await tx(db, 'readonly', (store) => store.get(KEY));
    return (value as ArrayBuffer | undefined) ?? null;
  } finally {
    db.close();
  }
}

/** Remove the persisted custom GLB bytes (reset to built-in fairy). */
export async function clearCustomGlb(): Promise<void> {
  const db = await openDb();
  try {
    await tx(db, 'readwrite', (store) => store.delete(KEY));
  } finally {
    db.close();
  }
}
