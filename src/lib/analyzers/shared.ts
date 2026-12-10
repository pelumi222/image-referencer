import { z } from "zod";

/** The analysis schema and instructions, shared by every analyser. */

const short = (what: string) => z.string().describe(`${what}. A few plain words.`);

export const AnalysisSchema = z.object({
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
  designers: z
    .array(
      z.object({
        name: z.string().describe("Designer or fashion house name as Vogue Runway lists it, e.g. 'Rick Owens', 'The Row'"),
        reason: z.string().describe("Why this look matches their work, in under 12 words"),
      }),
    )
    .describe("1 to 3 designers whose collections this look most resembles, best match first"),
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

export const SYSTEM = `You are a fashion editor analysing a reference photo for a mood board.
Work in this order:
1. The clothes: every visible garment and accessory, with silhouette, fabric, colour and details.
2. The composition: framing, crop, camera angle and background.
3. The model's pose: body position, gaze and energy.
4. The mood: lighting, colour grade, atmosphere and feeling.
5. Designer match: name 1 to 3 designers or fashion houses whose runway collections this look most resembles, based on the clothes and mood. This is a style comparison, not a claim about who made the garments.
Then write image-search queries from that analysis that would find fashion photos matching the same clothes, pose, composition and mood.
In the queries use plain descriptive words a fashion image search understands, with no brand names. Never name or identify the person in the photo. Describe only what you can see.`;

export const MEDIA_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

/** An analyser reads one image and returns the structured analysis, or throws AnalyserError. */
export class AnalyserError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
