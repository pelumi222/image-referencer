import type { SearchImage } from "@/lib/search";
import type { SourceDef } from "./types";
import { PAGE_SIZE, cached, coreQuery, getHtml, mapSettled, words } from "./util";

/**
 * ARCHIVE.pdf: designer archives and magazine/lookbook scans.
 * Only uses images the site shows publicly: archive pages (all their photos) and scan covers.
 * Scan pages themselves are not opened, so nothing behind the site's donor wall is touched.
 */

const SITE = "https://www.archivepdf.net";
const DAY = 24 * 60 * 60 * 1000;

type StrapiImage = {
  url: string;
  width?: number;
  height?: number;
  formats?: Record<string, { url: string; width: number; height: number }>;
};
type ApdfItem = {
  id: number;
  title: string;
  yearPublished?: number;
  coverImage?: StrapiImage;
  designerorbrand?: { title?: string };
  media?: StrapiImage[];
  collectionsFeatured?: { title?: string; season?: string; year?: number }[];
};

type Entry = { key: string; title: string; brand: string; year: number; kind: "archive" | "scan"; link: string; image: StrapiImage; hay: string };

function nextData<T>(html: string): T {
  const json = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
  if (!json) throw new Error("ARCHIVE.pdf: page data not found");
  return JSON.parse(json).props.pageProps as T;
}

/** The site's own slug style: lowercase, spaces and slashes become dashes, colons dropped. */
function slug(s: string): string {
  return s.toLowerCase().trim().replace(/[:]/g, "").replace(/[\s/]+/g, "-");
}

function sized(img: StrapiImage, prefer: string[]): { url: string; width: number; height: number } {
  for (const p of prefer) {
    const f = img.formats?.[p];
    if (f) return f;
  }
  return { url: img.url, width: img.width ?? 600, height: img.height ?? 800 };
}

async function catalogue(): Promise<Entry[]> {
  return cached("archivepdf-all", DAY, async () => {
    const [archivesHtml, scansHtml] = await Promise.all([getHtml(`${SITE}/archives`), getHtml(`${SITE}/scans`)]);
    const archives = nextData<{ content?: ApdfItem[] }>(archivesHtml).content ?? [];
    const scans = nextData<{ allScans?: ApdfItem[] }>(scansHtml).allScans ?? [];
    const entries: Entry[] = [];

    // Archive pages show all their photos publicly
    const details = await mapSettled(
      archives,
      async (a) => {
        const brand = a.designerorbrand?.title ?? "";
        const link = `${SITE}/archives/${slug(brand)}/${slug(a.title)}`;
        let full: ApdfItem | undefined;
        try {
          full = nextData<{ allContent?: ApdfItem }>(await getHtml(link)).allContent;
        } catch {
          full = undefined;
        }
        return { a, brand, link, full };
      },
      6,
    );
    for (const { a, brand, link, full } of details) {
      const media = full?.media?.length ? full.media : a.coverImage ? [a.coverImage] : [];
      const collections = (full?.collectionsFeatured ?? []).map((c) => `${c.season ?? ""} ${c.year ?? ""} ${c.title ?? ""}`).join(" ");
      media.forEach((image, i) =>
        entries.push({
          key: `a${a.id}-${i}`,
          title: a.title,
          brand,
          year: a.yearPublished ?? 0,
          kind: "archive",
          link,
          image,
          hay: `${a.title} ${brand} ${a.yearPublished ?? ""} ${collections}`.toLowerCase(),
        }),
      );
    }

    // Scans: cover only
    for (const s of scans) {
      if (!s.coverImage) continue;
      const brand = s.designerorbrand?.title ?? "";
      entries.push({
        key: `s${s.id}`,
        title: s.title,
        brand,
        year: s.yearPublished ?? 0,
        kind: "scan",
        link: `${SITE}/scans/${slug(brand)}/${slug(s.title)}`,
        image: s.coverImage,
        hay: `${s.title} ${brand} ${s.yearPublished ?? ""} lookbook magazine catalog`.toLowerCase(),
      });
    }
    if (!entries.length) throw new Error("ARCHIVE.pdf: nothing found");
    return entries;
  });
}

export const archivePdf: SourceDef = {
  id: "archivepdf",
  name: "ARCHIVE.pdf",
  kind: "scrape",
  description: "Designer archives and lookbook/magazine covers (public images only)",
  async search(q, page) {
    const all = await catalogue();
    const ws = words(coreQuery(q));
    const scored = all
      .map((e) => {
        let score = 0;
        for (const w of ws) {
          const decade = w.match(/^(?:19)?([0-9])0s$/);
          if (decade) {
            if (e.year >= 1900 + Number(decade[1]) * 10 && e.year < 1910 + Number(decade[1]) * 10) score++;
          } else if (e.hay.includes(w)) score++;
        }
        return { e, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    const slice = scored.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    return {
      hasMore: page * PAGE_SIZE < scored.length,
      results: slice.map(({ e }): SearchImage => {
        const thumb = sized(e.image, ["medium", "small", "large"]);
        const full = sized(e.image, ["large"]);
        return {
          id: `apdf-${e.key}`,
          thumb: thumb.url,
          full: e.image.url || full.url,
          width: thumb.width,
          height: thumb.height,
          alt: `${e.brand} ${e.title}`.trim(),
          credit: `${e.title}${e.brand ? `, ${e.brand}` : ""}${e.year ? `, ${e.year}` : ""} (ARCHIVE.pdf)`,
          link: e.link,
          licence: "© the designers and contributors (ARCHIVE.pdf)",
          source: "archivepdf",
        };
      }),
    };
  },
};
