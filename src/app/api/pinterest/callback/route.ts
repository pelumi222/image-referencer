import type { NextRequest } from "next/server";
import { completeLogin, takeStateCookie } from "@/lib/pinterest";

/** Step 2 of sign-in: Pinterest sends the user back here with a one-time code. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const back = (status: string) => Response.redirect(new URL(`/?pinterest=${status}`, request.url));

  const expected = await takeStateCookie();
  if (!expected || params.get("state") !== expected) return back("error");
  if (params.get("error")) return back("denied");
  const code = params.get("code");
  if (!code) return back("error");

  try {
    await completeLogin(code, request.nextUrl.origin);
    return back("connected");
  } catch {
    return back("error");
  }
}
