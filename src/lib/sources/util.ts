/** Shared helpers for the image sources. */

export const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const TIMEOUT_MS = 9000;

async function get(url: string | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has("User-Agent")) headers.set("User-Agent", BROWSER_UA);
  if (!headers.has("Accept-Language")) headers.set("Accept-Language", "en-US,en;q=0.9");
  const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "follow" });
  if (!res.ok) throw new Error(`${new URL(String(url)).hostname} returned ${res.status}`);
  return res;
}

export async function getJson<T>(url: string | URL, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  return (await get(url, { ...init, headers })).json() as Promise<T>;
}

export async function getHtml(url: string | URL, init: RequestInit = {}): Promise<string> {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) headers.set("Accept", "text/html,application/xhtml+xml,*/*;q=0.8");
  return (await get(url, { ...init, headers })).text();
}

/** Run an async function over items with limited parallelism, dropping failures. */
export async function mapSettled<T, R>(items: T[], fn: (item: T) => Promise<R | null>, concurrency = 8): Promise<R[]> {
  const out: (R | null)[] = new Array(items.length).fill(null);
  let next = 0;
  let firstError: unknown = null;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        try {
          out[i] = await fn(items[i]);
        } catch (e) {
          out[i] = null;
          firstError ??= e;
        }
      }
    }),
  );
  // If every item failed, surface the reason instead of returning nothing
  if (items.length && firstError && out.every((r) => r == null)) throw firstError;
  return out.filter((r): r is R => r != null);
}

const FASHION_WORDS =
  /fashion|outfit|style|wear|look|dress|runway|couture|garment|cloth|coat|jacket|gown|suit|skirt|trouser|shoe|hat|bag|knit|denim|silk|lace|vintage|editorial|model/i;

/** Adds "fashion" to a query unless it already talks about clothes. */
export function fashionQuery(q: string): string {
  return FASHION_WORDS.test(q) ? q : `${q} fashion`;
}

/** Queries the feed adds for variety ("x outfit", "x street style"); museums only know the core words. */
export function coreQuery(q: string): string {
  return q.replace(/\b(outfit|street style|editorial|details|look|aesthetic)\b/gi, "").replace(/\s+/g, " ").trim() || q;
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

export function words(q: string): string[] {
  return q
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1);
}

/** Simple in-memory cache for scraped pages (lives as long as the server instance). */
const memo = new Map<string, { at: number; value: unknown }>();
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await fn();
  memo.set(key, { at: Date.now(), value });
  if (memo.size > 500) memo.delete(memo.keys().next().value as string);
  return value;
}

export const PAGE_SIZE = 12;
