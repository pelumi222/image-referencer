import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { ImageAnalysis } from "../analysis";
import { AnalyserError, AnalysisSchema, SYSTEM, type MediaType } from "./shared";

/** Google Gemini (free tier available). Reads GEMINI_API_KEY. */
export const GEMINI_MODEL = "gemini-3.8-flash";

// JSON Schema for Gemini's structured output (without the $schema header, which it doesn't need)
const { $schema: _unused, ...RESPONSE_SCHEMA } = z.toJSONSchema(AnalysisSchema);
void _unused;

export async function analyseWithGemini(mediaType: MediaType, base64: string): Promise<ImageAnalysis> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  let text: string | undefined;
  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        {
          role: "user",
          parts: [{ inlineData: { mimeType: mediaType, data: base64 } }, { text: "Analyse this reference photo." }],
        },
      ],
      config: {
        systemInstruction: SYSTEM,
        responseMimeType: "application/json",
        responseJsonSchema: RESPONSE_SCHEMA,
      },
    });
    text = response.text;
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 400 || status === 401 || status === 403) throw new AnalyserError("Image analysis isn't set up yet", 503);
    if (status === 429) throw new AnalyserError("Too many requests. Try again in a moment.", 429);
    throw new AnalyserError(`Analysis failed${status ? ` (${status})` : ""}`, 502);
  }
  const parsed = AnalysisSchema.safeParse(text ? JSON.parse(text) : null);
  if (!parsed.success) throw new AnalyserError("Couldn't analyse that image. Try another one.", 422);
  return parsed.data;
}
