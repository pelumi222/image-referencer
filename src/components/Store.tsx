"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CanvasItem, LibraryPhoto, Project } from "@/lib/types";
import * as db from "@/lib/db";
import { colorTagsFromPalette, fetchRemoteImage, prepareImage, uid } from "@/lib/image";

export type View = { kind: "discover" } | { kind: "library" } | { kind: "pinterest" } | { kind: "project"; id: string };

export type PinterestStatus = { configured: boolean; connected: boolean; username?: string; publicSearch: boolean };

type PhotoMeta = { sourceUrl?: string; credit?: string; styleTags?: string[] };

type Store = {
  ready: boolean;
  projects: Project[];
  library: LibraryPhoto[];
  photoById: Map<string, LibraryPhoto>;
  view: View;
  setView: (v: View) => void;
  /** The project new photos go to by default (last one opened) */
  targetProjectId: string | null;
  setTargetProjectId: (id: string) => void;
  error: string | null;
  setError: (e: string | null) => void;
  busy: number;

  /** Pinterest connection (null while loading) */
  pinterest: PinterestStatus | null;
  refreshPinterest: () => Promise<void>;

  createProject: (name?: string) => Promise<Project>;
  updateProject: (id: string, fn: (p: Project) => Project) => void;
  removeProject: (id: string) => Promise<void>;

  /** Save image files/blobs to the library. Returns the new photos. */
  addBlobsToLibrary: (blobs: { blob: Blob; meta?: PhotoMeta }[]) => Promise<LibraryPhoto[]>;
  /** Fetch a remote image and save it to the library (or return the existing copy). */
  addUrlToLibrary: (url: string, meta?: PhotoMeta) => Promise<LibraryPhoto>;
  updatePhoto: (id: string, patch: Partial<LibraryPhoto>) => void;
  removePhoto: (id: string) => Promise<void>;

  /** Place library photos on a project canvas, around `at` (world coordinates). */
  placeOnProject: (projectId: string, photos: LibraryPhoto[], at?: { x: number; y: number }) => void;
};

const Ctx = createContext<Store | null>(null);

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside <StoreProvider>");
  return s;
}

async function loadPinterestStatus(): Promise<PinterestStatus> {
  try {
    const res = await fetch("/api/pinterest/status", { cache: "no-store" });
    return (await res.json()) as PinterestStatus;
  } catch {
    return { configured: false, connected: false, publicSearch: false };
  }
}

