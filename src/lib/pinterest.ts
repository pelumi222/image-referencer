import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { SearchImage } from "@/lib/search";

/**
 * Official Pinterest API v5 integration.
 *
 * - Sign-in is OAuth 2.0 (the user approves our app on pinterest.com).
 * - There are no accounts in this app, so the user's Pinterest tokens live in an
 *   encrypted, httpOnly cookie in their own browser. Nothing is stored on a server.
 * - Access tokens are refreshed automatically before they expire.
 */

/** Overridable only so the flow can be tested against a local mock */
const API = process.env.PINTEREST_API_URL || "https://api.pinterest.com/v5";
const AUTHORIZE_URL = "https://www.pinterest.com/oauth/";
const SESSION_COOKIE = "pinterest_session";
/** Give up on a Pinterest request after this long rather than hang the route */
const TIMEOUT_MS = 15_000;
export const STATE_COOKIE = "pinterest_oauth_state";

/** Read-only: we never post to Pinterest through the API (saving uses Pinterest's own Save button). */
export const SCOPES = [
  "user_accounts:read",
  "boards:read",
  "boards:read_secret",
  "pins:read",
  "pins:read_secret",
];

export function pinterestConfig() {
  const appId = process.env.PINTEREST_APP_ID?.trim();
  const appSecret = process.env.PINTEREST_APP_SECRET?.trim();
  return {
    configured: Boolean(appId && appSecret),
    appId: appId ?? "",
    appSecret: appSecret ?? "",
    /** Public pin search (/search/partner/pins) is a closed Pinterest beta: off unless switched on. */
    partnerSearch: /^(1|true|on|yes)$/i.test(process.env.PINTEREST_PARTNER_SEARCH ?? ""),
    partnerCountry: (process.env.PINTEREST_PARTNER_COUNTRY || "US").toUpperCase(),
  };
}

export function redirectUri(origin: string) {
  return process.env.PINTEREST_REDIRECT_URI?.trim() || `${origin}/api/pinterest/callback`;
}

export function authorizeUrl(origin: string, state: string) {
  const { appId } = pinterestConfig();
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("client_id", appId);
  url.searchParams.set("redirect_uri", redirectUri(origin));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SCOPES.join(","));
  url.searchParams.set("state", state);
  return url.toString();
}

// ---------------------------------------------------------------------------
// Session cookie (AES-256-GCM)

type Session = {
  access: string;
  refresh?: string;
  /** ms timestamp when the access token expires */
  expiresAt: number;
  /** ms timestamp when the refresh token expires */
  refreshExpiresAt?: number;
  username?: string;
};

function key() {
  const { appSecret } = pinterestConfig();
  const secret = process.env.SESSION_SECRET || appSecret;
  if (!secret) throw new Error("Pinterest is not set up");
  return createHash("sha256").update(`image-referencer:pinterest:${secret}`).digest();
}

