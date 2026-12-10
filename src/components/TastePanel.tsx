"use client";

import { type TasteModel, avoided, liked } from "@/lib/taste";

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** What the app has learned so far, in plain words */
export default function TastePanel({ model, onClose }: { model: TasteModel; onClose: () => void }) {
  const rows: [string, Record<string, number>][] = [
    ["Designers", model.designers],
    ["Words", model.terms],
    ["Sources", model.sources],
    ["Websites", model.hosts],
  ];
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink/10" onClick={onClose}>
      <div className="h-full w-full max-w-md overflow-y-auto bg-paper p-6 text-sm" onClick={(e) => e.stopPropagation()}>
        <div className="mb-6 flex items-baseline justify-between">
          <p className="caption text-neutral-600">Taste</p>
          <button onClick={onClose} className="text-neutral-600 hover:text-ink">
            Close
          </button>
        </div>

        <p className="text-2xl tracking-tight text-ink">Learned from {model.signals} reactions</p>
        <p className="mt-1 text-neutral-500">
          across {model.seen} images seen
          {model.shared ? ", shared by everyone using the app." : ", on this device only."}
        </p>
        {model.keepRate && (
          <p className="mt-3 text-neutral-600">
            Images kept: {pct(model.keepRate.earlier)} earlier → {pct(model.keepRate.recent)} recently
          </p>
        )}
        <p className="mt-4 text-neutral-500">
          Like, Not for me, Save, + Project, More like this and opening a source all teach it. Results are re-ranked with
          what it learns, and the visual check is told what you tend to keep.
        </p>

        {model.signals === 0 ? (
          <p className="mt-8 text-neutral-400">Nothing learned yet. React to a few results to start.</p>
        ) : (
          rows.map(([label, rec]) => {
            const up = liked(rec, 10);
            const down = avoided(rec, 10);
            if (!up.length && !down.length) return null;
            return (
              <div key={label} className="mt-6 border-t border-mist/70 pt-3">
                <p className="caption mb-2 text-neutral-500">{label}</p>
                {up.length > 0 && (
                  <p className="text-ink">
                    <span className="text-neutral-400">More of </span>
                    {up.join(", ")}
                  </p>
                )}
                {down.length > 0 && (
                  <p className="mt-1 text-neutral-600">
                    <span className="text-neutral-400">Less of </span>
                    {down.join(", ")}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
