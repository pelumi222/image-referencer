import type { SearchImage } from "@/lib/search";
import type { SourceDef } from "./types";
import { cached, coreQuery, decodeEntities, getHtml, getJson, mapSettled } from "./util";

/**
 * Fashion news and blog outlets, searched live on every query.
 * Each outlet is tried through its WordPress API when it has one (clean data: title, link, featured image),
 * otherwise through its own public search page, from which article cards (link + image) are read.
 * Paywalled outlets are not included. An outlet only runs once its id is in APPROVED (Pelumi approves each).
 */

type Outlet = {
  id: string;
  name: string;
  home: string;
  /** Public search page for a query */
  searchUrl: (q: string) => string;
  /** WordPress site: try /wp-json/wp/v2/posts first */
  wordpress?: boolean;
  /** Public RSS feed, used when the search page has nothing readable (recent articles only) */
  rss?: string;
};

const enc = encodeURIComponent;

export const OUTLETS: Outlet[] = [
  { id: "hypebeast", name: "Hypebeast", home: "https://hypebeast.com", searchUrl: (q) => `https://hypebeast.com/search?s=${enc(q)}`, rss: "https://hypebeast.com/feed" },
  { id: "wallpaper", name: "Wallpaper*", home: "https://www.wallpaper.com", searchUrl: (q) => `https://www.wallpaper.com/search?searchTerm=${enc(q)}` },
  { id: "sleek", name: "Sleek", home: "https://www.sleek-mag.com", searchUrl: (q) => `https://www.sleek-mag.com/?s=${enc(q)}`, wordpress: true },
  { id: "highsnobiety", name: "Highsnobiety", home: "https://www.highsnobiety.com", searchUrl: (q) => `https://www.highsnobiety.com/search/?q=${enc(q)}`, rss: "https://www.highsnobiety.com/feed/" },
  { id: "dazed", name: "Dazed", home: "https://www.dazeddigital.com", searchUrl: (q) => `https://www.dazeddigital.com/search?q=${enc(q)}`, rss: "https://www.dazeddigital.com/rss" },
  { id: "id", name: "i-D", home: "https://i-d.co", searchUrl: (q) => `https://i-d.co/?s=${enc(q)}`, wordpress: true },
  { id: "another", name: "AnOther Magazine", home: "https://www.anothermag.com", searchUrl: (q) => `https://www.anothermag.com/search?q=${enc(q)}`, rss: "https://www.anothermag.com/rss" },
  { id: "showstudio", name: "SHOWstudio", home: "https://www.showstudio.com", searchUrl: (q) => `https://www.showstudio.com/search?q=${enc(q)}`, rss: "https://www.showstudio.com/rss" },
  { id: "fashionista", name: "Fashionista", home: "https://fashionista.com", searchUrl: (q) => `https://fashionista.com/search?q=${enc(q)}`, rss: "https://fashionista.com/.rss/full/" },
  { id: "thecut", name: "The Cut", home: "https://www.thecut.com", searchUrl: (q) => `https://www.thecut.com/search?q=${enc(q)}`, rss: "https://www.thecut.com/rss/index.xml" },
  { id: "voguenews", name: "Vogue", home: "https://www.vogue.com", searchUrl: (q) => `https://www.vogue.com/search?q=${enc(q)}` },
  { id: "bazaar", name: "Harper's Bazaar", home: "https://www.harpersbazaar.com", searchUrl: (q) => `https://www.harpersbazaar.com/search/?q=${enc(q)}` },
  { id: "elle", name: "Elle", home: "https://www.elle.com", searchUrl: (q) => `https://www.elle.com/search/?q=${enc(q)}` },
  { id: "gq", name: "GQ", home: "https://www.gq.com", searchUrl: (q) => `https://www.gq.com/search?q=${enc(q)}` },
  { id: "nylon", name: "Nylon", home: "https://www.nylon.com", searchUrl: (q) => `https://www.nylon.com/search?q=${enc(q)}` },
  { id: "032c", name: "032c", home: "https://032c.com", searchUrl: (q) => `https://032c.com/?s=${enc(q)}`, wordpress: true, rss: "https://032c.com/blogs/news.atom" },
  { id: "system", name: "System Magazine", home: "https://system-magazine.com", searchUrl: (q) => `https://system-magazine.com/?s=${enc(q)}`, wordpress: true, rss: "https://system-magazine.com/feed/" },
  { id: "document", name: "Document Journal", home: "https://www.documentjournal.com", searchUrl: (q) => `https://www.documentjournal.com/?s=${enc(q)}`, wordpress: true, rss: "https://www.documentjournal.com/feed/" },
  { id: "sartorialist", name: "The Sartorialist", home: "https://www.thesartorialist.com", searchUrl: (q) => `https://www.thesartorialist.com/?s=${enc(q)}`, wordpress: true },
  { id: "whowhatwear", name: "Who What Wear", home: "https://www.whowhatwear.com", searchUrl: (q) => `https://www.whowhatwear.com/search?q=${enc(q)}`, rss: "https://www.whowhatwear.com/rss" },
  { id: "repeller", name: "Repeller", home: "https://repeller.com", searchUrl: (q) => `https://repeller.com/?s=${enc(q)}`, wordpress: true, rss: "https://repeller.com/feed/" },
  { id: "putthison", name: "Put This On", home: "https://putthison.com", searchUrl: (q) => `https://putthison.com/?s=${enc(q)}`, wordpress: true },
  // Paywalled: only the headline photos on their public search pages are used; article pages are never opened
  { id: "wwd", name: "WWD", home: "https://wwd.com", searchUrl: (q) => `https://wwd.com/results/#?q=${enc(q)}`, wordpress: true },
  { id: "bof", name: "The Business of Fashion", home: "https://www.businessoffashion.com", searchUrl: (q) => `https://www.businessoffashion.com/search/?q=${enc(q)}`, rss: "https://www.businessoffashion.com/arc/outboundfeeds/rss/" },
];

