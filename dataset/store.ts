/** The dataset on disk: images/<source>/<id>.jpg plus one line per image in manifest.jsonl. */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, appendFileSync } from "node:fs";
import path from "node:path";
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
  /** Image URL that was downloaded */
  imageUrl: string;
  licence: string;
  trainable: Trainable;
  /** Search term that found it */
  query: string;
  labels: { garments: string[]; fabrics: string[]; designers: string[]; year?: number; era?: string };
  collectedAt: string;
};

export const MIN_SIDE = 256;
export const MAX_SIDE = 1024;
/** Two images whose look-alike fingerprints differ in this many bits or fewer are treated as the same picture. */
export const NEAR_DUPLICATE_BITS = 4;

export function safeName(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120);
}

export class Store {
  readonly manifestPath: string;
  readonly ids = new Set<string>();
  readonly sha = new Set<string>();
  private hashes: [number, number][] = [];

  constructor(readonly dir: string) {
    mkdirSync(path.join(dir, "images"), { recursive: true });
    this.manifestPath = path.join(dir, "manifest.jsonl");
    for (const r of readManifest(dir)) this.remember(r);
  }

  private remember(r: Pick<Record, "id" | "sha256" | "dhash">) {
    this.ids.add(r.id);
    this.sha.add(r.sha256);
    this.hashes.push(splitHash(r.dhash));
  }

  /** True when a look-alike image is already in the set. */
  isNearDuplicate(dhash: string): boolean {
    const [a, b] = splitHash(dhash);
    for (const [x, y] of this.hashes) {
      if (popcount(a ^ x) + popcount(b ^ y) <= NEAR_DUPLICATE_BITS) return true;
    }
    return false;
  }

  add(r: Record) {
    appendFileSync(this.manifestPath, JSON.stringify(r) + "\n");
    this.remember(r);
  }

  get size() {
    return this.ids.size;
  }
}

export function readManifest(dir: string): Record[] {
  const p = path.join(dir, "manifest.jsonl");
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record);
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

function splitHash(hex: string): [number, number] {
  return [parseInt(hex.slice(0, 8), 16) >>> 0, parseInt(hex.slice(8, 16), 16) >>> 0];
}

function popcount(n: number): number {
  n = n - ((n >>> 1) & 0x55555555);
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}
