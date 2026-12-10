/**
 * Summary of the dataset, and a spreadsheet for hand labelling.
 *
 *   npm run dataset:report               counts by source, licence, era and garment
 *   npm run dataset:report -- --labels   adds new images to dataset/data/labels.csv for hand labelling
 *                                         (rows already in the file, and your edits to them, are kept)
 *   --out <folder>                        dataset folder (default: dataset/data)
 */
import { appendFileSync, createReadStream, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { forEachRecord, type Record } from "./store";

const i = process.argv.indexOf("--out");
const dir = path.resolve(i > -1 ? process.argv[i + 1] : "dataset/data");
const writeLabels = process.argv.includes("--labels");
const labelsPath = path.join(dir, "labels.csv");
const HEAD = ["id", "file", "link", "title", "auto_era", "auto_garment", "designer", "era", "silhouette", "fabric", "colour", "mood", "keep"];

type Tally = Map<string, number>;
const tallies = { source: new Map(), trainable: new Map(), era: new Map(), garment: new Map() } satisfies { [k: string]: Tally };
const bump = (t: Tally, v: string | undefined) => t.set(v ?? "(none)", (t.get(v ?? "(none)") ?? 0) + 1);
const top = (t: Tally) => Object.fromEntries([...t].sort((a, b) => b[1] - a[1]).slice(0, 15));

/** Quote for CSV, and stop spreadsheet apps from running text that starts like a formula. */
function cell(v: string | number | undefined): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function labelRow(r: Record): string {
  return [r.id, r.file, r.link, r.title, r.labels.era, r.labels.garments.join("; "), r.labels.designers.join("; "), "", "", r.labels.fabrics.join("; "), "", "", "yes"]
    .map(cell)
    .join(",");
}

/** Ids already in labels.csv (first column), so re-running never overwrites hand labels. */
async function labelledIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  if (!existsSync(labelsPath)) return ids;
  const lines = createInterface({ input: createReadStream(labelsPath, "utf8"), crlfDelay: Infinity });
  for await (const line of lines) {
    const m = line.match(/^"((?:[^"]|"")*)"/);
    if (!m) continue;
    const id = m[1].replace(/""/g, '"');
    ids.add(id);
    if (id.startsWith("'")) ids.add(id.slice(1)); // cell() adds ' in front of formula-like text

  }
  return ids;
}

async function main() {
  const already = writeLabels ? await labelledIds() : new Set<string>();
  if (writeLabels && !existsSync(labelsPath)) writeFileSync(labelsPath, HEAD.join(",") + "\n");
  let count = 0;
  let bytes = 0;
  let newRows: string[] = [];
  let added = 0;
  const bad = await forEachRecord(dir, (r) => {
    count++;
    bytes += r.bytes;
    bump(tallies.source, r.source);
    bump(tallies.trainable, r.trainable);
    bump(tallies.era, r.labels.era);
    for (const g of r.labels.garments.length ? r.labels.garments : [undefined]) bump(tallies.garment, g);
    if (writeLabels && !already.has(r.id)) {
      newRows.push(labelRow(r));
      added++;
      if (newRows.length >= 1000) {
        appendFileSync(labelsPath, newRows.join("\n") + "\n");
        newRows = [];
      }
    }
  });
  if (newRows.length) appendFileSync(labelsPath, newRows.join("\n") + "\n");

  console.log(`${count} images, ${(bytes / 1e6).toFixed(1)} MB, in ${dir}${bad ? ` (${bad} unreadable manifest lines skipped)` : ""}`);
  console.log("By source:", top(tallies.source));
  console.log("Can train on:", top(tallies.trainable));
  console.log("By era:", top(tallies.era));
  console.log("By garment:", top(tallies.garment));
  if (writeLabels) console.log(`Added ${added} new rows to ${labelsPath} (existing rows untouched)`);
}

main();
