import type { SearchImage } from "@/lib/search";

export type SourceKind = "api" | "scrape";

export type SourcePage = { results: SearchImage[]; hasMore: boolean };

export type SourceDef = {
  /** Short stable id, used in URLs and the DISABLED_SOURCES setting */
  id: string;
  name: string;
  kind: SourceKind;
  /** One line shown in the Sources panel */
  description: string;
  /** Environment variables (Vercel settings) the source needs before it can run */
  envKeys?: string[];
  /** Set when the source can't run yet for a reason other than a missing key */
  blocked?: string;
  /** Search one page (page numbers start at 1) */
  search(q: string, page: number): Promise<SourcePage>;
};
