import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { authorizeUrl, pinterestConfig, setStateCookie } from "@/lib/pinterest";

/** Step 1 of sign-in: send the user to pinterest.com to approve the app. */
export async function GET(request: NextRequest) {
  if (!pinterestConfig().configured) {
    return Response.redirect(new URL("/?pinterest=not-configured", request.url));
  }
  const state = randomBytes(16).toString("hex");
  await setStateCookie(state);
  return Response.redirect(authorizeUrl(request.nextUrl.origin, state));
}
