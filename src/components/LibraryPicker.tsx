"use client";

import { useState } from "react";
import type { LibraryPhoto } from "@/lib/types";
import { useStore } from "./Store";

export default function LibraryPicker({
  onPick,
  onClose,
}: {
  onPick: (photos: LibraryPhoto[]) => void;
  onClose: () => void;
}) {
  const { library } = useStore();
  const [chosen, setChosen] = useState<string[]>([]);
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6" onClick={onClose}>
      <div className="flex max-h-full w-full max-w-4xl flex-col rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-4">
          <h2 className="font-semibold">Add from your library</h2>
          <button onClick={onClose} className="text-neutral-400 hover:text-neutral-900" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {library.length === 0 ? (
            <p className="py-16 text-center text-neutral-500">Your library is empty. Save photos from Discover first.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {library.map((p) => (
                <button
                  key={p.id}
                  onClick={() => toggle(p.id)}
                  className={`relative aspect-[3/4] overflow-hidden rounded-lg ${chosen.includes(p.id) ? "ring-4 ring-neutral-900" : ""}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.src} alt="" className="h-full w-full object-cover" />
                  {chosen.includes(p.id) && (
                    <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-neutral-900 text-xs text-white">
                      {chosen.indexOf(p.id) + 1}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-neutral-200 px-5 py-3">
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm hover:bg-neutral-100">
            Cancel
          </button>
          <button
            disabled={!chosen.length}
            onClick={() => onPick(chosen.map((id) => library.find((p) => p.id === id)!).filter(Boolean))}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            Add {chosen.length || ""} to project
          </button>
        </div>
      </div>
    </div>
  );
}
