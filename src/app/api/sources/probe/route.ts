import type { NextRequest } from "next/server";
import { BROWSER_UA } from "@/lib/sources/util";

/**
 * Preview-only helper for building scrapers: fetches one of a fixed list of fashion sites
 * from the server and returns a slice of the HTML. Disabled in production.
 */
const SITES: Record<string, string> = {
  vogue: "https://www.vogue.com/fashion-shows/designer/prada",
  voguesearch: "https://www.vogue.com/search?q=prada&format=runway",
  voguelatest: "https://www.vogue.com/fashion-shows/latest-shows",
  tagwalk: "https://www.tag-walk.com/en/search/looks?q=red",
  tagwalkhome: "https://www.tag-walk.com/en/",
  vogueshow: "https://www.vogue.com/fashion-shows/fall-2026-ready-to-wear/prada",
  tagwalklook: "https://www.tag-walk.com/en/look/search?type=woman",
  tagwalkdesigner: "https://www.tag-walk.com/en/look/search?designer=prada&type=woman",
  tagwalktag: "https://www.tag-walk.com/en/look/search?tag=red&type=woman",
  lookbook: "https://lookbook.nu/search?q=denim",
  lookbookhome: "https://lookbook.nu/",
  gac: "https://artsandculture.google.com/search/asset?q=evening%20dress",
  sparc: "https://sparcdigital.fitnyc.edu/search?search_api_fulltext=dress",
};

export async function GET(request: NextRequest) {
  if (process.env.VERCEL_ENV === "production") return new Response("Not available", { status: 404 });
  const site = request.nextUrl.searchParams.get("site") ?? "";
  const url = SITES[site];
  if (!url) return new Response(`Unknown site. Try: ${Object.keys(SITES).join(", ")}`, { status: 400 });
  const from = Number(request.nextUrl.searchParams.get("from")) || 0;
  const find = request.nextUrl.searchParams.get("find");
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": BROWSER_UA, Accept: "text/html,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9" },
      signal: AbortSignal.timeout(15000),
    });
    const html = await res.text();
    const at = find ? Math.max(0, html.indexOf(find) - 1500) : from;
    return new Response(`status ${res.status} final ${res.url} length ${html.length}\n\n${html.slice(at, at + 6000)}`, {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  } catch (e) {
    return new Response(`fetch failed: ${e instanceof Error ? e.message : e}`, { status: 502 });
  }
}
