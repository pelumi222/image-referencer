import { z } from "zod";

/** The analysis schema and instructions, shared by every analyser. */

const short = (what: string) => z.string().describe(`${what}. A few plain words.`);
const crit = (n: number, what: string) =>
  z.array(z.string()).describe(`Exactly ${n} distinct search criteria about ${what}. 1 to 4 plain words each.`);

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
  criteria: z
    .object({
      clothes: crit(10, "garments, cuts, fabrics, textures, colours and details, e.g. 'draped linen sheet', 'turban wrap'"),
      pose: crit(8, "body position, limbs, gaze and energy, e.g. 'slumped reclining pose', 'head tilted back'"),
      composition: crit(10, "framing, crop, angle, background, negative space and props, e.g. 'strong negative space', 'tight crop at chest'"),
      light: crit(6, "light quality, direction and colour palette, e.g. 'chiaroscuro', 'muted earth palette'"),
      mood: crit(6, "emotional tone and atmosphere, e.g. 'melancholic', 'hushed stillness'"),
    })
    .describe("40 search criteria in total: exactly 10 clothes, 8 pose, 10 composition, 6 light and colour, 6 mood"),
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
      "12 distinct image-search queries, 3 to 6 words each, each combining 2 or 3 of the 40 criteria across groups " +
        "(e.g. 'draped linen editorial chiaroscuro'): 4 led by the clothes, 3 combining pose with clothes, " +
        "2 from the composition, 3 from light and mood. Most important first.",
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
5. 40 search criteria, each 1 to 4 plain words that an image search understands: 10 about the clothes, 8 about the pose and body, 10 about the composition, 6 about light and colour, 6 about the mood. Make each one specific and distinct.
6. Designer match: name 1 to 3 designers or fashion houses whose runway collections this look most resembles, based on the clothes and mood. This is a style comparison, not a claim about who made the garments.
Then write image-search queries that combine criteria from different groups that would find fashion photos matching the same clothes, pose, composition and mood.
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
