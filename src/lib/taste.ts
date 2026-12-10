import type { ImageAnalysis } from "./analysis";
import type { SearchImage } from "./search";
import { stem, words } from "./rank";

/**
 * Taste memory: everything people do with search results is recorded as a "signal",
 * and the taste model is learned from those signals. The model is plain numbers anyone can read:
 * a weight per word, source, website and designer. Positive means "people keep images with this",
 * negative means "people skip or reject it". Ranking and the visual check use these weights,
 * so results get better the more the app is used.
 *
 * The same records (searches with their 40 criteria, the images shown, what was kept or rejected)
 * are also training data for Image Referencer's own fashion model later.
 */

export type SignalKind = "shown" | "like" | "dislike" | "save" | "project" | "similar" | "open";

/** What we keep of a result: enough to show it again, learn from it and train on it later */
export type TasteImage = Pick<SearchImage, "id" | "thumb" | "full" | "width" | "height" | "alt" | "credit" | "link" | "source" | "licence">;

export type Signal = {
  id: string;
  at: number;
  device: string;
  /** The search this happened in */
  search: string;
  kind: SignalKind;
  image: TasteImage;
  /** The search's designers that this result matches */
  designers?: string[];
  /** Place in the feed (0 = first) */
  position?: number;
};

export type SearchRecord = {
  id: string;
  at: number;
  device: string;
  kind: "keyword" | "image";
  /** The keyword, or a short label for an image search */
  query: string;
  analysis?: ImageAnalysis;
  designers: string[];
  /** Small JPEG of the reference photo (data URL), for image searches */
  reference?: string;
};

export type TasteModel = {
  /** Reactions learned from: likes, rejections, saves, board adds, "more like this", opens */
  signals: number;
  /** Images people have actually seen */
  seen: number;
  terms: Record<string, number>;
  sources: Record<string, number>;
  hosts: Record<string, number>;
  designers: Record<string, number>;
  /** Share of seen images that got a positive reaction: first half of history vs the recent half */
  keepRate?: { earlier: number; recent: number };
  /** true when learned from the shared server database, false when only from this device */
  shared: boolean;
};

export const EMPTY_MODEL: TasteModel = { signals: 0, seen: 0, terms: {}, sources: {}, hosts: {}, designers: {}, shared: false };

/** How much each reaction counts */
const POSITIVE: Partial<Record<SignalKind, number>> = { like: 3, project: 2, save: 1.5, similar: 1, open: 0.5 };
const NEGATIVE: Partial<Record<SignalKind, number>> = { dislike: 3 };

const URL_NOISE = new Set(
  "http https www com org net html htm php jpg jpeg png webp gif upload uploads image images img content wp media asset assets file files static cdn photo photos gallery index amp".split(
    " ",
  ),
);

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** The words a result is described by (title, credit, page address), stemmed */
export function imageTerms(img: Pick<TasteImage, "alt" | "credit" | "link">): string[] {
  let path = "";
  try {
    path = new URL(img.link).pathname.replace(/[-_/.]+/g, " ");
  } catch {}
  const ws = words(`${img.alt} ${img.credit} ${path}`)
    .filter((w) => !URL_NOISE.has(w) && !/^\d+$/.test(w) && w.length < 25)
    .map((w) => (w.length > 4 ? stem(w) : w)); // short words like "red" stay whole
  return [...new Set(ws)];
}

type Tally = { pos: number; neg: number; shown: number };

/**
 * Learn the taste model from signals.
 * Each word / source / website / designer gets a smoothed "lift": how much more (or less) often
 * images with it are kept than images in general. Rejections count strongly against;
 * being seen many times and never kept counts gently against.
 */