/** Outlets Pelumi has approved. Others are listed in the Sources panel as waiting for approval. */
// All 24 approved by Pelumi on 2026-12-10 (WWD and BoF: free headline photos only)
export const APPROVED = new Set<string>(OUTLETS.map((o) => o.id));

const PER_OUTLET = 8;
const HOUR = 60 * 60 * 1000;

/* ---- WordPress REST ---- */

type WpPost = {
  id: number;
  link: string;
  title?: { rendered?: string };
  _embedded?: { "wp:featuredmedia"?: { source_url?: string; media_details?: { width?: number; height?: number; sizes?: Record<string, { source_url: string; width: number; height: number }> } }[] };
};

async function viaWordPress(o: Outlet, q: string): Promise<SearchImage[]> {
  const url = `${o.home}/wp-json/wp/v2/posts?search=${enc(q)}&per_page=${PER_OUTLET}&_embed=wp:featuredmedia`;
  const posts = await getJson<WpPost[]>(url);
  if (!Array.isArray(posts)) throw new Error("not WordPress");
  const out: SearchImage[] = [];
  for (const p of posts) {
    const m = p._embedded?.["wp:featuredmedia"]?.[0];
    if (!m?.source_url) continue;
    const mid = m.media_details?.sizes?.large ?? m.media_details?.sizes?.medium_large ?? m.media_details?.sizes?.medium;
    const title = decodeEntities((p.title?.rendered ?? "").replace(/<[^>]+>/g, "")).trim() || o.name;
    out.push(result(o, `wp${p.id}`, mid?.source_url ?? m.source_url, m.source_url, mid?.width ?? m.media_details?.width, mid?.height ?? m.media_details?.height, title, p.link));
  }
  return out;
}

/* ---- Public search page ---- */

/** Largest candidate in a srcset, or the src. */
function bestSrc(attrs: string, base: string): string | null {
  const srcset = attrs.match(/\b(?:data-)?srcset="([^"]+)"/)?.[1];
  let url: string | undefined;
  if (srcset) {
    let best = 0;
    for (const part of decodeEntities(srcset).split(/,\s+/)) {
      const [u, w] = part.trim().split(/\s+/);
      const n = parseInt(w ?? "0", 10) || 1;
      if (n >= best && u) {
        best = n;
        url = u;
      }
    }
  }
  url ??= attrs.match(/\b(?:data-src|data-lazy-src|src)="([^"]+)"/)?.[1];
  if (!url || url.startsWith("data:")) return null;
  try {
    return new URL(decodeEntities(url), base).href;
  } catch {
    return null;
  }
}

const JUNK = /logo|icon|avatar|sprite|placeholder|blank|pixel|badge|author|\.svg(\?|$)|1x1|spacer/i;