function newProject(name: string): Project {
  const now = Date.now();
  return { id: uid(), name, createdAt: now, updatedAt: now, items: [] };
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [library, setLibrary] = useState<LibraryPhoto[]>([]);
  const [view, setViewState] = useState<View>({ kind: "discover" });
  const [targetProjectId, setTargetProjectId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(0);
  const [pinterest, setPinterest] = useState<PinterestStatus | null>(null);
  const saveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    Promise.all([db.listProjects(), db.listLibrary()])
      .then(async ([ps, lib]) => {
        if (ps.length === 0) {
          const p = newProject("My first project");
          await db.saveProject(p);
          ps = [p];
        }
        setProjects(ps);
        setLibrary(lib);
        setTargetProjectId(ps[0].id);
        setReady(true);
      })
      .catch(() => setError("Could not open browser storage."));
  }, []);

  const refreshPinterest = useCallback(async () => setPinterest(await loadPinterestStatus()), []);

  // Check the Pinterest connection, and open the Pinterest view after signing in
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("pinterest");
    if (result) {
      url.searchParams.delete("pinterest");
      window.history.replaceState(null, "", url);
    }
    loadPinterestStatus().then((status) => {
      setPinterest(status);
      if (!result) return;
      setViewState({ kind: "pinterest" });
      if (result === "denied") setError("Pinterest wasn't connected because access was declined.");
      else if (result === "error") setError("Couldn't connect to Pinterest. Please try again.");
      else if (result === "not-configured") setError("Pinterest isn't set up for this app yet.");
    });
  }, []);

  const setView = useCallback((v: View) => {
    setViewState(v);
    if (v.kind === "project") setTargetProjectId(v.id);
  }, []);

  const photoById = useMemo(() => new Map(library.map((p) => [p.id, p])), [library]);

  const persistLater = useCallback((key: string, fn: () => Promise<unknown>) => {
    const timers = saveTimers.current;
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => fn().catch(() => setError("Saving failed. Your browser storage may be full.")), 300),
    );
  }, []);

  const createProject = useCallback(async (name = "Untitled project") => {
    const p = newProject(name);
    await db.saveProject(p);
    setProjects((prev) => [p, ...prev]);
    return p;
  }, []);

  const updateProject = useCallback(
    (id: string, fn: (p: Project) => Project) => {
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          const next = { ...fn(p), updatedAt: Date.now() };
          persistLater(`p-${id}`, () => db.saveProject(next));
          return next;
        }),
      );
    },
    [persistLater],
  );

  const removeProject = useCallback(
    async (id: string) => {
      await db.deleteProject(id);
      let rest = projects.filter((p) => p.id !== id);
      if (rest.length === 0) {
        const fresh = newProject("Untitled project");
        await db.saveProject(fresh);
        rest = [fresh];
      }
      setProjects(rest);
      if (targetProjectId === id) setTargetProjectId(rest[0].id);
      if (view.kind === "project" && view.id === id) setViewState({ kind: "project", id: rest[0].id });
    },
    [projects, targetProjectId, view],
  );

  const addBlobsToLibrary = useCallback(async (blobs: { blob: Blob; meta?: PhotoMeta }[]) => {
    setBusy((n) => n + 1);
    try {
      const prepared = await Promise.all(blobs.map((b) => prepareImage(b.blob)));
      const now = Date.now();
      const photos: LibraryPhoto[] = prepared.map((p, i) => ({
        id: uid(),
        src: p.src,
        width: p.width,
        height: p.height,
        palette: p.palette,
        colorTags: colorTagsFromPalette(p.palette),
        styleTags: blobs[i].meta?.styleTags ?? [],
        sourceUrl: blobs[i].meta?.sourceUrl,
        credit: blobs[i].meta?.credit,
        savedAt: now + i,
      }));
      await Promise.all(photos.map(db.savePhoto));
      setLibrary((prev) => [...photos.slice().reverse(), ...prev]);
      return photos;
    } finally {
      setBusy((n) => n - 1);
    }
  }, []);

  const addUrlToLibrary = useCallback(
    async (url: string, meta?: PhotoMeta) => {
      const existing = library.find((p) => p.sourceUrl === url);
      if (existing) return existing;
      setBusy((n) => n + 1);
      try {
        const blob = await fetchRemoteImage(url);
        const [photo] = await addBlobsToLibrary([{ blob, meta: { ...meta, sourceUrl: url } }]);
        return photo;
      } finally {
        setBusy((n) => n - 1);
      }
    },
    [library, addBlobsToLibrary],
  );

  const updatePhoto = useCallback(
    (id: string, patch: Partial<LibraryPhoto>) => {
      setLibrary((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          const next = { ...p, ...patch };
          persistLater(`l-${id}`, () => db.savePhoto(next));
          return next;
        }),
      );
    },
    [persistLater],
  );

  const removePhoto = useCallback(
    async (id: string) => {
      await db.deletePhoto(id);
      setLibrary((prev) => prev.filter((p) => p.id !== id));
      // Also take it off any canvas it was on
      for (const proj of projects) {
        if (proj.items.some((i) => i.photoId === id)) {
          updateProject(proj.id, (p) => ({ ...p, items: p.items.filter((i) => i.photoId !== id) }));
        }
      }
    },
    [projects, updateProject],
  );

  const placeOnProject = useCallback(
    (projectId: string, photos: LibraryPhoto[], at?: { x: number; y: number }) => {
      updateProject(projectId, (p) => {
        let z = Math.max(0, ...p.items.map((i) => i.z));
        // Without a drop point, put new photos to the right of everything already there
        const startX = at?.x ?? (p.items.length ? Math.max(...p.items.map((i) => i.x + i.w)) + 40 : 0);
        const startY = at?.y ?? (p.items.length ? Math.min(...p.items.map((i) => i.y)) : 0);
        const added: CanvasItem[] = photos.map((photo, idx) => {
          const w = 280;
          const h = Math.round((photo.height / photo.width) * w);
          return {
            id: uid(),
            photoId: photo.id,
            x: Math.round(startX + (idx % 4) * 300),
            y: Math.round(startY + Math.floor(idx / 4) * 420),
            w,
            h,
            z: ++z,
          };
        });
        return { ...p, items: [...p.items, ...added] };
      });
    },
    [updateProject],
  );

  const value: Store = {
    ready,
    projects,
    library,
    photoById,
    view,
    setView,
    targetProjectId,
    setTargetProjectId,
    error,
    setError,
    busy,
    pinterest,
    refreshPinterest,
    createProject,
    updateProject,
    removeProject,
    addBlobsToLibrary,
    addUrlToLibrary,
    updatePhoto,
    removePhoto,
    placeOnProject,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
