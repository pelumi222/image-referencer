import { clearSession } from "@/lib/pinterest";

/** Forget the user's Pinterest tokens (they can also remove access on pinterest.com). */
export async function POST() {
  await clearSession();
  return Response.json({ ok: true });
}
