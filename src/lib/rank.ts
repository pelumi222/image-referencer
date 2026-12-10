import type { ImageAnalysis } from "./analysis";
import type { SearchImage } from "./search";
import { type TasteModel, tasteBonus } from "./taste";

/**
 * The ranking layer: every result (from Vogue, the curated sources and the whole web)
 * is scored against what we're looking for, junk is dropped, and the best goes on top.
 *
 * Signals:
 *  - relevance: how many of the reference's words (garments, fabrics, colours, mood, style tags,
 *    designers, or the typed keyword) show up in the image's title, credit and page address
 *  - source: designer matches from Vogue Runway first, then Google Lens look-alikes
 *  - size: tiny images are dropped, large ones get a small boost
 *  - junk: watermarked stock previews, clip art, vectors, logos and shop thumbnails from the open web are dropped
 *  - duplicates: the same picture from different addresses or sizes is shown once
 *  - taste: what people kept and rejected before (src/lib/taste.ts) lifts or sinks similar images
 */

export type RankContext = { terms: Set<string>; designers: string[]; taste?: TasteModel };

const STOP = new Set(
  "a an and the of in on with for to by at from or as is are its it this that photo image picture shot style look wear wearing worn fashion outfit editorial".split(
    " ",
  ),
);

export const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9À-ɏ]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 2 && !STOP.has(w));

/** Light stemming so "dresses"/"dress" and "tailored"/"tailoring" meet */
export const stem = (w: string) => w.replace(/(ings|ing|ies|es|ed|s)$/, "");

export function contextFromAnalysis(a: ImageAnalysis): RankContext {
  const text = [
    ...a.garments.flatMap((g) => [g.item, g.silhouette, g.fabric, g.colour, g.details]),
    a.mood.atmosphere,
    a.mood.feeling,
    a.mood.colourGrade,
    a.composition.background,
    ...a.styleTags,
    ...a.colorTags,
    ...a.queries,
    ...Object.values(a.criteria ?? {}).flat(),
  ].join(" ");
  return { terms: new Set(words(text).map(stem)), designers: (a.designers ?? []).map((d) => d.name.toLowerCase()) };
}

export function contextFromKeyword(q: string): RankContext {
  return { terms: new Set(words(q).map(stem)), designers: [] };
}

/** Watermarked stock previews and other sites whose images aren't usable references */
const JUNK_HOSTS =
  /(shutterstock|alamy|dreamstime|istockphoto|depositphotos|123rf|bigstockphoto|canstockphoto|freepik|vecteezy|pngtree|pngwing|pngegg|cleanpng|clipart|stock\.adobe|vectorstock|pond5|storyblocks|megapixl|colourbox|agefotostock)\./i;
const JUNK_WORDS =
  /\b(vector|clip ?art|clipart|icon|logo|illustration set|template|mockup|png|transparent background|stock photo|royalty[- ]free|coloring page|cartoon|meme|infographic|size chart)\b/i;

function host(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Same picture, different address: drop query strings, size suffixes and the protocol */
export function dedupeKey(r: SearchImage) {
  try {
    const u = new URL(r.full);
    const path = u.pathname
      .toLowerCase()
      .replace(/[-_.](\d{2,4}x\d{2,4}|w\d{2,4}|h\d{2,4}|small|medium|large|thumb|scaled)(?=\.|$)/g, "")
      .replace(/\/(w|h|s)_?\d{2,4}\//g, "/");
    return `${u.hostname.replace(/^www\./, "")}${path}`;
  } catch {
    return r.full;
  }
}

const isWeb = (r: SearchImage) => r.source === "google";

/** Product shots: dropped unless the reference itself is about them */
const PRODUCT_WORDS =
  /\b(perfume|fragrance|eau de|parfum|cologne|lipstick|makeup|cosmetic|hat|visor|cap|sunglasses|handbag|bag|purse|wallet|shoe|sneaker|boot|sandal|jewel+ery|earring|necklace|bracelet|ring|watch|belt|scarf|bottle|packaging)s?\b/i;

/** Drop images we never want to show. */
export function isJunk(r: SearchImage, ctx?: RankContext) {
  const product = `${r.alt}`.match(PRODUCT_WORDS);
  if (product && !(ctx && ctx.terms.has(stem(product[1].toLowerCase())))) return true;
  if (Math.min(r.width, r.height) < 250) return true;
  if (r.width / r.height > 3 || r.height / r.width > 4) return true; // banners and long strips
  if (!isWeb(r)) return false; // curated sources are already checked
  const text = `${r.alt} ${r.credit}`;
  return JUNK_HOSTS.test(` ${host(r.link)} ${host(r.full)} ${r.credit.toLowerCase()} `) || JUNK_WORDS.test(text);
}

export function score(r: SearchImage, ctx: RankContext) {
  let s = 0;
  if (r.source === "vogue") s += 6;
  if (r.id.startsWith("gl-")) s += 4; // Google Lens: visually matched to the reference itself

  const text = `${r.alt} ${r.credit} ${r.link}`.toLowerCase();
  if (ctx.designers.some((d) => text.includes(d))) s += 3;
  if (ctx.terms.size) {
    const own = new Set(words(text).map(stem));
    let hits = 0;
    for (const w of own) if (ctx.terms.has(w)) hits++;
    s += Math.min(hits, 5) * 0.8;
  }

  // Bigger originals make better references (log scale, so 4000px isn't worth 4x 1000px)
  s += Math.max(0, Math.log2(Math.min(r.width, r.height) / 400));
  // Portrait or square frames suit fashion images
  if (r.height >= r.width * 0.9) s += 0.5;
  // Learned taste: words, sources, websites and designers people kept or rejected before
  s += tasteBonus(r, ctx.taste, ctx.designers);
  return s;
}

/**
 * Rank a freshly fetched batch. Results come in already interleaved across sources,
 * so ranking happens in small windows: the best rise to the top of each screenful
 * without one source taking over the whole feed.
 */
export function rankBatch(batch: SearchImage[], ctx: RankContext, seen: Set<string>, window = 24) {
  const kept: SearchImage[] = [];
  for (const r of batch) {
    if (isJunk(r, ctx)) continue;
    const key = dedupeKey(r);
    if (seen.has(r.id) || seen.has(key)) continue;
    seen.add(r.id);
    seen.add(key);
    kept.push(r);
  }
  const out: SearchImage[] = [];
  for (let i = 0; i < kept.length; i += window) {
    const chunk = kept.slice(i, i + window).map((r, k) => ({ r, s: score(r, ctx) - k * 0.02 }));
    chunk.sort((a, b) => b.s - a.s);
    out.push(...chunk.map((c) => c.r));
  }
  return out;
}
