import { googleEnabled } from "@/lib/google";

export async function GET() {
  return Response.json({ enabled: googleEnabled() });
}
