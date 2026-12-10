import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";

const AnalysisSchema = z.object({
  mood: z.string().describe("One short sentence describing the overall fashion mood"),
  queries: z
    .array(z.string())
    .describe("6 to 8 distinct, short image-search queries (2-5 words each) that would find photos in this same mood"),
  styleTags: z.array(z.string()).describe("3 to 6 lowercase style tags, e.g. streetwear, y2k, minimalist"),
  colorTags: z.array(z.string()).describe("2 to 4 lowercase colour names that dominate the look"),
});

const SYSTEM = `You are a fashion stylist helping someone build a mood board.
Look at the reference image and describe its fashion mood: silhouettes, garments, fabrics, colours, styling, setting and era.
Then write search queries that would find many other photos with the same mood on a stock photo site.
Vary the queries: some about the garments, some about the styling or aesthetic, some about colour and texture, some about setting.
Use plain words a stock photo site understands. Do not use brand names or people's names.`;

const MEDIA_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type MediaType = (typeof MEDIA_TYPES)[number];

/**
 * Turns an uploaded reference image into a mood description and search queries.
 * Needs ANTHROPIC_API_KEY (or an `ant auth login` profile) on the server.
 */
export async function POST(request: Request) {
  const { image } = (await request.json()) as { image?: string };
  const match = image?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (!match || !MEDIA_TYPES.includes(match[1] as MediaType)) {
    return Response.json({ error: "Send the image as a JPEG, PNG, GIF or WebP data URL" }, { status: 400 });
  }

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "low", format: betaZodOutputFormat(AnalysisSchema) },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: match[1] as MediaType, data: match[2] } },
            { type: "text", text: "Analyse this reference image for my mood board." },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) {
      return Response.json({ error: "Couldn't analyse that image. Try another one." }, { status: 422 });
    }
    return Response.json(response.parsed_output);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) {
      return Response.json({ error: "Image search isn't set up: add ANTHROPIC_API_KEY to .env.local" }, { status: 503 });
    }
    if (e instanceof Anthropic.RateLimitError) {
      return Response.json({ error: "Too many requests. Try again in a moment." }, { status: 429 });
    }
    if (e instanceof Anthropic.APIError) {
      return Response.json({ error: `Analysis failed (${e.status})` }, { status: 502 });
    }
    const msg = e instanceof Error ? e.message : "";
    if (/api key|credentials|authentication/i.test(msg)) {
      return Response.json({ error: "Image search isn't set up: add ANTHROPIC_API_KEY to .env.local" }, { status: 503 });
    }
    return Response.json({ error: "Analysis failed" }, { status: 500 });
  }
}
