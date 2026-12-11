import { apiFetch } from './api.js';

const DB_NAME = 'sahayak_offline_db';
const STORE = 'scan_queue';

function openQueueDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineScan({ shopId, stitch = false, demoMode = false, files }) {
  const db = await openQueueDb();
  const id = `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const serializedFiles = await Promise.all(
    files.map(async (f) => ({
      name: f.name || 'shelf.jpg',
      type: f.type || 'image/jpeg',
      buffer: await f.arrayBuffer(),
    }))
  );
  const item = {
    id,
    clientRef: id,
    shopId: String(shopId),
    stitch: Boolean(stitch),
    demoMode: Boolean(demoMode),
    files: serializedFiles,
    createdAt: new Date().toISOString(),
  };
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return item;
}

export async function listOfflineScans(shopId = null) {
  const db = await openQueueDb();
  const items = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return shopId ? items.filter((i) => String(i.shopId) === String(shopId)) : items;
}

export async function removeOfflineScan(id) {
  const db = await openQueueDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function syncOfflineScans(shopId) {
  if (!navigator.onLine) return { synced: 0, failed: 0 };
  const pending = await listOfflineScans(shopId);
  let synced = 0;
  let failed = 0;
  for (const entry of pending) {
    try {
      const form = new FormData();
      entry.files.forEach((f, idx) => {
        const blob = new Blob([f.buffer], { type: f.type || 'image/jpeg' });
        form.append('images', blob, f.name || `shelf_${idx}.jpg`);
      });
      form.append('stitch', entry.stitch ? 'true' : 'false');
      form.append('demoMode', entry.demoMode ? 'true' : 'false');
      form.append('clientRef', entry.clientRef);
      await apiFetch('/api/scans', { method: 'POST', body: form });
      await removeOfflineScan(entry.id);
      synced += 1;
    } catch {
      failed += 1;
    }
  }
  return { synced, failed };
}
