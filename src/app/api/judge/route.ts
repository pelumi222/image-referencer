import { judgeWithGemini, type Candidate } from "@/lib/analyzers/judge";

/*
 * Score search results against the reference image (or keyword brief), visually.
 * POST { reference?: dataURL, brief: string, candidates: { id, url }[] (max 16) }
 * → { scores: { [id]: { score, kind } } }. Images that can't be fetched score 0.
 */
const MAX = 16;
const MAX_BYTES = 1_500_000;

async function fetchImage(url: string): Promise<Candidate | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(6000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; ImageReferencer/1.0)", Accept: "image/*" },
    });
    const type = (res.headers.get("content-type") ?? "").split(";")[0];
    if (!res.ok || !/^image\/(jpeg|png|webp|gif)$/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES || buf.length < 2000) return null;
    return { mimeType: type, data: buf.toString("base64") };
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (!process.env.GEMINI_API_KEY) return Response.json({ error: "Judging isn't set up" }, { status: 503 });
  const body = (await request.json()) as { reference?: string; brief?: string; candidates?: { id: string; url: string }[] };
  const candidates = (body.candidates ?? []).slice(0, MAX);
  if (!candidates.length) return Response.json({ scores: {} });
  const m = body.reference?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  const reference = m ? { mimeType: m[1], data: m[2] } : null;

  const images = await Promise.all(candidates.map((c) => fetchImage(c.url)));
  const ok = candidates.map((c, i) => ({ c, img: images[i] })).filter((x) => x.img);
  const scores: Record<string, { score: number; kind: string }> = {};
  for (const c of candidates) scores[c.id] = { score: 0, kind: "unreachable" };
  if (ok.length) {
    try {
      const verdicts = await judgeWithGemini(reference, body.brief ?? "", ok.map((x) => x.img!));
      ok.forEach((x, i) => (scores[x.c.id] = verdicts[i]));
    } catch (e) {
      const status = (e as { status?: number }).status;
      return Response.json({ error: "Judging failed" }, { status: status === 429 ? 429 : 502 });
    }
  }
  return Response.json({ scores });
}
