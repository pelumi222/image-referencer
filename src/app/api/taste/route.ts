import { loadModel, saveTaste, tasteDbEnabled } from "@/lib/tasteStore";
import type { SearchRecord, Signal } from "@/lib/taste";

/*
 * The taste memory.
 * GET  → { enabled, model? }: the shared taste model learned from every recorded signal
 * POST { searches?: SearchRecord[], signals?: Signal[] } → records them
 * enabled is false until a database is connected (DATABASE_URL); the app then learns per device.
 */
export async function GET() {
  if (!tasteDbEnabled()) return Response.json({ enabled: false });
  try {
    return Response.json({ enabled: true, model: await loadModel() });
  } catch (e) {
    console.error("taste: load failed", e);
    return Response.json({ enabled: false, error: "Taste database unavailable" });
  }
}

export async function POST(request: Request) {
  if (!tasteDbEnabled()) return Response.json({ enabled: false });
  try {
    const body = (await request.json()) as { searches?: SearchRecord[]; signals?: Signal[] };
    await saveTaste(Array.isArray(body.searches) ? body.searches : [], Array.isArray(body.signals) ? body.signals : []);
    return Response.json({ enabled: true, ok: true });
  } catch (e) {
    console.error("taste: save failed", e);
    return Response.json({ enabled: true, ok: false }, { status: 500 });
  }
}
