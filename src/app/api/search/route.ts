import type { NextRequest } from "next/server";
import type { SearchImage, SearchResponse } from "@/lib/search";
import { readySources } from "@/lib/sources";

const SOURCE_TIMEOUT_MS = 10000;

/**
 * Keyword search across every approved fashion source that's ready (has its keys and isn't switched off).
 * ?off=a,b leaves out sources the user switched off in the Sources panel; ?only=a,b searches just those.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const q = params.get("q")?.trim();
  const page = Math.max(1, Number(params.get("page")) || 1);
  if (!q) return Response.json({ error: "Missing query" }, { status: 400 });
  const off = new Set((params.get("off") ?? "").split(",").filter(Boolean));
  const only = new Set((params.get("only") ?? "").split(",").filter(Boolean));

  const sources = readySources().filter((s) => !off.has(s.id) && (!only.size || only.has(s.id)));
  if (!sources.length) return Response.json({ error: "All image sources are switched off" }, { status: 400 });

  const settled = await Promise.all(
    sources.map(async (s) => {
      try {
        const res = await Promise.race([
          s.search(q, page),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out")), SOURCE_TIMEOUT_MS)),
        ]);
        return { id: s.id, ...res, error: undefined as string | undefined };
      } catch (e) {
        return { id: s.id, results: [] as SearchImage[], hasMore: false, error: e instanceof Error ? e.message : "failed" };
      }
    }),
  );

  // Mix the sources so no single one dominates the feed
  const results: SearchImage[] = [];
  const seen = new Set<string>();
  const max = Math.max(0, ...settled.map((r) => r.results.length));
  for (let i = 0; i < max; i++)
    for (const r of settled) {
      const img = r.results[i];
      if (img && img.thumb && !seen.has(img.full)) {
        seen.add(img.full);
        results.push(img);
      }
    }

  const body: SearchResponse = {
    results,
    hasMore: settled.some((r) => r.hasMore),
    bySource: Object.fromEntries(settled.map((r) => [r.id, r.error ? `error: ${r.error}` : r.results.length])),
  };
  if (!results.length && settled.every((r) => r.error)) {
    return Response.json({ ...body, error: "Couldn't reach the image sources" }, { status: 502 });
  }
  return Response.json(body);
}
