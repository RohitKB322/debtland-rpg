import {
  deserializeWorld,
  type SaveMeta,
  type SerializedSnapshot,
  serializeWorld,
} from './snapshot.ts';
import type { WorldState } from '../domain/types.ts';
import { checkInvariants } from '../registry/centralRegistry.ts';

const DB_NAME = 'debtland_saves_v1';
const DB_VERSION = 1;
const STORE_META = 'slots_meta';
const STORE_DATA = 'slots_data';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'slotId' });
      }
      if (!db.objectStoreNames.contains(STORE_DATA)) {
        db.createObjectStore(STORE_DATA, { keyPath: 'slotId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export const IndexedDbStore = {
  async requestPersistence(): Promise<void> {
    try {
      if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
        await navigator.storage.persist();
      }
    } catch {
      // Non-fatal
    }
  },

  async listSaves(): Promise<SaveMeta[]> {
    try {
      const db = await openDb();
      return await new Promise<SaveMeta[]>((resolve, reject) => {
        const tx = db.transaction(STORE_META, 'readonly');
        const req = tx.objectStore(STORE_META).getAll();
        req.onsuccess = () => {
          const items = (req.result as SaveMeta[]).sort((a, b) =>
            b.savedAt.localeCompare(a.savedAt)
          );
          resolve(items);
        };
        req.onerror = () => reject(req.error);
      });
    } catch {
      return [];
    }
  },

  async saveToSlot(
    world: WorldState,
    slotId: string,
    name: string,
    isAutosave = false,
    generation?: number
  ): Promise<SaveMeta> {
    const snap = serializeWorld(world, slotId, name, isAutosave, generation);
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_META, STORE_DATA], 'readwrite');
      tx.objectStore(STORE_DATA).put({ slotId, bodyJson: snap.bodyJson });
      tx.objectStore(STORE_META).put(snap.meta);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return snap.meta;
  },

  async saveRollingAutosave(world: WorldState): Promise<SaveMeta> {
    const existing = (await this.listSaves()).filter((s) => s.isAutosave);
    const nextGen = existing.length > 0 ? Math.max(...existing.map((s) => s.generation ?? 0)) + 1 : 1;
    const slotIdx = nextGen % 3;
    const slotId = `autosave-${slotIdx}`;
    return this.saveToSlot(world, slotId, `Autosave (Y${world.config.baseYear + Math.floor(world.week / 52)} W${(world.week % 52) + 1})`, true, nextGen);
  },

  async loadSlot(slotId: string): Promise<{ world: WorldState; meta: SaveMeta; usedFallback?: string }> {
    const db = await openDb();
    const readSlot = (id: string) =>
      new Promise<SerializedSnapshot | null>((resolve, reject) => {
        const tx = db.transaction([STORE_META, STORE_DATA], 'readonly');
        const mReq = tx.objectStore(STORE_META).get(id);
        const dReq = tx.objectStore(STORE_DATA).get(id);
        tx.oncomplete = () => {
          if (!mReq.result || !dReq.result) resolve(null);
          else resolve({ meta: mReq.result, bodyJson: dReq.result.bodyJson });
        };
        tx.onerror = () => reject(tx.error);
      });

    const primary = await readSlot(slotId);
    if (!primary) throw new Error(`Save slot "${slotId}" not found.`);

    try {
      const world = deserializeWorld(primary);
      const violations = checkInvariants(world);
      if (violations.length > 0) {
        throw new Error(`Invariant check failed (${violations[0].rule})`);
      }
      return { world, meta: primary.meta };
    } catch (err) {
      // Attempt fallback to another autosave generation if primary was autosave
      if (primary.meta.isAutosave) {
        const all = (await this.listSaves()).filter((s) => s.isAutosave && s.slotId !== slotId);
        for (const candidate of all) {
          const snap = await readSlot(candidate.slotId);
          if (!snap) continue;
          try {
            const world = deserializeWorld(snap);
            return {
              world,
              meta: snap.meta,
              usedFallback: `Primary autosave was damaged; restored ${candidate.name}.`,
            };
          } catch {
            continue;
          }
        }
      }
      throw err;
    }
  },

  async deleteSlot(slotId: string): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_META, STORE_DATA], 'readwrite');
      tx.objectStore(STORE_META).delete(slotId);
      tx.objectStore(STORE_DATA).delete(slotId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
};
