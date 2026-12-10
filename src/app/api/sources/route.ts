import { connection } from "next/server";
import { SOURCES, sourceStatus } from "@/lib/sources";

/** Lists every approved image source and whether it's ready to use. */
export async function GET() {
  await connection(); // read settings at request time, not build time
  return Response.json({ sources: SOURCES.map(sourceStatus) });
}
