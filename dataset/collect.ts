/**
 * Builds Image Referencer's own fashion training set from the app's approved sources.
 *
 *   npm run dataset:collect -- --limit 500
 *
 * Options:
 *   --out <folder>        where the dataset lives (default: dataset/data)
 *   --limit <n>           stop after this many new images (default: 500)
 *   --pages <n>           result pages per search term per source (default: 3)
 *   --sources a,b         only these source ids (default: every source we may train on)
 *   --include-review      also keep sources whose rights must be checked per image (marked "review")
 *   --queries "a,b"       search terms to use instead of the built-in fashion list
 *
 * Safe to stop and re-run: images already in manifest.jsonl are skipped.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import sharp, { type Metadata } from "sharp";
import { SOURCES, sourceStatus } from "@/lib/sources";
import type { SearchImage } from "@/lib/search";
import { licenceFor, licenceForImage } from "./licences";
import { allQueries, autoLabels } from "./vocab";
import { MAX_SIDE, MIN_SIDE, Store, dhash, safeName, sha256 } from "./store";

const UA = "ImageReferencerDataset/0.1 (fashion research archive)";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

const outDir = path.resolve(arg("out") ?? "dataset/data");
const limit = Number(arg("limit") ?? 500);
const pages = Number(arg("pages") ?? 3);
const includeReview = flag("include-review");
const onlySources = arg("sources")?.split(",").map((s) => s.trim());
const queries = arg("queries")?.split(",").map((s) => s.trim()).filter(Boolean) ?? allQueries();

const sources = SOURCES.filter((s) => {
  if (onlySources && !onlySources.includes(s.id)) return false;
  const t = licenceFor(s.id).trainable;
  if (t === "no" || (t === "review" && !includeReview)) return false;
  const st = sourceStatus(s);
  if (!st.ready) console.log(`skip ${s.id}: ${st.reason}`);
  return st.ready;
});

const store = new Store(outDir);
const counts = { added: 0, seen: 0, exact: 0, lookalike: 0, small: 0, broken: 0, notTrainable: 0 };
const bySource: Record<string, number> = {};

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000), redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (!(res.headers.get("content-type") ?? "image/").startsWith("image/")) throw new Error("not an image");
  return Buffer.from(await res.arrayBuffer());
}

async function keep(img: SearchImage, query: string) {
  if (store.ids.has(img.id)) return void counts.seen++;
  let buf: Buffer;
  try {
    buf = await download(img.full);
  } catch {
    try {
      buf = await download(img.thumb);
    } catch {
      return void counts.broken++;
    }
  }
  let meta: Metadata;
  try {
    meta = await sharp(buf).metadata();
  } catch {
    return void counts.broken++;
  }
  if (!meta.width || !meta.height || Math.min(meta.width, meta.height) < MIN_SIDE) return void counts.small++;
  const sha = sha256(buf);
  if (store.sha.has(sha)) return void counts.exact++;
  const dh = await dhash(buf);
  if (store.isNearDuplicate(dh)) return void counts.lookalike++;

  const rel = path.join("images", img.source, `${safeName(img.id)}.jpg`);
  mkdirSync(path.join(outDir, "images", img.source), { recursive: true });
  const out = await sharp(buf)
    .rotate()
    .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 88 })
    .toBuffer({ resolveWithObject: true });
  writeFileSync(path.join(outDir, rel), out.data);

  // Sources can report each image's own licence (optional field), which refines the source's policy
  const pol = licenceForImage(img.source, (img as SearchImage & { licence?: string }).licence);
  if (pol.trainable === "no" || (pol.trainable === "review" && !includeReview)) return void counts.notTrainable++;
  store.add({
    id: img.id,
    source: img.source,
    file: rel,
    width: out.info.width,
    height: out.info.height,
    bytes: out.data.length,
    sha256: sha,
    dhash: dh,
    title: img.alt,
    credit: img.credit,
    link: img.link,
    imageUrl: img.full,
    licence: pol.licence,
    trainable: pol.trainable,
    query,
    labels: autoLabels(`${img.alt} ${img.credit}`),
    collectedAt: new Date().toISOString(),
  });
  counts.added++;
  bySource[img.source] = (bySource[img.source] ?? 0) + 1;
}

async function main() {
  if (!sources.length) {
    console.log("No sources to collect from. Check --sources and the licence list in dataset/licences.ts.");
    return;
  }
  console.log(`Collecting into ${outDir} (${store.size} images already there)`);
  console.log(`Sources: ${sources.map((s) => s.id).join(", ")}; ${queries.length} search terms; limit ${limit}`);
  outer: for (const q of queries) {
    for (const s of sources) {
      for (let p = 1; p <= pages; p++) {
        let page;
        try {
          page = await s.search(q, p);
        } catch (e) {
          console.log(`  ${s.id} "${q}" p${p}: ${(e as Error).message}`);
          break;
        }
        // Download a few at a time to stay gentle on museum servers
        const batch = page.results;
        for (let i = 0; i < batch.length; i += 4) {
          await Promise.all(batch.slice(i, i + 4).map((img) => keep(img, q)));
          if (counts.added >= limit) break outer;
        }
        if (!page.hasMore) break;
      }
    }
    console.log(`"${q}": ${counts.added} new so far`);
  }
  console.log("\nDone.", JSON.stringify({ ...counts, total: store.size, bySource }));
  console.log("Skipped: seen = already in set, exact/lookalike = duplicates, small = under 256px, broken = failed download, notTrainable = image licence rules it out.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
