import type { SearchImage } from "@/lib/search";
import type { SourceDef } from "./types";
import { PAGE_SIZE, coreQuery, fashionQuery, getJson } from "./util";

/* ---------------- Pixabay (fashion category only) ---------------- */

type PixabayHit = {
  id: number;
  pageURL: string;
  tags: string;
  webformatURL: string;
  largeImageURL: string;
  webformatWidth: number;
  webformatHeight: number;
  user: string;
};

export const pixabay: SourceDef = {
  id: "pixabay",
  name: "Pixabay",
  kind: "api",
  description: "Modern photos, fashion category only",
  envKeys: ["PIXABAY_API_KEY"],
  async search(q, page) {
    const url = new URL("https://pixabay.com/api/");
    url.searchParams.set("key", process.env.PIXABAY_API_KEY!);
    url.searchParams.set("q", coreQuery(q).slice(0, 100));
    url.searchParams.set("category", "fashion");
    url.searchParams.set("image_type", "photo");
    url.searchParams.set("safesearch", "true");
    url.searchParams.set("per_page", String(PAGE_SIZE + 8));
    url.searchParams.set("page", String(page));
    const json = await getJson<{ totalHits: number; hits: PixabayHit[] }>(url);
    return {
      hasMore: page * (PAGE_SIZE + 8) < Math.min(json.totalHits, 500),
      results: json.hits.map(
        (h): SearchImage => ({
          id: `pb-${h.id}`,
          thumb: h.webformatURL,
          full: h.largeImageURL,
          width: h.webformatWidth,
          height: h.webformatHeight,
          alt: h.tags,
          credit: `Photo by ${h.user} on Pixabay`,
          link: h.pageURL,
          licence: "Pixabay Content License",
          source: "pixabay",
        }),
      ),
    };
  },
};

/* ---------------- Unsplash ---------------- */

type UnsplashPhoto = {
  id: string;
  width: number;
  height: number;
  alt_description?: string;
  description?: string;
  urls: { small: string; regular: string };
  links: { html: string };
  user: { name: string };
};

export const unsplash: SourceDef = {
  id: "unsplash",
  name: "Unsplash",
  kind: "api",
  description: "High-end fashion and beauty photography",
  envKeys: ["UNSPLASH_ACCESS_KEY"],
  async search(q, page) {
    const url = new URL("https://api.unsplash.com/search/photos");
    url.searchParams.set("query", fashionQuery(q));
    url.searchParams.set("page", String(page));
    url.searchParams.set("per_page", String(PAGE_SIZE + 8));
    url.searchParams.set("content_filter", "high");
    const json = await getJson<{ total_pages: number; results: UnsplashPhoto[] }>(url, {
      headers: { Authorization: `Client-ID ${process.env.UNSPLASH_ACCESS_KEY}`, "Accept-Version": "v1" },
    });
    return {
      hasMore: page < json.total_pages,
      results: json.results.map(
        (p): SearchImage => ({
          id: `us-${p.id}`,
          thumb: p.urls.small,
          full: p.urls.regular,
          width: p.width,
          height: p.height,
          alt: p.alt_description || p.description || q,
          credit: `Photo by ${p.user.name} on Unsplash`,
          link: p.links.html,
          licence: "Unsplash License",
          source: "unsplash",
        }),
      ),
    };
  },
};

/* ---------------- Openverse, limited to museum collections ---------------- */

const OPENVERSE_MUSEUMS = [
  "met",
  "rijksmuseum",
  "smithsonian_cooper_hewitt_museum",
  "smithsonian_american_history_museum",
  "brooklynmuseum",
  "clevelandmuseum",
].join(",");

type OpenverseImage = {
  id: string;
  url: string;
  thumbnail?: string;
  title?: string;
  creator?: string;
  foreign_landing_url?: string;
  width?: number;
  height?: number;
  license?: string;
  source?: string;
  license_version?: string;
  license_url?: string;
};

export const openverse: SourceDef = {
  id: "openverse",
  name: "Openverse (museum fashion only)",
  kind: "api",
  description: "Openly licensed museum images, limited to fashion",
  async search(q, page) {
    const url = new URL("https://api.openverse.org/v1/images/");
    url.searchParams.set("q", fashionQuery(coreQuery(q)));
    url.searchParams.set("source", OPENVERSE_MUSEUMS);
    url.searchParams.set("page", String(page));
    url.searchParams.set("page_size", String(PAGE_SIZE));
    url.searchParams.set("mature", "false");
    const json = await getJson<{ results: OpenverseImage[]; page_count: number }>(url);
    return {
      hasMore: page < Math.min(json.page_count, 12),
      results: json.results.map(
        (r): SearchImage => ({
          id: `ov-${r.id}`,
          thumb: r.thumbnail || r.url,
          full: r.url,
          width: r.width || 600,
          height: r.height || 800,
          alt: r.title || q,
          credit: `${r.title ?? "Image"}${r.creator ? ` by ${r.creator}` : ""} (${r.license?.toUpperCase() ?? "CC"}, via Openverse)`,
          link: r.foreign_landing_url || r.url,
          licence: r.license_url || `${r.license?.toUpperCase() ?? "CC"} ${r.license_version ?? ""}`.trim(),
          source: "openverse",
        }),
      ),
    };
  },
};

/* ---------------- Getty Images (editorial: runway, red carpet) ---------------- */

type GettyImage = {
  id: string;
  title?: string;
  artist?: string;
  max_dimensions?: { width: number; height: number };
  display_sizes?: { name: string; uri: string }[];
};

export const getty: SourceDef = {
  id: "getty",
  name: "Getty Images",
  kind: "api",
  description: "Editorial runway and red carpet (paid)",
  envKeys: ["GETTY_API_KEY"],
  async search(q, page) {
    const url = new URL("https://api.gettyimages.com/v3/search/images/editorial");
    url.searchParams.set("phrase", fashionQuery(q));
    url.searchParams.set("page", String(page));
    url.searchParams.set("page_size", String(PAGE_SIZE));
    url.searchParams.set("sort_order", "best_match");
    url.searchParams.set("fields", "id,title,artist,max_dimensions,display_set");
    const json = await getJson<{ result_count: number; images: GettyImage[] }>(url, {
      headers: { "Api-Key": process.env.GETTY_API_KEY! },
    });
    return {
      hasMore: page * PAGE_SIZE < json.result_count,
      results: json.images.map((g): SearchImage => {
        const size = (n: string) => g.display_sizes?.find((d) => d.name === n)?.uri;
        const thumb = size("preview") || size("comp") || size("thumb") || "";
        return {
          id: `getty-${g.id}`,
          thumb,
          full: size("comp") || thumb,
          width: g.max_dimensions?.width || 600,
          height: g.max_dimensions?.height || 800,
          alt: g.title || q,
          credit: `${g.title ?? "Image"}${g.artist ? `, ${g.artist}` : ""} (Getty Images)`,
          link: `https://www.gettyimages.com/detail/${g.id}`,
          licence: "Getty Images editorial (licence required)",
          source: "getty",
        };
      }),
    };
  },
};

/* ---------------- Launchmetrics Spotlight (paid, partner API) ---------------- */

export const launchmetrics: SourceDef = {
  id: "launchmetrics",
  name: "Launchmetrics Spotlight",
  kind: "api",
  description: "Runway, backstage and street style (paid)",
  envKeys: ["LAUNCHMETRICS_API_KEY"],
  blocked:
    "Launchmetrics has no public API. Their sales team gives API access with a paid plan; once they send the details we can connect it.",
  async search() {
    return { hasMore: false, results: [] };
  },
};
