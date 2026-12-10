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
 *   --include-review      also keep images whose rights must be checked per image (marked "review")
 *   --queries "a,b"       search terms to use instead of the built-in fashion list
 *
 * Source keys are read from .env.local (same file the app uses) when present.
 * Safe to stop and re-run: images already in manifest.jsonl are skipped.
 * Run one collector per dataset folder at a time.
 */
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import sharp from "sharp";
import { SOURCES, sourceStatus } from "@/lib/sources";
import type { SearchImage } from "@/lib/search";
import { licenceFor, licenceForImage } from "./licences";
import { allQueries, autoLabels } from "./vocab";
import { MAX_SIDE, MIN_SIDE, Store, dhash, fileName, sha256 } from "./store";

const UA = "ImageReferencerDataset/0.1 (fashion research archive)";
const MAX_DOWNLOAD_BYTES = 40 * 1024 * 1024;

for (const f of [".env.local", ".env"]) if (existsSync(f)) process.loadEnvFile(f);

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

function wholeNumber(name: string, fallback: number): number {
  const raw = arg(name);
  const n = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    console.error(`--${name} must be a whole number, got "${raw}"`);
    process.exit(1);
  }
  return n;
}

const outDir = path.resolve(arg("out") ?? "dataset/data");
const limit = wholeNumber("limit", 500);
const pages = wholeNumber("pages", 3);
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

const counts = { added: 0, seen: 0, exact: 0, lookalike: 0, small: 0, broken: 0, notTrainable: 0, blockedHost: 0 };
const bySource: { [id: string]: number } = {};
const inFlight = new Set<string>();

/** Only public web hosts: never this machine or the local network. */
function isPublicUrl(u: URL): boolean {
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  const h = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return false;
  if (isIP(h) === 4) {
    const [a, b] = h.split(".").map(Number);
    return !(a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127));
  }
  if (isIP(h) === 6) return !(h === "::1" || h === "::" || /^f[cd]|^fe[89ab]|^::ffff:/i.test(h));
  return true;
}

class BlockedHost extends Error {}

async function download(url: string): Promise<Buffer> {
  let current = new URL(url);
  // Follow redirects by hand so every hop is checked
  for (let hop = 0; hop < 5; hop++) {
    if (!isPublicUrl(current)) throw new BlockedHost(current.hostname);
    const res = await fetch(current, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000), redirect: "manual" });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      current = new URL(next, current);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!(res.headers.get("content-type") ?? "image/").startsWith("image/")) throw new Error("not an image");
    if (Number(res.headers.get("content-length") ?? 0) > MAX_DOWNLOAD_BYTES) throw new Error("too large");
    const chunks: Buffer[] = [];
    let size = 0;
    const reader = res.body?.getReader();
    for (let r = await reader?.read(); r && !r.done; r = await reader!.read()) {
      size += r.value.length;
      if (size > MAX_DOWNLOAD_BYTES) {
        await reader!.cancel();
        throw new Error("too large");
      }
      chunks.push(Buffer.from(r.value));
    }
    return Buffer.concat(chunks);
  }
  throw new Error("too many redirects");
}

async function keep(img: SearchImage, query: string) {
  if (counts.added >= limit) return;
  if (store.ids.has(img.id) || inFlight.has(img.id)) return void counts.seen++;

  // Sources can report each image's own licence (optional field), which refines the source's policy
  const pol = licenceForImage(img.source, (img as SearchImage & { licence?: string }).licence);
  if (pol.trainable === "no" || (pol.trainable === "review" && !includeReview)) return void counts.notTrainable++;

  inFlight.add(img.id);
  try {
    let buf: Buffer | undefined;
    let usedUrl = img.full;
    for (const url of img.full === img.thumb ? [img.full] : [img.full, img.thumb]) {
      try {
        buf = await download(url);
        usedUrl = url;
        break;
      } catch (e) {
        if (e instanceof BlockedHost) return void counts.blockedHost++;
      }
    }
    if (!buf) return void counts.broken++;

    let prepared;
    try {
      const meta = await sharp(buf).metadata();
      if (!meta.width || !meta.height || Math.min(meta.width, meta.height) < MIN_SIDE) return void counts.small++;
      const out = await sharp(buf)
        .rotate()
        .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 88 })
        .toBuffer({ resolveWithObject: true });
      prepared = { out, sha: sha256(buf), dh: await dhash(buf) };
    } catch {
      return void counts.broken++; // unreadable pixels
    }

    // From here to store.add nothing awaits, so parallel downloads can't both pass the duplicate check
    if (counts.added >= limit) return;
    const dup = store.duplicate(img.id, prepared.sha, prepared.dh);
    if (dup) return void counts[dup]++;

    const rel = path.join("images", img.source, fileName(img.id));
    mkdirSync(path.join(outDir, "images", img.source), { recursive: true });
    writeFileSync(path.join(outDir, rel), prepared.out.data);
    store.add({
      id: img.id,
      source: img.source,
      file: rel,
      width: prepared.out.info.width,
      height: prepared.out.info.height,
      bytes: prepared.out.data.length,
      sha256: prepared.sha,
      dhash: prepared.dh,
      title: img.alt,
      credit: img.credit,
      link: img.link,
      imageUrl: usedUrl,
      licence: pol.licence,
      trainable: pol.trainable,
      query,
      labels: autoLabels(`${img.alt} ${img.credit}`),
      collectedAt: new Date().toISOString(),
    });
    counts.added++;
    bySource[img.source] = (bySource[img.source] ?? 0) + 1;
  } finally {
    inFlight.delete(img.id);
  }
}

let store: Store;

async function main() {
  if (!sources.length) {
    console.log("No sources to collect from. Check --sources and the licence list in dataset/licences.ts.");
    return;
  }
  store = await Store.open(outDir);
  if (store.skippedLines) console.log(`Note: skipped ${store.skippedLines} unreadable line(s) in manifest.jsonl`);
  console.log(`Collecting into ${outDir} (${store.size} images already there)`);
  console.log(`Sources: ${sources.map((s) => s.id).join(", ")}; ${queries.length} search terms; limit ${limit}`);
  outer: for (const q of queries) {
    for (const s of sources) {
      for (let p = 1; p <= pages; p++) {
        if (counts.added >= limit) break outer;
        let page;
        try {
          page = await s.search(q, p);
        } catch (e) {
          console.log(`  ${s.id} "${q}" p${p}: ${(e as Error).message}`);
          break;
        }
        // Download a few at a time to stay gentle on museum servers
        const batch = page.results;
        for (let i = 0; i < batch.length && counts.added < limit; i += 4) {
          await Promise.all(batch.slice(i, i + 4).map((img) => keep(img, q)));
        }
        if (!page.hasMore) break;
      }
    }
    console.log(`"${q}": ${counts.added} new so far`);
  }
  console.log("\nDone.", JSON.stringify({ ...counts, total: store.size, bySource }));
  console.log(
    "Skipped: seen = already in set, exact/lookalike = duplicates, small = under 256px, broken = failed download or unreadable, " +
      "notTrainable = licence rules it out, blockedHost = pointed at a private address.",
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
