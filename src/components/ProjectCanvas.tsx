"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CanvasItem, Project } from "@/lib/types";
import { useStore } from "./Store";
import Inspector from "./Inspector";
import LibraryPicker from "./LibraryPicker";

type Cam = { x: number; y: number; zoom: number };

type Drag =
  | { kind: "pan"; startX: number; startY: number; orig: Cam }
  | { kind: "move" | "resize"; id: string; startX: number; startY: number; orig: CanvasItem };

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 3;

export default function ProjectCanvas({ project }: { project: Project }) {
  const store = useStore();
  const { updateProject, photoById, placeOnProject, addBlobsToLibrary, setError } = store;
  const viewport = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const drag = useRef<Drag | null>(null);
  const [cam, setCam] = useState<Cam>(project.view ?? { x: 80, y: 80, zoom: 0.8 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [panning, setPanning] = useState(false);

  // Remember the camera position per project
  useEffect(() => {
    const t = setTimeout(() => {
      const v = project.view;
      if (!v || v.x !== cam.x || v.y !== cam.y || v.zoom !== cam.zoom) {
        updateProject(project.id, (p) => ({ ...p, view: cam }));
      }
    }, 600);
    return () => clearTimeout(t);
  }, [cam, project.id, project.view, updateProject]);

  const changeItem = useCallback(
    (id: string, patch: Partial<CanvasItem>) =>
      updateProject(project.id, (p) => ({
        ...p,
        items: p.items.map((i) => (i.id === id ? { ...i, ...patch } : i)),
      })),
    [project.id, updateProject],
  );

  const removeItem = useCallback(
    (id: string) => {
      updateProject(project.id, (p) => ({ ...p, items: p.items.filter((i) => i.id !== id) }));
      setSelectedId(null);
    },
    [project.id, updateProject, setSelectedId],
  );

  const toWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = viewport.current!.getBoundingClientRect();
      return { x: (clientX - rect.left - cam.x) / cam.zoom, y: (clientY - rect.top - cam.y) / cam.zoom };
    },
    [cam],
  );

  const viewCenter = useCallback(() => {
    const rect = viewport.current!.getBoundingClientRect();
    return toWorld(rect.left + rect.width / 2 - 140, rect.top + rect.height / 2 - 180);
  }, [toWorld]);

  const addFiles = useCallback(
    async (files: Blob[], at?: { x: number; y: number }) => {
      try {
        const photos = await addBlobsToLibrary(files.map((blob) => ({ blob })));
        placeOnProject(project.id, photos, at ?? viewCenter());
      } catch {
        setError("Could not add that image.");
      }
    },
    [addBlobsToLibrary, placeOnProject, project.id, viewCenter, setError],
  );

  // Wheel: scroll to pan, pinch / Ctrl+scroll to zoom around the cursor
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const rect = el!.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        setCam((c) => {
          const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.zoom * Math.exp(-e.deltaY * 0.01)));
          const k = zoom / c.zoom;
          return { zoom, x: px - (px - c.x) * k, y: py - (py - c.y) * k };
        });
      } else {
        setCam((c) => ({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }));
      }
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Paste images onto the canvas; Delete removes the selected photo from the canvas
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (files.length) {
        e.preventDefault();
        addFiles(files);
      }
    }
    function onKey(e: KeyboardEvent) {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId) removeItem(selectedId);
      if (e.key === "Escape") setSelectedId(null);
    }
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("keydown", onKey);
    };
  }, [addFiles, removeItem, selectedId]);

  function zoomBy(factor: number) {
    const rect = viewport.current!.getBoundingClientRect();
    const px = rect.width / 2;
    const py = rect.height / 2;
    setCam((c) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.zoom * factor));
      const k = zoom / c.zoom;
      return { zoom, x: px - (px - c.x) * k, y: py - (py - c.y) * k };
    });
  }

  function fitAll() {
    const items = project.items;
    const rect = viewport.current!.getBoundingClientRect();
    if (!items.length) return setCam({ x: 80, y: 80, zoom: 0.8 });
    const minX = Math.min(...items.map((i) => i.x));
    const minY = Math.min(...items.map((i) => i.y));
    const maxX = Math.max(...items.map((i) => i.x + i.w));
    const maxY = Math.max(...items.map((i) => i.y + i.h));
    const pad = 60;
    const zoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, Math.min((rect.width - pad * 2) / (maxX - minX), (rect.height - pad * 2) / (maxY - minY))),
    );
    setCam({
      zoom,
      x: (rect.width - (maxX - minX) * zoom) / 2 - minX * zoom,
      y: (rect.height - (maxY - minY) * zoom) / 2 - minY * zoom,
    });
  }

  function bringToFront(id: string) {
    const top = Math.max(0, ...project.items.map((i) => i.z));
    const item = project.items.find((i) => i.id === id);
    if (item && item.z !== top) changeItem(id, { z: top + 1 });
  }

  function onPointerDown(e: React.PointerEvent, item?: CanvasItem, mode: "move" | "resize" = "move") {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (item) {
      drag.current = { kind: mode, id: item.id, startX: e.clientX, startY: e.clientY, orig: item };
      setSelectedId(item.id);
      bringToFront(item.id);
    } else {
      drag.current = { kind: "pan", startX: e.clientX, startY: e.clientY, orig: cam };
      setPanning(true);
      setSelectedId(null);
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (d.kind === "pan") {
      setCam({ ...d.orig, x: d.orig.x + dx, y: d.orig.y + dy });
    } else if (d.kind === "move") {
      changeItem(d.id, { x: Math.round(d.orig.x + dx / cam.zoom), y: Math.round(d.orig.y + dy / cam.zoom) });
    } else {
      const ratio = d.orig.h / d.orig.w;
      const w = Math.max(60, Math.round(d.orig.w + dx / cam.zoom));
      changeItem(d.id, { w, h: Math.round(w * ratio) });
    }
  }

  function endDrag() {
    drag.current = null;
    setPanning(false);
  }

  const selected = project.items.find((i) => i.id === selectedId);
  const selectedPhoto = selected ? photoById.get(selected.photoId) : undefined;
  const dot = 24 * cam.zoom;

  return (
    <div className="flex min-h-0 flex-1">
      <div className="relative min-w-0 flex-1">
        <div
          ref={viewport}
          className="absolute inset-0 touch-none overflow-hidden bg-white"
          style={{
            cursor: panning ? "grabbing" : "default",
            backgroundImage: "radial-gradient(circle, rgba(0,0,0,0.09) 1px, transparent 1px)",
            backgroundSize: `${dot}px ${dot}px`,
            backgroundPosition: `${cam.x}px ${cam.y}px`,
          }}
          onPointerDown={(e) => onPointerDown(e)}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"));
            if (files.length) addFiles(files, toWorld(e.clientX, e.clientY));
          }}
        >
          <div
            className="absolute left-0 top-0 origin-top-left"
            style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})` }}
          >
            {project.items.map((item) => {
              const photo = photoById.get(item.photoId);
              if (!photo) return null;
              const isSel = item.id === selectedId;
              return (
                <div
                  key={item.id}
                  className={`absolute select-none ${isSel ? "outline outline-2 outline-offset-4 outline-neutral-900" : "hover:shadow-lg"}`}
                  style={{ left: item.x, top: item.y, width: item.w, height: item.h, zIndex: item.z, cursor: "grab" }}
                  onPointerDown={(e) => onPointerDown(e, item)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.src} alt={photo.note || photo.styleTags.join(", ") || "reference"} className="pointer-events-none h-full w-full object-cover" draggable={false} />
                  {isSel && (
                    <div
                      className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-white bg-neutral-900"
                      style={{ transform: `scale(${1 / cam.zoom})` }}
                      onPointerDown={(e) => onPointerDown(e, item, "resize")}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {project.items.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="max-w-sm text-center text-neutral-400">
                <p className="text-lg text-neutral-600">An endless canvas for your references</p>
                <p className="mt-2 text-sm">
                  Drop photos here, paste with Ctrl/⌘ + V, add from your library, or save results from Discover.
                  Drag the background to move around, and pinch or Ctrl + scroll to zoom.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Floating toolbar */}
        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-neutral-200 bg-white/95 p-1 text-sm shadow-lg backdrop-blur">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              if (files.length) addFiles(files);
              e.target.value = "";
            }}
          />
          <button onClick={() => fileInput.current?.click()} className="rounded-full px-3 py-1.5 hover:bg-neutral-100">
            Upload
          </button>
          <button onClick={() => setPicking(true)} className="rounded-full px-3 py-1.5 hover:bg-neutral-100">
            From library
          </button>
          <span className="mx-1 h-5 w-px bg-neutral-200" />
          <button onClick={() => zoomBy(1 / 1.2)} className="h-8 w-8 rounded-full hover:bg-neutral-100" aria-label="Zoom out">
            −
          </button>
          <span className="w-12 text-center tabular-nums">{Math.round(cam.zoom * 100)}%</span>
          <button onClick={() => zoomBy(1.2)} className="h-8 w-8 rounded-full hover:bg-neutral-100" aria-label="Zoom in">
            +
          </button>
          <button onClick={fitAll} className="rounded-full px-3 py-1.5 hover:bg-neutral-100">
            Fit
          </button>
        </div>
      </div>

      {selected && selectedPhoto && (
        <Inspector
          key={selected.id}
          item={selectedPhoto}
          onChange={(patch) => store.updatePhoto(selectedPhoto.id, patch)}
          onDelete={() => removeItem(selected.id)}
          deleteLabel="Remove from this project"
          onClose={() => setSelectedId(null)}
        />
      )}

      {picking && (
        <LibraryPicker
          onClose={() => setPicking(false)}
          onPick={(photos) => {
            placeOnProject(project.id, photos, viewCenter());
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}