function seal(data: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

function unseal<T>(value: string): T | null {
  try {
    const buf = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    const text = Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

const cookieBase = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

async function readSession(): Promise<Session | null> {
  const raw = (await cookies()).get(SESSION_COOKIE)?.value;
  return raw ? unseal<Session>(raw) : null;
}

async function writeSession(s: Session) {
  const maxAgeMs = (s.refreshExpiresAt ?? s.expiresAt) - Date.now();
  (await cookies()).set(SESSION_COOKIE, seal(s), { ...cookieBase, maxAge: Math.max(60, Math.floor(maxAgeMs / 1000)) });
}

export async function clearSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function setStateCookie(state: string) {
  (await cookies()).set(STATE_COOKIE, state, { ...cookieBase, maxAge: 600 });
}

export async function takeStateCookie() {
  const store = await cookies();
  const value = store.get(STATE_COOKIE)?.value;
  store.delete(STATE_COOKIE);
  return value;
}

// ---------------------------------------------------------------------------
// Tokens

type TokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
};

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const { appId, appSecret } = pinterestConfig();
  const res = await fetch(`${API}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${appId}:${appSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new PinterestError(res.status, json?.message || "Pinterest sign-in failed");
  return json as TokenResponse;
}

function sessionFrom(t: TokenResponse, prev?: Session): Session {
  const now = Date.now();
  return {
    access: t.access_token,
    expiresAt: now + t.expires_in * 1000,
    refresh: t.refresh_token ?? prev?.refresh,
    refreshExpiresAt: t.refresh_token_expires_in ? now + t.refresh_token_expires_in * 1000 : prev?.refreshExpiresAt,
    username: prev?.username,
  };
}

/** Finish OAuth: swap the one-time code for tokens and store them in the cookie. */
export async function completeLogin(code: string, origin: string) {
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(origin) });
  const session = sessionFrom(t);
  try {
    const me = await api<{ username?: string }>("/user_account", {}, session);
    session.username = me.username;
  } catch {
    // Not fatal: we just won't show the username
  }
  await writeSession(session);
}

export class PinterestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export class NotConnectedError extends PinterestError {
  constructor() {
    super(401, "Connect your Pinterest account first");
  }
}

/** Returns a valid session, refreshing the access token if it is about to expire. */
async function liveSession(): Promise<Session> {
  const s = await readSession();
  if (!s) throw new NotConnectedError();
  if (s.expiresAt - Date.now() > 5 * 60 * 1000) return s;
  if (!s.refresh) {
    await clearSession();
    throw new NotConnectedError();
  }
  try {
    const fresh = sessionFrom(await tokenRequest({ grant_type: "refresh_token", refresh_token: s.refresh }), s);
    await writeSession(fresh);
    return fresh;
  } catch (e) {
    // Only forget the user when Pinterest rejects the refresh token; outages or timeouts keep them signed in
    if (e instanceof PinterestError && (e.status === 400 || e.status === 401)) {
      await clearSession();
      throw new NotConnectedError();
    }
    throw e;
  }
}

export async function getUsername() {
  return (await readSession())?.username;
}

/** Call the Pinterest API as the signed-in user. */
export async function api<T>(
  path: string,
  init: { method?: string; query?: Record<string, string | undefined>; body?: unknown } = {},
  session?: Session,
): Promise<T> {
  const s = session ?? (await liveSession());
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(init.query ?? {})) if (v) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${s.access}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = await res.json().catch(() => ({}));
  // Restricted features (e.g. "pin_search" for searching all of Pinterest) answer 401 with code 3.
  // That's about the app's permissions, not the user's sign-in, so keep them connected.
  if (res.status === 401 && json?.code === 3) {
    throw new PinterestError(403, "Pinterest hasn't given this app access to search all of Pinterest yet.");
  }
  if (res.status === 401 && !session) {
    await clearSession();
    throw new NotConnectedError();
  }
  if (!res.ok) throw new PinterestError(res.status, friendlyError(res.status, json?.message, json));
  return json as T;
}

function friendlyError(status: number, message?: string, body?: unknown) {
  // Since Sept 2026, new Pinterest apps can't read personal accounts' boards without extra approval
  if (status === 403 && /PINNER_DATA_ACCESS_DENIED|"code":\s*6410/.test(JSON.stringify(body ?? ""))) {
    return "Pinterest only lets this app read business accounts for now. Switch your Pinterest account to a free business account (Pinterest settings, Account management, Convert to business) and try again.";
  }
  if (status === 429) return "Pinterest says we're asking too often. Try again in a minute.";
  if (status === 403) return message ? `Pinterest refused: ${message}` : "Pinterest refused this request for this app.";
  return message || `Pinterest returned ${status}`;
}

/** Turn any thrown error into a JSON response for a route handler. */
export function errorResponse(e: unknown) {
  if (e instanceof PinterestError) return Response.json({ error: e.message }, { status: e.status });
  const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
  const message =
    e instanceof Error && e.message !== "fetch failed" && !timedOut ? e.message : "Couldn't reach Pinterest. Try again in a moment.";
  return Response.json({ error: message }, { status: 502 });
}

// ---------------------------------------------------------------------------
// Shapes

type ImageDetails = { url: string; width: number | null; height: number | null };
type ImageSize = Partial<Record<"150x150" | "400x300" | "600x" | "1200x", ImageDetails>>;

export type RawPin = {
  id: string;
  title?: string | null;
  description?: string | null;
  alt_text?: string | null;
  link?: string | null;
  board_owner?: { username?: string };
  media?: {
    media_type?: string;
    images?: ImageSize;
    items?: { images?: ImageSize }[];
    cover_image_url?: string;
    width?: number;
    height?: number;
  };
};

export type RawBoard = {
  id: string;
  name: string;
  description?: string | null;
  privacy?: string;
  pin_count?: number;
  media?: { image_cover_url?: string | null; pin_thumbnail_urls?: string[] };
};

export type PinterestBoard = {
  id: string;
  name: string;
  pinCount: number;
  cover?: string;
  thumbs: string[];
  secret: boolean;
};

export function toBoard(b: RawBoard): PinterestBoard {
  return {
    id: b.id,
    name: b.name,
    pinCount: b.pin_count ?? 0,
    cover: b.media?.image_cover_url ?? undefined,
    thumbs: b.media?.pin_thumbnail_urls ?? [],
    secret: b.privacy === "SECRET",
  };
}

/** Map a pin to the same shape as other search results. Video-only pins use their cover image. */
export function toImage(p: RawPin): SearchImage | null {
  const images = p.media?.images ?? p.media?.items?.find((i) => i.images)?.images;
  const thumb = images?.["600x"] ?? images?.["400x300"] ?? images?.["1200x"];
  const full = images?.["1200x"] ?? thumb;
  if (!thumb || !full) {
    if (!p.media?.cover_image_url) return null;
    const w = p.media.width ?? 600;
    const h = p.media.height ?? 800;
    return base(p, p.media.cover_image_url, p.media.cover_image_url, w, h);
  }
  return base(p, thumb.url, full.url, full.width ?? thumb.width ?? 600, full.height ?? thumb.height ?? 800);
}

function base(p: RawPin, thumb: string, full: string, width: number, height: number): SearchImage {
  const by = p.board_owner?.username ? ` by ${p.board_owner.username}` : "";
  return {
    id: `pin-${p.id}`,
    thumb,
    full,
    width,
    height,
    alt: p.alt_text || p.title || p.description || "Pinterest pin",
    credit: `${p.title?.trim() || "Pin"}${by} on Pinterest`,
    link: `https://www.pinterest.com/pin/${p.id}/`,
    source: "pinterest",
  };
}

export function toImages(pins: RawPin[]) {
  return pins.map(toImage).filter((x): x is SearchImage => x !== null);
}
