import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { ImageAnalysis } from "@/lib/analysis";

/*
 * Reference photo analysis. This route is the only place that knows which analyser is used,
 * so it can be swapped for Image Referencer's own model later without touching the app.
 */

const short = (what: string) => z.string().describe(`${what}. A few plain words.`);

const AnalysisSchema = z.object({
  garments: z
    .array(
      z.object({
        item: short("The garment or accessory, e.g. 'cropped boxy blazer'"),
        silhouette: short("Its cut and shape, e.g. 'oversized, dropped shoulders'"),
        fabric: short("Material and texture, e.g. 'brushed wool', 'liquid satin'"),
        colour: short("Its colour, precisely, e.g. 'oatmeal', 'oxblood'"),
        details: short("Notable details, e.g. 'raw hem, tonal buttons'"),
      }),
    )
    .describe("Every visible garment and accessory, most prominent first"),
  composition: z.object({
    framing: short("Shot type and crop, e.g. 'full body, centred', 'tight crop at waist'"),
    angle: short("Camera angle, e.g. 'low angle', 'eye level, straight on'"),
    background: short("Setting or backdrop, e.g. 'seamless grey studio', 'concrete street'"),
    summary: z.string().describe("One sentence on how the photo is composed"),
  }),
  pose: z.object({
    body: short("What the body is doing, e.g. 'mid-stride, arms loose'"),
    gaze: short("Where the model looks, e.g. 'away from camera, downward'"),
    energy: short("Energy of the pose, e.g. 'relaxed', 'sharp and angular'"),
    summary: z.string().describe("One sentence describing the pose"),
  }),
  mood: z.object({
    lighting: short("Light quality, e.g. 'soft overcast daylight', 'hard flash'"),
    colourGrade: short("Overall colour treatment, e.g. 'desaturated cool greys', 'warm film tones'"),
    atmosphere: short("Atmosphere, e.g. 'quiet, misty', 'gritty urban'"),
    feeling: short("Emotional feeling, e.g. 'melancholic', 'confident'"),
    summary: z.string().describe("One sentence on the overall mood"),
  }),
  queries: z
    .array(z.string())
    .describe(
      "8 distinct image-search queries, 3 to 6 words each, built from the analysis: " +
        "3 from the key garments (silhouette + fabric + colour), 2 combining the pose with the clothes, " +
        "1 from the composition, 2 from the mood (lighting, colour grade, atmosphere). Most important first.",
    ),
  styleTags: z.array(z.string()).describe("3 to 6 lowercase style tags, e.g. streetwear, y2k, minimalist"),
  colorTags: z.array(z.string()).describe("2 to 4 lowercase colour names that dominate the look"),
});

const SYSTEM = `You are a fashion editor analysing a reference photo for a mood board.
Work in this order:
1. The clothes: every visible garment and accessory, with silhouette, fabric, colour and details.
2. The composition: framing, crop, camera angle and background.
3. The model's pose: body position, gaze and energy.
4. The mood: lighting, colour grade, atmosphere and feeling.
Then write image-search queries from that analysis that would find fashion photos matching the same clothes, pose, composition and mood.
Use plain words a fashion image search understands. Never use brand names or people's names. Describe only what you can see.`;

const MEDIA_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type MediaType = (typeof MEDIA_TYPES)[number];

export async function POST(request: Request) {
  const { image } = (await request.json()) as { image?: string };
  const match = image?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (!match || !MEDIA_TYPES.includes(match[1] as MediaType)) {
    return Response.json({ error: "Send the image as a JPEG, PNG, GIF or WebP data URL" }, { status: 400 });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: "Image analysis isn't set up yet" }, { status: 503 });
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
            { type: "text", text: "Analyse this reference photo." },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) {
      return Response.json({ error: "Couldn't analyse that image. Try another one." }, { status: 422 });
    }
    const analysis: ImageAnalysis = response.parsed_output;
    return Response.json(analysis);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) {
      return Response.json({ error: "Image analysis isn't set up yet" }, { status: 503 });
    }
    if (e instanceof Anthropic.RateLimitError) {
      return Response.json({ error: "Too many requests. Try again in a moment." }, { status: 429 });
    }
    if (e instanceof Anthropic.APIError) {
      return Response.json({ error: `Analysis failed (${e.status})` }, { status: 502 });
    }
    return Response.json({ error: "Analysis failed" }, { status: 500 });
  }
}