export function buildModel(signals: Signal[], shared = false): TasteModel {
  const tallies = new Map<string, Tally>();
  // One impression per image per search; reactions without a recorded impression still count as seen
  const perImage = new Map<string, { sig: Signal; pos: number; neg: number; at: number }>();
  let reactions = 0;
  for (const s of signals) {
    const key = `${s.search}|${s.image.id}`;
    const cur = perImage.get(key) ?? { sig: s, pos: 0, neg: 0, at: s.at };
    if (s.designers?.length && !cur.sig.designers?.length) cur.sig = s;
    if (s.kind !== "shown") reactions++;
    cur.pos += POSITIVE[s.kind] ?? 0;
    cur.neg += NEGATIVE[s.kind] ?? 0;
    perImage.set(key, cur);
  }

  let P = 0;
  const items = [...perImage.values()];
  for (const { sig, pos, neg: rejected } of items) {
    // One image's worth of "kept": a like counts 1.5, a board add 1, a save 0.75 … a rejection 1.5 against
    const net = Math.min(1.5, Math.max(0, pos - rejected) / 2);
    const neg = rejected > 0 ? 1.5 : 0;
    P += net;
    const keys = [
      ...imageTerms(sig.image).map((t) => `t:${t}`),
      `s:${sig.image.source}`,
      `h:${hostOf(sig.image.link)}`,
      ...(sig.designers ?? []).map((d) => `d:${d.toLowerCase()}`),
    ];
    for (const k of new Set(keys)) {
      const t = tallies.get(k) ?? { pos: 0, neg: 0, shown: 0 };
      t.pos += net;
      t.neg += neg;
      t.shown += 1;
      tallies.set(k, t);
    }
  }

  const I = items.length;
  const g = (P + 1) / (I + 20); // how often an image is kept, overall
  const prior = 20; // a feature needs this many sightings before skips count fully
  const model: TasteModel = { signals: reactions, seen: I, terms: {}, sources: {}, hosts: {}, designers: {}, shared };
  const terms: [string, number][] = [];
  for (const [k, t] of tallies) {
    // Words only learn from reactions; for words, being skipped alone is too noisy
    if (k.startsWith("t:") && t.pos + t.neg === 0) continue;
    const w = Math.max(-3, Math.min(3, Math.log2((t.pos + prior * g) / (g * t.shown + t.neg + prior * g))));
    if (Math.abs(w) < 0.15) continue;
    const name = k.slice(2);
    const r = Math.round(w * 100) / 100;
    if (k[0] === "t") terms.push([name, r]);
    else if (k[0] === "s") model.sources[name] = r;
    else if (k[0] === "h") model.hosts[name] = r;
    else model.designers[name] = r;
  }
  terms.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  model.terms = Object.fromEntries(terms.slice(0, 300));

  if (I >= 40) {
    const sorted = items.sort((a, b) => a.at - b.at);
    const half = Math.floor(sorted.length / 2);
    const rate = (xs: typeof items) => xs.filter((x) => x.pos > x.neg).length / Math.max(1, xs.length);
    model.keepRate = { earlier: rate(sorted.slice(0, half)), recent: rate(sorted.slice(half)) };
  }
  return model;
}

/** Score bonus (about -5 to +5) for a result, from the learned taste */
export function tasteBonus(img: Pick<TasteImage, "alt" | "credit" | "link" | "source">, model: TasteModel | undefined, designers: string[] = []) {
  if (!model || model.signals === 0) return 0;
  let terms = 0;
  for (const t of imageTerms(img)) terms += model.terms[t] ?? 0;
  let b = Math.max(-3, Math.min(3, terms * 0.5));
  b += model.sources[img.source] ?? 0;
  b += (model.hosts[hostOf(img.link)] ?? 0) * 0.7;
  const text = `${img.alt} ${img.credit} ${img.link}`.toLowerCase();
  const ds = designers.filter((d) => text.includes(d.toLowerCase())).map((d) => model.designers[d.toLowerCase()] ?? 0);
  if (ds.length) b += Math.max(...ds);
  return Math.max(-5, Math.min(5, b));
}

const top = (rec: Record<string, number>, n: number, sign: 1 | -1) =>
  Object.entries(rec)
    .filter(([, w]) => w * sign > 0)
    .sort((a, b) => (b[1] - a[1]) * sign)
    .slice(0, n)
    .map(([k]) => k);

export const liked = (rec: Record<string, number>, n = 8) => top(rec, n, 1);
export const avoided = (rec: Record<string, number>, n = 8) => top(rec, n, -1);

/** A line for the visual check: what this app has learned people keep and reject */
export function tasteBrief(model: TasteModel | undefined) {
  if (!model || model.signals < 5) return "";
  const parts: string[] = [];
  const likes = [...liked(model.designers, 3), ...liked(model.terms, 8)];
  const dislikes = avoided(model.terms, 6);
  if (likes.length) parts.push(`tends to keep images with: ${likes.join(", ")}`);
  if (dislikes.length) parts.push(`tends to reject: ${dislikes.join(", ")}`);
  return parts.length ? ` Learned taste (from ${model.signals} reactions): this person ${parts.join("; ")}. Prefer images that fit this taste when they also match the reference.` : "";
}

/** The search's designers that a result mentions */
export function matchedDesigners(img: Pick<TasteImage, "alt" | "credit" | "link">, designers: string[]) {
  const text = `${img.alt} ${img.credit} ${img.link}`.toLowerCase();
  const slug = (d: string) => d.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return designers.filter((d) => text.includes(d.toLowerCase()) || text.includes(slug(d)));
}

export function toTasteImage(r: SearchImage): TasteImage {
  const { id, thumb, full, width, height, alt, credit, link, source, licence } = r;
  return { id, thumb, full, width, height, alt, credit, link, source, licence };
}
