import { neon } from "@neondatabase/serverless";
import { type SearchRecord, type Signal, type TasteModel, buildModel, hostOf } from "./taste";

/**
 * Server side of the taste memory: a Postgres database (Neon, added from Vercel's Storage tab,
 * which sets DATABASE_URL). Tables are created on first use. Without a database the app
 * still learns, but only on each device (browser storage).
 */

const url = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
export const tasteDbEnabled = () => Boolean(url());

let ready: Promise<unknown> | null = null;
const sql = () => neon(url());

function setup() {
  ready ??= (async () => {
    const q = sql();
    await q.query(`CREATE TABLE IF NOT EXISTS taste_searches (
      id text PRIMARY KEY,
      at timestamptz NOT NULL,
      device text NOT NULL,
      kind text NOT NULL,
      query text NOT NULL,
      analysis jsonb,
      designers jsonb,
      reference text
    )`);
    await q.query(`CREATE TABLE IF NOT EXISTS taste_signals (
      id text PRIMARY KEY,
      at timestamptz NOT NULL,
      device text NOT NULL,
      search_id text NOT NULL,
      kind text NOT NULL,
      image_id text NOT NULL,
      source text,
      host text,
      url text,
      image jsonb NOT NULL,
      designers jsonb,
      position int
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS taste_signals_at ON taste_signals (at DESC)`);
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

const KINDS = new Set(["shown", "like", "dislike", "save", "project", "similar", "open"]);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function saveTaste(searches: SearchRecord[], signals: Signal[]) {
  await setup();
  const q = sql();
  const srows = searches.slice(0, 20).map((s) => ({
    id: str(s.id, 64),
    at: new Date(Number(s.at) || Date.now()).toISOString(),
    device: str(s.device, 64),
    kind: s.kind === "image" ? "image" : "keyword",
    query: str(s.query, 300),
    analysis: s.analysis ?? null,
    designers: Array.isArray(s.designers) ? s.designers.slice(0, 5).map((d) => str(d, 100)) : [],
    reference: typeof s.reference === "string" && s.reference.length < 200_000 && s.reference.startsWith("data:image/") ? s.reference : null,
  }));
  const rows = signals
    .filter((s) => KINDS.has(s.kind) && s.image && typeof s.image.id === "string")
    .slice(0, 500)
    .map((s) => ({
      id: str(s.id, 64),
      at: new Date(Number(s.at) || Date.now()).toISOString(),
      device: str(s.device, 64),
      search_id: str(s.search, 64),
      kind: s.kind,
      image_id: str(s.image.id, 300),
      source: str(s.image.source, 40),
      host: hostOf(str(s.image.link, 2000)),
      url: str(s.image.full, 2000),
      image: {
        id: str(s.image.id, 300),
        thumb: str(s.image.thumb, 2000),
        full: str(s.image.full, 2000),
        width: Number(s.image.width) || 0,
        height: Number(s.image.height) || 0,
        alt: str(s.image.alt, 500),
        credit: str(s.image.credit, 300),
        link: str(s.image.link, 2000),
        source: str(s.image.source, 40),
        licence: s.image.licence ? str(s.image.licence, 300) : undefined,
      },
      designers: Array.isArray(s.designers) ? s.designers.slice(0, 5).map((d) => str(d, 100)) : [],
      position: Number.isFinite(s.position) ? Math.round(s.position!) : null,
    }));
  if (srows.length)
    await q.query(
      `INSERT INTO taste_searches SELECT * FROM jsonb_populate_recordset(null::taste_searches, $1::jsonb) ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(srows)],
    );
  if (rows.length)
    await q.query(
      `INSERT INTO taste_signals SELECT * FROM jsonb_populate_recordset(null::taste_signals, $1::jsonb) ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(rows)],
    );
  cached = null;
}

let cached: { at: number; model: TasteModel } | null = null;

/** The shared taste model, learned from the most recent 30,000 signals (cached for a minute) */
export async function loadModel(): Promise<TasteModel> {
  if (cached && Date.now() - cached.at < 60_000) return cached.model;
  await setup();
  const rows = (await sql().query(
    `SELECT id, extract(epoch from at) * 1000 AS at, device, search_id, kind, image, designers, position
     FROM taste_signals ORDER BY at DESC LIMIT 30000`,
  )) as { id: string; at: string; device: string; search_id: string; kind: Signal["kind"]; image: Signal["image"]; designers: string[] | null; position: number | null }[];
  const signals: Signal[] = rows.map((r) => ({
    id: r.id,
    at: Number(r.at),
    device: r.device,
    search: r.search_id,
    kind: r.kind,
    image: r.image,
    designers: r.designers ?? [],
    position: r.position ?? undefined,
  }));
  const model = buildModel(signals, true);
  cached = { at: Date.now(), model };
  return model;
}
