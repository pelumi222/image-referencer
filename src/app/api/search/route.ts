import type { NextRequest } from "next/server";
import type { SearchImage, SearchResponse } from "@/lib/search";

/**
 * Keyword image search via Openverse (openly licensed images, no key needed).
 * New sources must be approved by the project owner before they're added.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const q = params.get("q")?.trim();
  const page = Math.max(1, Number(params.get("page")) || 1);
  if (!q) return Response.json({ error: "Missing query" }, { status: 400 });

  try {
    const data = await searchOpenverse(q, page);
    return Response.json(data);
  } catch (e) {
    const message =
      e instanceof Error && e.message !== "fetch failed" ? e.message : "Couldn't reach the image search service";
    return Response.json({ error: message }, { status: 502 });
  }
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
  const res = await fetch(url, { headers: { "User-Agent": "ImageReferencer/0.1" } });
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
