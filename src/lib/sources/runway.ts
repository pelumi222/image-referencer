import type { SearchImage } from "@/lib/search";
import type { SourceDef } from "./types";
import { PAGE_SIZE, cached, coreQuery, decodeEntities, fashionQuery, getHtml } from "./util";

const HOUR = 60 * 60 * 1000;

/* ---------------- Vogue Runway ---------------- */

const VOGUE = "https://www.vogue.com";

function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

type VogueLook = { id: string; url: string; show: string; showLink: string; alt: string };

/** Pulls runway photos (gorunway credits) out of a Vogue page. */
function vogueLooks(html: string, show: string, showLink: string): VogueLook[] {
  const out = new Map<string, VogueLook>();
  const re = /<img alt="([^"]*)"[^>]*?src="(https:\/\/assets\.vogue\.com\/photos\/([0-9a-f]+)\/master\/[^"]+)"/g;
  for (const m of html.matchAll(re)) {
    if (out.has(m[3])) continue;
    out.set(m[3], { id: m[3], url: decodeEntities(m[2]).replace(/%2C/g, ","), show, showLink, alt: decodeEntities(m[1]) });
  }
  // Slideshow data often lists more looks than the visible images
  for (const m of html.matchAll(/https:\/\/assets\.vogue\.com\/photos\/([0-9a-f]+)\/master\/[^"'\s\\]*?\/([^"'\s\\/]+-credit-gorunway\.jpg)/g)) {
    if (out.has(m[1])) continue;
    out.set(m[1], {
      id: m[1],
      url: `https://assets.vogue.com/photos/${m[1]}/master/w_1280,c_limit/${m[2]}`,
      show,
      showLink,
      alt: show,
    });
  }
  return [...out.values()];
}

function sized(url: string, w: number): string {
  return url.replace(/\/master\/[^/]+\//, `/master/w_${w},c_limit/`);
}

async function vogueDesigner(designer: string): Promise<VogueLook[]> {
  return cached(`vogue-${designer}`, 6 * HOUR, async () => {
    const page = await getHtml(`${VOGUE}/fashion-shows/designer/${designer}`);
    // Show links on the designer page, newest first
    const shows = [
      ...new Set([...page.matchAll(new RegExp(`href="(/fashion-shows/[a-z0-9-]+/${designer})"`, "g"))].map((m) => m[1])),
    ];
    const looks: VogueLook[] = [];
    // The two latest shows in full, then the cover look of every other season
    const full = await Promise.all(
      shows.slice(0, 2).map((s) =>
        getHtml(`${VOGUE}${s}`)
          .then((h) => vogueLooks(h, s.split("/")[2].replace(/-/g, " "), `${VOGUE}${s}`))
          .catch(() => []),
      ),
    );
    for (const l of full) looks.push(...l);
    looks.push(...vogueLooks(page, designer.replace(/-/g, " "), `${VOGUE}/fashion-shows/designer/${designer}`));
    const seen = new Set<string>();
    return looks.filter((l) => !seen.has(l.id) && seen.add(l.id));
  });
}

export const vogueRunway: SourceDef = {
  id: "vogue",
  name: "Vogue Runway",
  kind: "scrape",
  description: "Runway looks by designer (search a designer name)",
  async search(q, page) {
    const designer = slugify(coreQuery(q));
    if (!designer || designer.length < 2) return { results: [], hasMore: false };
    let looks: VogueLook[];
    try {
      looks = await vogueDesigner(designer);
    } catch (e) {
      // Not a designer name: nothing to show from Vogue for this search
      if (e instanceof Error && / returned 404/.test(e.message)) return { results: [], hasMore: false };
      throw e;
    }
    const slice = looks.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    return {
      hasMore: page * PAGE_SIZE < looks.length,
      results: slice.map(
        (l): SearchImage => ({
          id: `vogue-${l.id}`,
          thumb: sized(l.url, 640),
          full: sized(l.url, 1280),
          width: 640,
          height: 960,
          alt: l.alt || l.show,
          credit: `${coreQuery(q)}, ${l.show} (Vogue Runway / GoRunway)`,
          link: l.showLink,
          licence: "© Condé Nast / GoRunway",
          source: "vogue",
        }),
      ),
    };
  },
};

/* ---------------- Google Arts & Culture (We Wear Culture and partners) ---------------- */

const GAC = "https://artsandculture.google.com";
const GAC_FASHION =
  /\b(fashion\w*|dress\w*|gowns?|robes?|costumes?|couture|outfits?|ensembles?|coats?|jackets?|suits?|skirts?|blouses?|shirts?|trousers|shoes?|boots?|bonnets?|gloves?|handbags?|corsets?|kimonos?|textiles?|lace|silk|vogue|cond[eé] nast|harper'?s bazaar|runway|garments?|clothing|clothes|hanbok|saris?|accessor\w+|parasols?|veils?|capes?|tunics?|uniforms?|millinery)\b/i;

export const googleArts: SourceDef = {
  id: "googlearts",
  name: "Google Arts & Culture, We Wear Culture",
  kind: "scrape",
  description: "Fashion from 180+ institutions",
  async search(q, page) {
    if (page > 1) return { results: [], hasMore: false }; // the search page only serves its first batch without a cursor
    const query = fashionQuery(coreQuery(q));
    const html = await cached(`gac-${query}`, 6 * HOUR, () =>
      getHtml(`${GAC}/search/asset?q=${encodeURIComponent(query)}&hl=en`),
    );
    const results: SearchImage[] = [];
    const seen = new Set<string>();
    const re =
      /\["stella\.common\.cobject","((?:[^"\\]|\\.)*)",(null|"(?:[^"\\]|\\.)*"),"(\/\/lh3\.googleusercontent\.com\/[^"]+)","(\/asset\/[^"]+)",[\s\S]{0,80}?\["([^"]+)",([\d.]+|null)(?:,[^\]]*?)?,"((?:[^"\\]|\\.)*)"\]/g;
    for (const m of html.matchAll(re)) {
      const id = m[5];
      if (seen.has(id)) continue;
      seen.add(id);
      const unescape = (s: string) => JSON.parse(`"${s}"`) as string;
      const title = unescape(m[1]);
      const creator = m[2] === "null" ? "" : unescape(m[2].slice(1, -1));
      const ratio = Number(m[6]) || 0.75; // width / height
      const partner = unescape(m[7]);
      // Google's search mixes in paintings and street scenes: keep items that are clearly about dress
      if (!GAC_FASHION.test(`${title} ${creator} ${partner}`)) continue;
      results.push({
        id: `gac-${id}`,
        thumb: `https:${m[3]}=w600`,
        full: `https:${m[3]}=w1600`,
        width: 600,
        height: Math.round(600 / ratio),
        alt: title,
        credit: `${title}${creator ? `, ${creator}` : ""}${partner ? ` (${partner}, via Google Arts & Culture)` : " (Google Arts & Culture)"}`,
        link: `${GAC}${decodeURI(m[4])}`,
        licence: partner ? `© ${partner}` : "See Google Arts & Culture",
        source: "googlearts",
      });
    }
    return { hasMore: false, results };
  },
};

/* ---------------- Sites we can't pull from yet (listed so they show in the Sources panel) ---------------- */

const nothing = async () => ({ results: [], hasMore: false });

export const tagwalk: SourceDef = {
  id: "tagwalk",
  name: "Tagwalk",
  kind: "scrape",
  description: "Runway looks tagged by trend, colour and garment",
  blocked: "Tagwalk only loads its search results for signed-in members, so there's nothing public to pull.",
  search: nothing,
};

export const lookbook: SourceDef = {
  id: "lookbook",
  name: "Lookbook.nu",
  kind: "scrape",
  description: "User-posted street style",
  blocked: "Lookbook.nu isn't responding (the site looks offline).",
  search: nothing,
};

export const sparc: SourceDef = {
  id: "sparc",
  name: "FIT SPARC Digital",
  kind: "scrape",
  description: "FIT library sketches and fashion photography",
  blocked: "SPARC puts automated visitors through a bot check. FIT offers bulk data access on request at repository@fitnyc.edu.",
  search: nothing,
};
