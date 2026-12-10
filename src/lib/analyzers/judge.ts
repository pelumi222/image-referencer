import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

/**
 * The visual judge: Gemini looks at each candidate image next to the reference (or the keyword brief)
 * and scores how well it matches on clothes, pose, composition, light and mood.
 * Low scorers are dropped, so the feed shows fewer, better images.
 */

const MODELS = ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];

const JudgeSchema = z.object({
  scores: z
    .array(
      z.object({
        index: z.number().int().describe("The candidate's number, as given before its image"),
        kind: z
          .enum(["person wearing clothes", "garment on mannequin or flat", "accessory only", "product or packaging", "portrait or face only", "artwork or other"])
          .describe("What the candidate image mainly shows"),
        score: z
          .number()
          .int()
          .describe("0 to 10: how well it matches the reference's clothes, pose, composition, light and mood together"),
      }),
    )
    .describe("One entry per candidate, in order"),
});

const { $schema: _unused, ...SCHEMA } = z.toJSONSchema(JudgeSchema);
void _unused;

const SYSTEM = `You are a strict fashion photo editor picking images for a mood board.
You get a reference (a photo, or a written brief) and numbered candidate images.
Score each candidate from 0 to 10 for how well it would sit on the same mood board as the reference:
the same kind of clothes (shape, drape, fabric, colour), a similar pose and body language, similar composition and framing,
similar light and colour palette, and the same mood. A great match on several of these scores 8 to 10.
A fashion image that shares only one weak trait scores 3 or less.
Accessories alone, perfume, packaging, products, logos, text and screenshots score 0 to 2 unless the reference itself is about them.
Visible watermarks or logos across the image: subtract 3. Old or historical photos only match a historical reference.
Be strict: most candidates from a broad web search should score below 6.`;

export type Candidate = { mimeType: string; data: string };
export type Verdict = { score: number; kind: string };

export async function judgeWithGemini(
  reference: { mimeType: string; data: string } | null,
  brief: string,
  candidates: Candidate[],
): Promise<Verdict[]> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  const parts: ({ text: string } | { inlineData: { mimeType: string; data: string } })[] = [];
  if (reference) parts.push({ text: "REFERENCE:" }, { inlineData: reference });
  parts.push({ text: `BRIEF: ${brief}` });
  candidates.forEach((c, i) => parts.push({ text: `CANDIDATE ${i}:` }, { inlineData: c }));
  parts.push({ text: `Score all ${candidates.length} candidates.` });

  let lastError: unknown;
  for (const model of MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: { systemInstruction: SYSTEM, responseMimeType: "application/json", responseJsonSchema: SCHEMA },
      });
      const parsed = JudgeSchema.safeParse(JSON.parse(response.text ?? "null"));
      if (!parsed.success) throw new Error("Unreadable scores");
      const out: Verdict[] = candidates.map(() => ({ score: 0, kind: "unknown" }));
      for (const s of parsed.data.scores) if (out[s.index]) out[s.index] = { score: s.score, kind: s.kind };
      return out;
    } catch (e) {
      lastError = e;
      const status = (e as { status?: number }).status;
      console.error(`Judge ${model} failed`, status, e instanceof Error ? e.message.slice(0, 200) : e);
      if (status === 401 || status === 403) break;
    }
  }
  throw lastError;
}
