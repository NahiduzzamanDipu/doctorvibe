/** Local prescription drafts in IndexedDB. Survives refresh, crash, power loss and offline periods.
 *  A local draft is never treated as issued — only the server can finalize. */
import type { DraftData } from "./types";

export type LocalDraft = {
  clientId: string;
  data: DraftData;
  baseVersion: number | null; // server version this local copy is based on
  dirty: boolean; // has changes not yet confirmed by the server
  patientName: string;
  updatedAt: number;
  serverId?: string;
  finalized?: boolean;
};

const DB = "doctorvibe";
const STORE = "rx_drafts";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "clientId" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const draftStore = {
  available: () => typeof indexedDB !== "undefined",
  get: (id: string) => tx<LocalDraft | undefined>("readonly", (s) => s.get(id)),
  put: (d: LocalDraft) => tx("readwrite", (s) => s.put(d)),
  remove: (id: string) => tx("readwrite", (s) => s.delete(id)),
  all: () => tx<LocalDraft[]>("readonly", (s) => s.getAll()),
};
