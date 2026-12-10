"use client";

import { useMemo, useState } from "react";
import { downloadPhoto, namedColorHex } from "@/lib/image";
import { useStore } from "./Store";
import Inspector, { Chip } from "./Inspector";

export default function LibraryView() {
  const { library, projects, targetProjectId, placeOnProject, updatePhoto, removePhoto, setView } = useStore();
  const [filters, setFilters] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [projectId, setProjectId] = useState(targetProjectId ?? projects[0]?.id ?? "");

  const tags = useMemo(() => {
    const count = new Map<string, { n: number; color: boolean }>();
    for (const p of library) {
      p.colorTags.forEach((t) => count.set(t, { n: (count.get(t)?.n ?? 0) + 1, color: true }));
      p.styleTags.forEach((t) => count.set(t, { n: (count.get(t)?.n ?? 0) + 1, color: false }));
    }
    return [...count.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [library]);

  const shown = library.filter(
    (p) => filters.length === 0 || filters.every((f) => p.colorTags.includes(f) || p.styleTags.includes(f)),
  );
  const open = library.find((p) => p.id === openId);
  const toggleSel = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  function downloadSelected() {
    library.filter((p) => selected.includes(p.id)).forEach((p, i) => setTimeout(() => downloadPhoto(p), i * 400));
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-10 border-b border-neutral-200 bg-white/95 px-6 py-4 backdrop-blur">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-semibold">Library</h2>
            <span className="text-sm text-neutral-500">{library.length} saved photos</span>
            {selected.length > 0 && (
              <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
                <span className="text-neutral-500">{selected.length} selected</span>
                <button onClick={downloadSelected} className="rounded-lg border border-neutral-300 px-3 py-1.5 hover:bg-neutral-100">
                  Download
                </button>
                <select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="rounded-lg border border-neutral-300 px-2 py-1.5"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => {
                    placeOnProject(projectId, library.filter((p) => selected.includes(p.id)));
                    setSelected([]);
                    setView({ kind: "project", id: projectId });
                  }}
                  className="rounded-lg bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-700"
                >
                  Add to project
                </button>
                <button onClick={() => setSelected([])} className="text-neutral-500 underline">
                  Clear
                </button>
              </div>
            )}
          </div>
          {tags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {tags.map(([t, { color }]) => (
                <Chip
                  key={t}
                  label={color ? t : `#${t}`}
                  swatch={color ? namedColorHex(t) : undefined}
                  active={filters.includes(t)}
                  onClick={() => setFilters((f) => (f.includes(t) ? f.filter((x) => x !== t) : [...f, t]))}
                />
              ))}
            </div>
          )}
        </div>

        {library.length === 0 ? (
          <div className="flex flex-col items-center py-24 text-center text-neutral-500">
            <p className="text-lg text-neutral-700">Nothing saved yet</p>
            <p className="mt-1 text-sm">Photos you save from Discover or add to a project land here.</p>
            <button onClick={() => setView({ kind: "discover" })} className="mt-4 rounded-lg bg-neutral-900 px-4 py-2 text-sm text-white">
              Start discovering
            </button>
          </div>
        ) : (
          <div className="columns-2 gap-3 p-6 sm:columns-3 lg:columns-4 xl:columns-5">
            {shown.map((p) => (
              <div key={p.id} className="group relative mb-3 break-inside-avoid overflow-hidden rounded-xl bg-neutral-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.src}
                  alt={p.note || p.styleTags.join(", ") || "saved photo"}
                  className="w-full cursor-zoom-in"
                  onClick={() => setOpenId(p.id)}
                />
                <button
                  onClick={() => toggleSel(p.id)}
                  className={`absolute left-2 top-2 h-6 w-6 rounded-full border-2 border-white shadow ${
                    selected.includes(p.id) ? "bg-neutral-900" : "bg-white/40 opacity-0 group-hover:opacity-100"
                  }`}
                  aria-label="Select"
                />
                <button
                  onClick={() => downloadPhoto(p)}
                  className="absolute bottom-2 right-2 rounded-full bg-white/95 px-3 py-1 text-xs font-medium opacity-0 shadow group-hover:opacity-100"
                >
                  ↓ Download
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {open && (
        <Inspector
          key={open.id}
          item={open}
          onChange={(patch) => updatePhoto(open.id, patch)}
          onDelete={() => {
            if (window.confirm("Delete this photo from your library and every project?")) {
              removePhoto(open.id);
              setOpenId(null);
            }
          }}
          deleteLabel="Delete from library"
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}
