import type { SearchImage } from "./search";

/**
 * Google Images and Google Lens results, fetched through SerpApi
 * (Google's own image search API is closed to new customers).
 * Everything here is off unless SERPAPI_KEY is set.
 */

const API = "https://serpapi.com/search.json";

export const googleEnabled = () => Boolean(process.env.SERPAPI_KEY);

/** Results from Google are typed like other search results, with source "google". */
export type GoogleImage = Omit<SearchImage, "source"> & { source: "google" };

const FASHION_WORDS = /fashion|outfit|style|wear|look|runway|editorial|street/i;
export const fashionQuery = (q: string) => (FASHION_WORDS.test(q) ? q : `${q} fashion`);

type ImagesResult = {
  position: number;
  thumbnail: string;
  original: string;
  original_width?: number;
  original_height?: number;
  title?: string;
  link?: string;
  source?: string;
};

export async function googleImages(q: string, page: number) {
  const url = new URL(API);
  url.searchParams.set("engine", "google_images");
  // The whole web, not just fashion sites: the query itself comes from the user or the fashion analysis
  url.searchParams.set("q", q);
  url.searchParams.set("ijn", String(page - 1));
  url.searchParams.set("safe", "active");
  url.searchParams.set("api_key", process.env.SERPAPI_KEY!);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Google Images returned ${res.status}`);
  const json = (await res.json()) as { images_results?: ImagesResult[]; error?: string };
  if (json.error && !json.images_results) throw new Error(json.error);
  const results = (json.images_results ?? []).map(
    (r): GoogleImage => ({
      id: `g-${r.original}`,
      thumb: r.thumbnail,
      full: r.original,
      width: r.original_width || 600,
      height: r.original_height || 800,
      alt: r.title || q,
      credit: `${r.source ?? "Web"} via Google Images`,
      link: r.link || r.original,
      source: "google",
    }),
  );
  return results;
}

type LensMatch = {
  title?: string;
  link?: string;
  source?: string;
  thumbnail: string;
  image?: string;
  image_width?: number;
  image_height?: number;
};

/** Upload an image (max 500 KB) to SerpApi so Google Lens can search it. */
export async function uploadForLens(image: Blob) {
  const form = new FormData();
  form.append("image", image, "reference.jpg");
  form.append("api_key", process.env.SERPAPI_KEY!);
  const res = await fetch("https://serpapi.com/image", { method: "POST", body: form });
  if (!res.ok) throw new Error(`Image upload returned ${res.status}`);
  const json = (await res.json()) as { image_id?: string };
  if (!json.image_id) throw new Error("Image upload failed");
  return json.image_id;
}

export async function googleLens(target: { url: string } | { imageId: string }) {
  const url = new URL(API);
  url.searchParams.set("engine", "google_lens");
  url.searchParams.set("type", "visual_matches");
  if ("url" in target) url.searchParams.set("url", target.url);
  else url.searchParams.set("image_id", target.imageId);
  url.searchParams.set("api_key", process.env.SERPAPI_KEY!);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Google Lens returned ${res.status}`);
  const json = (await res.json()) as { visual_matches?: LensMatch[]; error?: string };
  if (json.error && !json.visual_matches) throw new Error(json.error);
  return (json.visual_matches ?? []).map(
    (m): GoogleImage => ({
      id: `gl-${m.image ?? m.thumbnail}`,
      thumb: m.thumbnail,
      full: m.image ?? m.thumbnail,
      width: m.image_width || 600,
      height: m.image_height || 800,
      alt: m.title || "Visual match",
      credit: `${m.source ?? "Web"} via Google Lens`,
      link: m.link || m.image || m.thumbnail,
      source: "google",
    }),
  );
}
