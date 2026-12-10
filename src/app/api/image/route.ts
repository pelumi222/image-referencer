import type { NextRequest } from "next/server";

const MAX_BYTES = 15 * 1024 * 1024;

/**
 * Fetches a remote image server-side so the browser can draw it on a canvas
 * (for colour extraction and PNG export) without CORS problems.
 */
export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("url");
  let url: URL;
  try {
    url = new URL(raw ?? "");
  } catch {
    return new Response("Invalid URL", { status: 400 });
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return new Response("Only http(s) URLs are supported", { status: 400 });
  }
  const host = url.hostname;
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(host) ||
    host.startsWith("[")
  ) {
    return new Response("That address is not allowed", { status: 400 });
  }

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (FashionReferencer image fetcher)" },
      redirect: "follow",
    });
  } catch {
    return new Response("Could not reach that URL", { status: 502 });
  }
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) {
    return new Response("That link is not an image", { status: 415 });
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) {
    return new Response("Image is too large", { status: 413 });
  }
  const headers: Record<string, string> = { "Content-Type": type, "Cache-Control": "private, max-age=3600" };
  const download = request.nextUrl.searchParams.get("download");
  if (download) {
    const ext = type.split("/")[1]?.split(";")[0] || "jpg";
    const name = download.replace(/[^\w-]+/g, "-").slice(0, 60) || "photo";
    headers["Content-Disposition"] = `attachment; filename="${name}.${ext}"`;
  }
  return new Response(buf, { headers });
}
