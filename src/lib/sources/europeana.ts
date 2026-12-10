import type { SearchImage } from "@/lib/search";
import type { SourceDef } from "./types";
import { PAGE_SIZE, coreQuery, getJson } from "./util";

/**
 * Europeana's public demo key works without sign-up but is rate limited;
 * set EUROPEANA_API_KEY in Vercel for a proper one (free).
 */
const key = () => process.env.EUROPEANA_API_KEY || "api2demo";

type EuropeanaItem = {
  id: string;
  title?: string[];
  dataProvider?: string[];
  edmPreview?: string[];
  edmIsShownBy?: string[];
  guid?: string;
  year?: string[];
  rights?: string[];
};

async function searchEuropeana(q: string, page: number, sourceId: string, providers?: string[]) {
  const url = new URL("https://api.europeana.eu/record/v2/search.json");
  url.searchParams.set("wskey", key());
  url.searchParams.set("query", coreQuery(q));
  url.searchParams.set("theme", "fashion");
  url.searchParams.set("media", "true");
  url.searchParams.append("qf", "TYPE:IMAGE");
  if (providers?.length) url.searchParams.append("qf", `DATA_PROVIDER:(${providers.map((p) => `"${p}"`).join(" OR ")})`);
  url.searchParams.set("rows", String(PAGE_SIZE));
  url.searchParams.set("start", String((page - 1) * PAGE_SIZE + 1));
  url.searchParams.set("profile", "minimal");
  const json = await getJson<{ totalResults: number; items?: EuropeanaItem[]; error?: string }>(url);
  if (json.error) throw new Error(`Europeana: ${json.error}`);
  const results: SearchImage[] = [];
  for (const it of json.items ?? []) {
    const thumb = it.edmPreview?.[0];
    if (!thumb) continue;
    const title = it.title?.[0] ?? "Europeana Fashion";
    results.push({
      id: `${sourceId}-${it.id}`,
      thumb,
      full: it.edmIsShownBy?.[0] || thumb,
      width: 600,
      height: 800,
      alt: title,
      credit: `${title} (${it.dataProvider?.[0] ?? "Europeana"}, via Europeana)`,
      link: it.guid || `https://www.europeana.eu/item${it.id}`,
      licence: it.rights?.[0],
      source: sourceId,
    });
  }
  // Europeana only pages through the first 1,000 results with start=
  return { hasMore: page * PAGE_SIZE < Math.min(json.totalResults, 1000), results };
}

export const europeana: SourceDef = {
  id: "europeana",
  name: "Europeana Fashion",
  kind: "api",
  description: "1M+ images from fashion museums, brand archives and runway photographers",
  search: (q, page) => searchEuropeana(q, page, "europeana"),
};

export const momuArtsDeco: SourceDef = {
  id: "momu",
  name: "MoMu Antwerp and Les Arts Décoratifs",
  kind: "scrape",
  description: "Belgian and French fashion collections (pulled through Europeana)",
  search: (q, page) => searchEuropeana(q, page, "momu", ["Fashion Museum of Antwerp", "Museum of Decorative Arts"]),
};

export const galliera: SourceDef = {
  id: "galliera",
  name: "Palais Galliera",
  kind: "scrape",
  description: "Paris fashion museum (pulled through Europeana)",
  search: (q, page) => searchEuropeana(q, page, "galliera", ["Palais Galliera - Musée de la Mode de la Ville de Paris"]),
};
