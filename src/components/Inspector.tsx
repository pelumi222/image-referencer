"use client";

import { useState } from "react";
import { STYLE_SUGGESTIONS, type LibraryPhoto } from "@/lib/types";
import { downloadPhoto } from "@/lib/image";

type Props = {
  item: LibraryPhoto;
  onChange: (patch: Partial<LibraryPhoto>) => void;
  onDelete: () => void;
  deleteLabel: string;
  onClose: () => void;
};

export default function Inspector({ item, onChange, onDelete, deleteLabel, onClose }: Props) {
  const [draft, setDraft] = useState("");

  function addStyle(tag: string) {
    const t = tag.trim().toLowerCase();
    if (!t || item.styleTags.includes(t)) return;
    onChange({ styleTags: [...item.styleTags, t] });
    setDraft("");
  }

  const suggestions = STYLE_SUGGESTIONS.filter((s) => !item.styleTags.includes(s));

  return (
    <aside className="flex w-72 shrink-0 flex-col gap-5 overflow-y-auto border-l border-neutral-200 bg-white p-4 text-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-medium">Reference</h2>
        <button onClick={onClose} className="text-neutral-400 hover:text-neutral-900" aria-label="Close">
          ✕
        </button>
      </div>

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={item.src} alt="" className="max-h-48 w-full object-contain bg-neutral-100" />

      <section>
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-500">Palette</h3>
        <div className="flex gap-1.5">
          {item.palette.map((c) => (
            <button
              key={c}
              title={`Copy ${c}`}
              onClick={() => navigator.clipboard?.writeText(c)}
              className="h-8 flex-1 border border-black/10"
              style={{ background: c }}
            />
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-500">Colour tags</h3>
        <div className="flex flex-wrap gap-1.5">
          {item.colorTags.map((t) => (
            <Chip key={t} label={t} onRemove={() => onChange({ colorTags: item.colorTags.filter((x) => x !== t) })} />
          ))}
          {item.colorTags.length === 0 && <span className="text-neutral-400">None</span>}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-500">Style tags</h3>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {item.styleTags.map((t) => (
            <Chip key={t} label={t} onRemove={() => onChange({ styleTags: item.styleTags.filter((x) => x !== t) })} />
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addStyle(draft);
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add a tag and press Enter"
            className="w-full border border-neutral-300 px-2 py-1.5 outline-none focus:border-neutral-900"
          />
        </form>
        <div className="mt-2 flex flex-wrap gap-1">
          {suggestions.map((s) => (
            <button
              key={s}
              onClick={() => addStyle(s)}
              className="border border-dashed border-neutral-300 px-2 py-0.5 text-xs text-neutral-500 hover:border-neutral-900 hover:text-neutral-900"
            >
              + {s}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-500">Note</h3>
        <textarea
          value={item.note ?? ""}
          onChange={(e) => onChange({ note: e.target.value })}
          rows={3}
          placeholder="e.g. love the drape on this sleeve"
          className="w-full resize-none border border-neutral-300 px-2 py-1.5 outline-none focus:border-neutral-900"
        />
      </section>

      {item.credit && <p className="text-xs text-neutral-500">{item.credit}</p>}

      <div className="mt-auto flex flex-col gap-2">
        <button
          onClick={() => downloadPhoto(item)}
          className="bg-neutral-900 px-3 py-2 font-medium text-white hover:bg-neutral-700"
        >
          Download
        </button>
        {item.sourceUrl?.startsWith("http") && (
          <a
            href={pinterestSaveUrl(item)}
            target="_blank"
            rel="noreferrer"
            className="border border-neutral-300 px-3 py-2 text-center hover:bg-neutral-100"
          >
            Save to Pinterest
          </a>
        )}
        <button onClick={onDelete} className="border border-red-200 px-3 py-2 text-red-600 hover:bg-red-50">
          {deleteLabel}
        </button>
      </div>
    </aside>
  );
}

/** Pinterest's own Save button flow: opens pinterest.com so the user picks a board there */
function pinterestSaveUrl(item: LibraryPhoto) {
  const url = new URL("https://www.pinterest.com/pin/create/button/");
  url.searchParams.set("media", item.sourceUrl!);
  url.searchParams.set("url", item.sourceUrl!);
  url.searchParams.set("description", [item.note, ...item.styleTags].filter(Boolean).join(" · ") || "Saved from Image Referencer");
  return url.toString();
}

export function Chip({
  label,
  active,
  onClick,
  onRemove,
  swatch,
}: {
  label: string;
  active?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
  swatch?: string;
}) {
  return (
    <span
      onClick={onClick}
      className={`inline-flex items-center gap-1 border px-2.5 py-0.5 text-xs ${
        onClick ? "cursor-pointer" : ""
      } ${active ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 bg-white text-neutral-700"}`}
    >
      {swatch && <span className="h-2.5 w-2.5 border border-black/10" style={{ background: swatch }} />}
      {label}
      {onRemove && (
        <button onClick={onRemove} className="ml-0.5 opacity-50 hover:opacity-100" aria-label={`Remove ${label}`}>
          ×
        </button>
      )}
    </span>
  );
}
