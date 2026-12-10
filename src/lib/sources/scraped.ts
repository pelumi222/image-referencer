import type { SearchImage } from "@/lib/search";
import type { SourceDef } from "./types";
import { PAGE_SIZE, cached, coreQuery, decodeEntities, getHtml, getJson, words } from "./util";

const DAY = 24 * 60 * 60 * 1000;

/* ---------------- Met Costume Institute library: fashion plates (CONTENTdm) ---------------- */

type CdmItem = {
  collectionAlias: string;
  itemId: string;
  filetype: string;
  title?: string;
  thumbnailUri?: string;
  itemLink?: string;
  metadataFields?: { field: string; value: string }[];
};

const CDM = "https://libmma.contentdm.oclc.org";

export const metLibrary: SourceDef = {
  id: "metlibrary",
  name: "Met Costume Institute fashion plates",
  kind: "scrape",
  description: "12,000+ fashion plates, 1700 to 1955",
  async search(q, page) {
    const term = encodeURIComponent(words(coreQuery(q)).join(" ") || "women");
    const url = `${CDM}/digital/api/search/collection/p15324coll12/searchterm/${term}/field/all/mode/any/conn/or/maxRecords/${PAGE_SIZE}/page/${page}`;
    const json = await getJson<{ totalResults: number; items?: CdmItem[] }>(url);
    const results = (json.items ?? []).map((it): SearchImage => {
      const single = it.filetype !== "cpd";
      const iiif = `${CDM}/digital/iiif/2/${it.collectionAlias}:${it.itemId}`;
      const thumb = single ? `${iiif}/full/600,/0/default.jpg` : `${CDM}/digital${it.thumbnailUri}`;
      const date = it.metadataFields?.find((f) => f.field === "datete" || f.field === "date")?.value;
      const title = it.title || "Fashion plate";
      return {
        id: `metlib-${it.itemId}`,
        thumb,
        full: single ? `${iiif}/full/1600,/0/default.jpg` : thumb,
        width: 600,
        height: 770,
        alt: title,
        credit: `${title}${date ? `, ${date}` : ""} (The Met, Irene Lewisohn Costume Reference Library)`,
        link: `${CDM}/digital${it.itemLink ?? ""}`,
        licence: "The Met library (terms not stated)",
        source: "metlibrary",
      };
    });
    return { hasMore: page * PAGE_SIZE < json.totalResults, results };
  },
};

/* ---------------- Kyoto Costume Institute digital archives ---------------- */

type KciItem = { id: string; title: string; year: string; decade: string; img: string; link: string };

const KCI = "https://www.kci.or.jp";

async function kciCatalogue(): Promise<KciItem[]> {
  return cached("kci-all", DAY, async () => {
    const index = await getHtml(`${KCI}/en/archives/digital_archives/`, { next: { revalidate: 86400 } });
    const decades = [...new Set([...index.matchAll(/\/en\/archives\/digital_archives\/([^/"#?]+)\/(?:index\.html)?"/g)].map((m) => m[1]))];
    const pages = await Promise.all(
      decades.map((d) =>
        getHtml(`${KCI}/en/archives/digital_archives/${d}/`, { next: { revalidate: 86400 } })
          .then((html) => ({ d, html }))
          .catch(() => null),
      ),
    );
    const items = new Map<string, KciItem>();
    for (const p of pages) {
      if (!p) continue;
      for (const m of p.html.matchAll(/<a class="card__url" href="([^"]*\/(KCI_\d+))"[\s\S]*?<\/a>/g)) {
        const block = m[0];
        const id = m[2];
        if (items.has(id)) continue;
        const title = decodeEntities(block.match(/card__title[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "").replace(/\s+/g, " ").trim();
        const year = decodeEntities(block.match(/card__spec__year">([\s\S]*?)<\/li>/)?.[1] ?? "").trim();
        const decade = m[1].split("/").slice(-2, -1)[0] ?? p.d;
        items.set(id, {
          id,
          title: title || "KCI object",
          year,
          decade,
          img: `${KCI}/archives/digital_archives/assets/img/square/${id}_square.jpg`,
          link: `${KCI}${m[1]}`,
        });
      }
    }
    if (!items.size) throw new Error(`KCI: no items found (${decades.length} decade pages)`);
    return [...items.values()];
  });
}

export const kci: SourceDef = {
  id: "kci",
  name: "Kyoto Costume Institute",
  kind: "scrape",
  description: "Western dress from the 17th century to today",
  async search(q, page) {
    const all = await kciCatalogue();
    const ws = words(coreQuery(q));
    const scored = all
      .map((it) => {
        const hay = `${it.title} ${it.year} ${it.decade}`.toLowerCase();
        return { it, score: ws.filter((w) => hay.includes(w.replace(/s$/, ""))).length };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    const slice = scored.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    return {
      hasMore: page * PAGE_SIZE < scored.length,
      results: slice.map(({ it }) => ({
        id: `kci-${it.id}`,
        thumb: it.img,
        full: it.img,
        width: 600,
        height: 600,
        alt: it.title,
        credit: `${it.title}${it.year ? `, ${it.year}` : ""} (© The Kyoto Costume Institute)`,
        link: it.link,
        licence: "© The Kyoto Costume Institute",
        source: "kci",
      })),
    };
  },
};

/* ---------------- The Museum at FIT (eMuseum) ---------------- */

const FIT = "https://fashionmuseum.fitnyc.edu";

export const fitMuseum: SourceDef = {
  id: "fitmuseum",
  name: "The Museum at FIT",
  kind: "scrape",
  description: "50,000+ garments and accessories",
  async search(q, page) {
    const term = encodeURIComponent(coreQuery(q));
    const html = await getHtml(`${FIT}/search/${term}/objects/images?page=${page}`);
    const results: SearchImage[] = [];
    const re =
      /<a href="(\/objects\/(\d+)\/[^"]*)"[\s\S]{0,600}?padding-bottom:([\d.]+)%[\s\S]{0,400}?<img src="(\/internal\/media\/dispatcher\/(\d+)\/thumbnail)" alt="([^"]*)"/g;
    for (const m of html.matchAll(re)) {
      const alt = decodeEntities(m[6]);
      const ratio = Number(m[3]) / 100 || 1.3;
      results.push({
        id: `fit-${m[2]}`,
        thumb: `${FIT}${m[4]}`,
        full: `${FIT}/internal/media/dispatcher/${m[5]}/preview`,
        width: 600,
        height: Math.round(600 * ratio),
        alt,
        credit: `${alt} (The Museum at FIT)`,
        link: `${FIT}${decodeEntities(m[1]).replace(/\?.*$/, "")}`,
        licence: "© The Museum at FIT",
        source: "fitmuseum",
      });
    }
    const total = Number(html.match(/([\d,]+) results for/)?.[1]?.replace(/,/g, "") ?? 0);
    return { hasMore: results.length > 0 && page * 24 < total, results };
  },
};
