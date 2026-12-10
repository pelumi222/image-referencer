const MAX_SIDE = 1400;

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load image"));
    img.src = src;
  });
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Load a blob, downscale it, and return a compact data URL plus its size. */
export async function prepareImage(blob: Blob) {
  const raw = await readAsDataUrl(blob);
  const img = await loadImage(raw);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, w, h);
  const src = canvas.toDataURL("image/webp", 0.85);
  const palette = extractPalette(img);
  return { src, width: w, height: h, palette };
}

/** Fetch a remote image through our server so the canvas isn't tainted by CORS. */
export async function fetchRemoteImage(url: string) {
  const res = await fetch(`/api/image?url=${encodeURIComponent(url)}`);
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(msg || "Could not fetch that image");
  }
  return res.blob();
}

/** Simple colour quantisation: bucket pixels and return the most common colours. */
export function extractPalette(img: HTMLImageElement, count = 5): string[] {
  const size = 48;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bk = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bk.n++; bk.r += r; bk.g += g; bk.b += b;
    buckets.set(key, bk);
  }
  const sorted = [...buckets.values()].sort((a, b) => b.n - a.n);
  const out: [number, number, number][] = [];
  for (const bk of sorted) {
    const c: [number, number, number] = [bk.r / bk.n, bk.g / bk.n, bk.b / bk.n];
    // skip colours too close to one we already picked
    if (out.some((o) => dist(o, c) < 40)) continue;
    out.push(c);
    if (out.length >= count) break;
  }
  return out.map(toHex);
}

function dist(a: number[], b: number[]) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function toHex([r, g, b]: number[]) {
  return "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}

const NAMED: [string, number[]][] = [
  ["black", [20, 20, 20]],
  ["white", [245, 245, 245]],
  ["grey", [128, 128, 128]],
  ["beige", [220, 200, 170]],
  ["brown", [120, 75, 45]],
  ["red", [200, 30, 40]],
  ["burgundy", [110, 20, 40]],
  ["orange", [235, 130, 40]],
  ["yellow", [240, 210, 60]],
  ["olive", [110, 115, 50]],
  ["green", [50, 140, 70]],
  ["teal", [30, 130, 130]],
  ["blue", [50, 100, 200]],
  ["navy", [25, 35, 80]],
  ["purple", [120, 60, 150]],
  ["pink", [235, 150, 180]],
];

export function colorName(hex: string): string {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let best = NAMED[0];
  for (const n of NAMED) if (dist(n[1], c) < dist(best[1], c)) best = n;
  return best[0];
}

export function colorTagsFromPalette(palette: string[]) {
  return [...new Set(palette.slice(0, 3).map(colorName))];
}

export function namedColorHex(name: string): string | undefined {
  const found = NAMED.find((n) => n[0] === name);
  return found ? toHex(found[1]) : undefined;
}

/** Download a saved photo: the original from its source when we have one, else our stored copy. */
export function downloadPhoto(photo: { id: string; src: string; sourceUrl?: string; styleTags: string[] }) {
  const name = ["image-ref", ...photo.styleTags.slice(0, 2), photo.id.slice(0, 6)].join("-");
  const a = document.createElement("a");
  if (photo.sourceUrl) {
    a.href = `/api/image?url=${encodeURIComponent(photo.sourceUrl)}&download=${encodeURIComponent(name)}`;
  } else {
    a.href = photo.src;
    a.download = `${name}.webp`;
  }
  a.click();
}

/** Re-encode an image as a small JPEG data URL (for services with upload size limits). */
export async function toSmallJpeg(src: string, maxSide = 800, quality = 0.8) {
  const img = await loadImage(src);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}
