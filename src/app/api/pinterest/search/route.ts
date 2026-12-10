import type { NextRequest } from "next/server";
import { api, errorResponse, pinterestConfig, PinterestError, toImages, type RawPin } from "@/lib/pinterest";

/**
 * Keyword search on Pinterest.
 * - scope=mine (default): searches the signed-in user's own pins.
 * - scope=all: searches public pins via /search/partner/pins. That endpoint is a closed
 *   Pinterest beta (top results only), so it is off unless PINTEREST_PARTNER_SEARCH=on.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const q = params.get("q")?.trim();
  if (!q) return Response.json({ error: "Missing query" }, { status: 400 });
  const bookmark = params.get("bookmark") ?? undefined;
  const config = pinterestConfig();

  try {
    if (params.get("scope") === "all") {
      if (!config.partnerSearch) throw new PinterestError(403, "Searching all of Pinterest isn't switched on");
      const json = await api<{ items: RawPin[]; bookmark?: string | null }>("/search/partner/pins", {
        query: { term: q, country_code: config.partnerCountry, limit: "50", bookmark },
      });
      return Response.json({ results: toImages(json.items), bookmark: json.bookmark ?? null });
    }
    const json = await api<{ items: RawPin[]; bookmark?: string | null }>("/search/pins", { query: { query: q, bookmark } });
    return Response.json({ results: toImages(json.items), bookmark: json.bookmark ?? null });
  } catch (e) {
    return errorResponse(e);
  }
}
