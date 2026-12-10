/**
 * Summary of the dataset, and a spreadsheet for hand labelling.
 *
 *   npm run dataset:report               counts by source, licence, era and garment
 *   npm run dataset:report -- --labels   also writes labels.csv to fill in (designer, era, silhouette, fabric, colour, mood)
 *   --out <folder>                        dataset folder (default: dataset/data)
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { readManifest } from "./store";

const i = process.argv.indexOf("--out");
const dir = path.resolve(i > -1 ? process.argv[i + 1] : "dataset/data");
const rows = readManifest(dir);

function tally(values: (string | undefined)[]) {
  const m = new Map<string, number>();
  for (const v of values) m.set(v ?? "(none)", (m.get(v ?? "(none)") ?? 0) + 1);
  return Object.fromEntries([...m].sort((a, b) => b[1] - a[1]).slice(0, 15));
}

const mb = rows.reduce((n, r) => n + r.bytes, 0) / 1e6;
console.log(`${rows.length} images, ${mb.toFixed(1)} MB, in ${dir}`);
console.log("By source:", tally(rows.map((r) => r.source)));
console.log("Can train on:", tally(rows.map((r) => r.trainable)));
console.log("By era:", tally(rows.map((r) => r.labels.era)));
console.log("By garment:", tally(rows.flatMap((r) => (r.labels.garments.length ? r.labels.garments : [undefined]))));

if (process.argv.includes("--labels")) {
  const esc = (s: string | number | undefined) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const head = ["id", "file", "link", "title", "auto_era", "auto_garment", "designer", "era", "silhouette", "fabric", "colour", "mood", "keep"];
  const lines = rows.map((r) =>
    [r.id, r.file, r.link, r.title, r.labels.era, r.labels.garments.join("; "), r.labels.designers.join("; "), "", "", r.labels.fabrics.join("; "), "", "", "yes"]
      .map(esc)
      .join(","),
  );
  const out = path.join(dir, "labels.csv");
  writeFileSync(out, [head.join(","), ...lines].join("\n") + "\n");
  console.log(`Wrote ${out}`);
}
