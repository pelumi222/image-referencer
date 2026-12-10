import { cookies } from "next/headers";
import { api, getUsername, NotConnectedError, pinterestConfig } from "@/lib/pinterest";

export type PinterestStatus = {
  configured: boolean;
  connected: boolean;
  username?: string;
  /** Whether searching all of Pinterest (partner beta) is switched on */
  publicSearch: boolean;
};

export async function GET() {
  await cookies(); // per-user: never cache this response
  const config = pinterestConfig();
  const status: PinterestStatus = { configured: config.configured, connected: false, publicSearch: config.partnerSearch };
  if (!config.configured) return Response.json(status);
  try {
    // A cheap call that also refreshes the token if needed
    const me = await api<{ username?: string }>("/user_account");
    return Response.json({ ...status, connected: true, username: me.username ?? (await getUsername()) });
  } catch (e) {
    if (e instanceof NotConnectedError) return Response.json(status);
    // Pinterest is down or rate limiting: assume still connected
    return Response.json({ ...status, connected: true, username: await getUsername() });
  }
}