export async function viaSearchPage(o: Outlet, q: string): Promise<SearchImage[]> {
  const page = o.searchUrl(q);
  const html = await getHtml(page);
  const host = new URL(o.home).hostname.replace(/^www\./, "");
  const out: SearchImage[] = [];
  const seenLinks = new Set<string>();
  // Article cards: a link to an article on the same site that wraps (or sits right before) an image
  const re = /<a\b[^>]*href="([^"#]+)"[^>]*>([\s\S]{0,3000}?)<\/a>/g;
  for (const m of html.matchAll(re)) {
    let link: URL;
    try {
      link = new URL(decodeEntities(m[1]), page);
    } catch {
      continue;
    }
    if (!link.hostname.replace(/^www\./, "").endsWith(host)) continue;
    if (link.pathname.split("/").filter(Boolean).length < 1 || /\/(search|tag|tags|author|category|page)\b/.test(link.pathname)) continue;
    const img = m[2].match(/<img\b([^>]*)>/);
    if (!img) continue;
    const src = bestSrc(img[1], page);
    if (!src || JUNK.test(src)) continue;
    const key = link.origin + link.pathname;
    if (seenLinks.has(key)) continue;
    seenLinks.add(key);
    const alt = decodeEntities(img[1].match(/\balt="([^"]*)"/)?.[1] ?? "").trim();
    const text = decodeEntities(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const w = Number(img[1].match(/\bwidth="(\d+)"/)?.[1]) || undefined;
    const h = Number(img[1].match(/\bheight="(\d+)"/)?.[1]) || undefined;
    if (w && w < 120) continue;
    out.push(result(o, key, src, src, w, h, text.slice(0, 140) || alt || o.name, key));
    if (out.length >= PER_OUTLET) break;
  }
  return out;
}

/** Keeps only items whose title or link mentions the search, and drops ads and shop products. */
function relevant(items: SearchImage[], q: string): SearchImage[] {
  const ws = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  return items.filter((x) => {
    if (/SPONSORED/i.test(x.thumb + x.link + x.alt)) return false;
    if (/\/(shop|products?|store)\//i.test(new URL(x.link).pathname)) return false;
    const hay = `${x.alt} ${decodeURIComponent(x.link)}`.toLowerCase();
    return !ws.length || ws.some((w) => hay.includes(w));
  });
}

/* ---- RSS / Atom feed ---- */

async function viaFeed(o: Outlet): Promise<SearchImage[]> {
  const xml = await cached(`feed-${o.id}`, HOUR, () => getHtml(o.rss!, { headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" } }));
  const out: SearchImage[] = [];
  for (const m of xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/g)) {
    const it = m[0];
    const cdata = (s?: string) => decodeEntities((s ?? "").replace(/^<!\[CDATA\[|\]\]>$/g, "")).trim();
    const title = cdata(it.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1]).replace(/<[^>]+>/g, "");
    const link =
      cdata(it.match(/<link>([\s\S]*?)<\/link>/)?.[1]) || decodeEntities(it.match(/<link[^>]*href="([^"]+)"/)?.[1] ?? "");
    const img =
      it.match(/<media:(?:content|thumbnail)[^>]*url="([^"]+)"/)?.[1] ??
      it.match(/<enclosure[^>]*url="([^"]+\.(?:jpe?g|png|webp)[^"]*)"/i)?.[1] ??
      decodeEntities(it).match(/<img[^>]*src="([^"]+)"/)?.[1];
    if (!title || !link || !img || JUNK.test(img)) continue;
    const src = decodeEntities(img);
    out.push(result(o, link, src, src, undefined, undefined, title, link));
  }
  return out;
}

function result(o: Outlet, key: string, thumb: string, full: string, w: number | undefined, h: number | undefined, title: string, link: string): SearchImage {
  return {
    id: `news-${o.id}-${key}`,
    thumb,
    full,
    width: w || 600,
    height: h || 750,
    alt: title,
    credit: `${title} (${o.name})`,
    link,
    licence: `© ${o.name}`,
    source: "news",
  };
}

export async function searchOutlet(o: Outlet, q: string): Promise<SearchImage[]> {
  return cached(`news-${o.id}-${q}`, 6 * HOUR, async () => {
    if (o.wordpress) {
      try {
        const r = relevant(await viaWordPress(o, q), q);
        if (r.length) return r;
      } catch {
        // fall through to the search page
      }
    }
    let fromPage: SearchImage[] = [];
    try {
      fromPage = relevant(await viaSearchPage(o, q), q);
    } catch (e) {
      if (!o.rss) throw e;
    }
    if (fromPage.length || !o.rss) return fromPage;
    return relevant(await viaFeed(o), q).slice(0, PER_OUTLET);
  });
}

export function approvedOutlets(): Outlet[] {
  const extra = (process.env.NEWS_OUTLETS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ids = new Set([...APPROVED, ...extra]);
  return OUTLETS.filter((o) => ids.has(o.id));
}

export const newsOutlets: SourceDef = {
  id: "news",
  name: "Fashion news and blogs",
  kind: "scrape",
  description: "Article photos from approved magazines and blogs, searched live",
  async search(q, page) {
    if (page > 1) return { results: [], hasMore: false }; // each outlet gives one page per query
    const outlets = approvedOutlets();
    if (!outlets.length) return { results: [], hasMore: false };
    // All outlets at once, each capped so slow sites can't hold up the rest of the feed
    const lists = await mapSettled(
      outlets,
      (o) =>
        Promise.race([
          searchOutlet(o, coreQuery(q)),
          new Promise<SearchImage[]>((resolve) => setTimeout(() => resolve([]), 7000)),
        ]),
      outlets.length,
    );
    // Interleave outlets so one magazine doesn't fill the feed
    const results: SearchImage[] = [];
    const max = Math.max(0, ...lists.map((l) => l.length));
    for (let i = 0; i < max; i++) for (const l of lists) if (l[i]) results.push(l[i]);
    return { results, hasMore: false };
  },
};
