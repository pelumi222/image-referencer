import type { LibraryPhoto, Project } from "./types";
import type { SearchRecord, Signal } from "./taste";

const DB_NAME = "image-referencer";
type StoreName = "projects" | "library" | "signals" | "searches";

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 3);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ["projects", "library", "signals", "searches"]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error);
  });
}

export async function listProjects(): Promise<Project[]> {
  const all = await tx<Project[]>("projects", "readonly", (s) => s.getAll());
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}
export const saveProject = (p: Project) => tx("projects", "readwrite", (s) => s.put(p));
export const deleteProject = (id: string) => tx("projects", "readwrite", (s) => s.delete(id));

export async function listLibrary(): Promise<LibraryPhoto[]> {
  const all = await tx<LibraryPhoto[]>("library", "readonly", (s) => s.getAll());
  return all.sort((a, b) => b.savedAt - a.savedAt);
}
export const savePhoto = (p: LibraryPhoto) => tx("library", "readwrite", (s) => s.put(p));
export const deletePhoto = (id: string) => tx("library", "readwrite", (s) => s.delete(id));

/** Taste memory on this device (see src/lib/taste.ts) */
export async function addSignals(signals: Signal[]) {
  const db = await open();
  return new Promise<void>((resolve, reject) => {
    const t = db.transaction("signals", "readwrite");
    const s = t.objectStore("signals");
    for (const sig of signals) s.put(sig);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
export const listSignals = () => tx<Signal[]>("signals", "readonly", (s) => s.getAll());
export const saveSearch = (r: SearchRecord) => tx("searches", "readwrite", (s) => s.put(r));
