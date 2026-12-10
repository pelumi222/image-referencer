/** The dataset on disk: images/<source>/<file>.jpg plus one line per image in manifest.jsonl. */
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, appendFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import sharp from "sharp";
import type { Trainable } from "./licences";

export type Record = {
  id: string;
  source: string;
  /** Path of the image file, relative to the dataset folder */
  file: string;
  width: number;
  height: number;
  bytes: number;
  /** Exact-copy fingerprint of the original download */
  sha256: string;
  /** Look-alike fingerprint (64-bit difference hash, hex) */
  dhash: string;
  title: string;
  credit: string;
  /** Page the image came from */
  link: string;
  /** Image URL that was actually downloaded */
  imageUrl: string;
  /** The image's own licence when the source reports it, otherwise the source's */
  licence: string;
  trainable: Trainable;
  /** Search term that found it */
  query: string;
  labels: { garments: string[]; fabrics: string[]; designers: string[]; year?: number; era?: string };
  collectedAt: string;
};

export const MIN_SIDE = 256;
export const MAX_SIDE = 1024;
/**
 * Two images whose look-alike fingerprints differ in this many bits or fewer are treated as the same picture.
 * 4 of 64 is a common, strict setting: it catches resized and re-saved copies while keeping different photos.
 */
export const NEAR_DUPLICATE_BITS = 4;
/**
 * The 16 hex digits of a fingerprint split into 5 bands. Two fingerprints within 4 bits of each other
 * share at least one whole band, so only images sharing a band need comparing (fast at millions of images).
 */
const BANDS: [number, number][] = [[0, 4], [4, 7], [7, 10], [10, 13], [13, 16]];

/** File name for an id: readable part plus a short hash, so two ids never share a file. */
export function fileName(id: string): string {
  const readable = id.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 80);
  return `${readable}-${createHash("sha1").update(id).digest("hex").slice(0, 10)}.jpg`;
}

export type Duplicate = "seen" | "exact" | "lookalike" | null;

export class Store {
  readonly manifestPath: string;
  readonly ids = new Set<string>();
  readonly sha = new Set<string>();
  private bands = new Map<string, string[]>();
  skippedLines = 0;

  private constructor(readonly dir: string) {
    mkdirSync(path.join(dir, "images"), { recursive: true });
    this.manifestPath = path.join(dir, "manifest.jsonl");
  }

  static async open(dir: string): Promise<Store> {
    const store = new Store(dir);
    store.skippedLines = await forEachRecord(dir, (r) => store.remember(r));
    return store;
  }

  private remember(r: Pick<Record, "id" | "sha256" | "dhash">) {
    this.ids.add(r.id);
    this.sha.add(r.sha256);
    BANDS.forEach(([a, b], i) => {
      const key = `${i}:${r.dhash.slice(a, b)}`;
      const list = this.bands.get(key);
      if (list) list.push(r.dhash);
      else this.bands.set(key, [r.dhash]);
    });
  }

  isNearDuplicate(dhash: string): boolean {
    for (const [i, [a, b]] of BANDS.entries()) {
      for (const other of this.bands.get(`${i}:${dhash.slice(a, b)}`) ?? []) {
        if (hamming(dhash, other) <= NEAR_DUPLICATE_BITS) return true;
      }
    }
    return false;
  }

  /** Why an image would be a duplicate of one already in the set, or null if it is new. */
  duplicate(id: string, sha: string, dhash: string): Duplicate {
    if (this.ids.has(id)) return "seen";
    if (this.sha.has(sha)) return "exact";
    if (this.isNearDuplicate(dhash)) return "lookalike";
    return null;
  }

  add(r: Record) {
    appendFileSync(this.manifestPath, JSON.stringify(r) + "\n");
    this.remember(r);
  }

  get size() {
    return this.ids.size;
  }
}

/**
 * Streams the manifest one line at a time (it can hold millions of images).
 * Returns how many lines were unreadable, e.g. a half-written last line after a crash; those are skipped.
 */
export async function forEachRecord(dir: string, fn: (r: Record) => void): Promise<number> {
  const p = path.join(dir, "manifest.jsonl");
  if (!existsSync(p)) return 0;
  let bad = 0;
  const lines = createInterface({ input: createReadStream(p, "utf8"), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    try {
      fn(JSON.parse(line) as Record);
    } catch {
      bad++;
    }
  }
  return bad;
}

export function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

/** 64-bit difference hash: survives resizing, re-compression and small crops. */
export async function dhash(buf: Buffer): Promise<string> {
  const px = await sharp(buf).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let bits = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? "1" : "0";
  return BigInt("0b" + bits).toString(16).padStart(16, "0");
}

function hamming(a: string, b: string): number {
  let n = 0;
  for (let i = 0; i < 16; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      n += x & 1;
      x >>= 1;
    }
  }
  return n;
}
