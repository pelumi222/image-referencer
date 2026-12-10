import { googleEnabled, googleLens, uploadForLens } from "@/lib/google";

/**
 * Google Lens "visual matches" for a reference image.
 * Send either { url } for an image already on the web, or { image } as a JPEG/PNG/WebP data URL (max 500 KB).
 */
export async function POST(request: Request) {
  if (!googleEnabled()) return Response.json({ error: "Google search isn't set up" }, { status: 503 });
  const body = (await request.json()) as { url?: string; image?: string };
  try {
    let results;
    if (body.url && /^https?:\/\//.test(body.url)) {
      results = await googleLens({ url: body.url });
    } else {
      const match = body.image?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
      if (!match) return Response.json({ error: "Send an image URL or data URL" }, { status: 400 });
      const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
      if (bytes.byteLength > 500 * 1024) return Response.json({ error: "Image is too large" }, { status: 413 });
      const imageId = await uploadForLens(new Blob([bytes], { type: match[1] }));
      results = await googleLens({ imageId });
    }
    return Response.json({ source: "google", results, hasMore: false });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Google Lens failed" }, { status: 502 });
  }
}
