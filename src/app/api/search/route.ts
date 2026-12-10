import type { NextRequest } from "next/server";
import type { SearchImage, SearchResponse } from "@/lib/search";
import { readySources } from "@/lib/sources";
import type { SourceDef } from "@/lib/sources/types";

const SOURCE_TIMEOUT_MS = 10000;

const FILLER = new Set(["outfit", "outfits", "style", "street", "editorial", "details", "look", "looks", "aesthetic", "the", "and", "with", "in", "of", "a"]);

/**
 * Museums don't know mood words ("90s minimalism"), so when the full query finds nothing
 * a source is retried with its single words, longest first, with decades spelled out.
 */
function queryChain(q: string): string[] {
  const ws = q
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !FILLER.has(w))
    .map((w) => (/^[2-9]0s$/.test(w) ? `19${w}` : w));
  const chain = [q];
  if (ws.length > 1 || (ws[0] && ws[0] !== q.toLowerCase())) chain.push(...[...ws].sort((a, b) => b.length - a.length));
  return [...new Set(chain)].slice(0, 3);
}

async function searchWithFallback(search: (q: string, page: number) => ReturnType<SourceDef["search"]>, q: string, page: number) {
  let last: Awaited<ReturnType<SourceDef["search"]>> = { results: [], hasMore: false };
  for (const attempt of queryChain(q)) {
    last = await search(attempt, page);
    if (last.results.length || last.hasMore) return last;
  }
  return last;
}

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
          searchWithFallback(s.search, q, page),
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
