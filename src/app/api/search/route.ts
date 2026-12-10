import type { NextRequest } from "next/server";
import type { SearchImage, SearchResponse } from "@/lib/search";

/**
 * Keyword image search.
 * Uses Pexels when PEXELS_API_KEY is set (best quality, up to 80 per page),
 * otherwise falls back to Openverse (openly licensed images, no key needed).
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const q = params.get("q")?.trim();
  const page = Math.max(1, Number(params.get("page")) || 1);
  const color = params.get("color") ?? undefined;
  if (!q) return Response.json({ error: "Missing query" }, { status: 400 });

  try {
    const data = process.env.PEXELS_API_KEY
      ? await searchPexels(q, page, color)
      : await searchOpenverse(q, page);
    return Response.json(data);
  } catch (e) {
    const message =
      e instanceof Error && e.message !== "fetch failed" ? e.message : "Couldn't reach the image search service";
    return Response.json({ error: message }, { status: 502 });
  }
}

type PexelsPhoto = {
  id: number;
  width: number;
  height: number;
  url: string;
  alt: string;
  photographer: string;
  src: { large2x: string; large: string; medium: string };
};

async function searchPexels(q: string, page: number, color?: string): Promise<SearchResponse> {
  const url = new URL("https://api.pexels.com/v1/search");
  // Nudge results toward fashion unless the query already says so
  const query = /fashion|outfit|style|wear|look/i.test(q) ? q : `${q} fashion`;
  url.searchParams.set("query", query);
  url.searchParams.set("per_page", "40");
  url.searchParams.set("page", String(page));
  if (color) url.searchParams.set("color", color);
  const res = await fetch(url, { headers: { Authorization: process.env.PEXELS_API_KEY! } });
  if (!res.ok) throw new Error(`Pexels returned ${res.status}`);
  const json = (await res.json()) as { photos: PexelsPhoto[]; next_page?: string };
  return {
    source: "pexels",
    hasMore: Boolean(json.next_page),
    results: json.photos.map(
      (p): SearchImage => ({
        id: `pexels-${p.id}`,
        thumb: p.src.medium,
        full: p.src.large2x,
        width: p.width,
        height: p.height,
        alt: p.alt || q,
        credit: `Photo by ${p.photographer} on Pexels`,
        link: p.url,
        source: "pexels",
      }),
    ),
  };
}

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
};

async function searchOpenverse(q: string, page: number): Promise<SearchResponse> {
  const url = new URL("https://api.openverse.org/v1/images/");
  const query = /fashion|outfit|style|wear|look/i.test(q) ? q : `${q} fashion`;
  url.searchParams.set("q", query);
  url.searchParams.set("page", String(page));
  url.searchParams.set("page_size", "20");
  url.searchParams.set("mature", "false");
  const res = await fetch(url, { headers: { "User-Agent": "FashionReferencer/0.1" } });
  if (!res.ok) throw new Error(`Openverse returned ${res.status}`);
  const json = (await res.json()) as { results: OpenverseImage[]; page_count: number };
  return {
    source: "openverse",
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
        source: "openverse",
      }),
    ),
  };
}
