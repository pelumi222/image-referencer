"use client";

import { useEffect, useState } from "react";

type Status = {
  id: string;
  name: string;
  kind: "api" | "scrape";
  description: string;
  ready: boolean;
  reason?: string;
};

const KEY = "ir-sources-off";

/** Ids of sources the user switched off on this device. */
export function sourcesOff(): string[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

/** A plain list of every image source with an on/off switch. */
export default function SourcesPanel({ onClose, onChange }: { onClose: () => void; onChange: () => void }) {
  const [sources, setSources] = useState<Status[] | null>(null);
  const [off, setOff] = useState<string[]>(sourcesOff);

  useEffect(() => {
    fetch("/api/sources")
      .then((r) => r.json())
      .then((j: { sources: Status[] }) => setSources(j.sources))
      .catch(() => setSources([]));
  }, []);

  function toggle(id: string) {
    const next = off.includes(id) ? off.filter((x) => x !== id) : [...off, id];
    setOff(next);
    localStorage.setItem(KEY, JSON.stringify(next));
    onChange();
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink/10" onClick={onClose}>
      <div className="h-full w-full max-w-md overflow-y-auto bg-paper p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-6 flex items-baseline justify-between">
          <p className="caption text-neutral-600">Sources</p>
          <button onClick={onClose} className="text-sm text-neutral-600 hover:text-ink">
            Close
          </button>
        </div>
        {!sources && <p className="text-sm text-neutral-500">Loading…</p>}
        <ul className="space-y-4">
          {sources?.map((s) => {
            const on = s.ready && !off.includes(s.id);
            return (
              <li key={s.id} className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!s.ready}
                  onChange={() => toggle(s.id)}
                  className="mt-1 accent-ink"
                  aria-label={s.name}
                />
                <div className="min-w-0 text-sm">
                  <p className={s.ready ? "text-ink" : "text-neutral-400"}>{s.name}</p>
                  <p className="text-neutral-500">{s.description}</p>
                  {!s.ready && s.reason && <p className="mt-0.5 text-neutral-400">{s.reason}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
