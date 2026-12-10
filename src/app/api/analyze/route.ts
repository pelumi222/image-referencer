import { analyseWithClaude } from "@/lib/analyzers/claude";
import { analyseWithGemini } from "@/lib/analyzers/gemini";
import { AnalyserError, MEDIA_TYPES, type MediaType } from "@/lib/analyzers/shared";

/*
 * Reference photo analysis: clothes, composition, pose and mood.
 * The analyser is picked here, so it can be swapped (e.g. for Image Referencer's own model)
 * without touching the rest of the app. Gemini is used when GEMINI_API_KEY is set, else Claude.
 */
export async function POST(request: Request) {
  const { image } = (await request.json()) as { image?: string };
  const match = image?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (!match || !MEDIA_TYPES.includes(match[1] as MediaType)) {
    return Response.json({ error: "Send the image as a JPEG, PNG, GIF or WebP data URL" }, { status: 400 });
  }
  const [mediaType, data] = [match[1] as MediaType, match[2]];

  const analyse = process.env.GEMINI_API_KEY
    ? analyseWithGemini
    : process.env.ANTHROPIC_API_KEY
      ? analyseWithClaude
      : null;
  if (!analyse) return Response.json({ error: "Image analysis isn't set up yet" }, { status: 503 });

  try {
    return Response.json(await analyse(mediaType, data));
  } catch (e) {
    const err = e instanceof AnalyserError ? e : new AnalyserError("Analysis failed", 500);
    return Response.json({ error: err.message }, { status: err.status });
  }
}
