import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { ImageAnalysis } from "../analysis";
import { AnalyserError, AnalysisSchema, SYSTEM, type MediaType } from "./shared";

/** Anthropic Claude. Reads ANTHROPIC_API_KEY. */
export async function analyseWithClaude(mediaType: MediaType, base64: string): Promise<ImageAnalysis> {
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
            { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
            { type: "text", text: "Analyse this reference photo." },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) {
      throw new AnalyserError("Couldn't analyse that image. Try another one.", 422);
    }
    return response.parsed_output;
  } catch (e) {
    if (e instanceof AnalyserError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new AnalyserError("Image analysis isn't set up yet", 503);
    if (e instanceof Anthropic.RateLimitError) throw new AnalyserError("Too many requests. Try again in a moment.", 429);
    if (e instanceof Anthropic.APIError) throw new AnalyserError(`Analysis failed (${e.status})`, 502);
    throw new AnalyserError("Analysis failed", 500);
  }
}
