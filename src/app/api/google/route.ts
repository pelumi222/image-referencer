import type { NextRequest } from "next/server";
import { googleEnabled, googleImages } from "@/lib/google";

/** Keyword search on Google Images. Pages are ~100 images each; we stop after 3 to save searches. */
const MAX_PAGES = 3;

export async function GET(request: NextRequest) {
  if (!googleEnabled()) return Response.json({ error: "Google search isn't set up" }, { status: 503 });
  const q = request.nextUrl.searchParams.get("q")?.trim();
  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page")) || 1);
  if (!q) return Response.json({ error: "Missing query" }, { status: 400 });
  try {
    const results = await googleImages(q, page);
    return Response.json({ source: "google", results, hasMore: results.length > 0 && page < MAX_PAGES });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Google search failed" }, { status: 502 });
  }
}
