import type { NextRequest } from "next/server";
import { api, errorResponse, toImages, type RawPin } from "@/lib/pinterest";

/** Pins on one of the user's boards, or (without boardId) all of the user's own pins. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const boardId = params.get("boardId");
  if (boardId && !/^\d+$/.test(boardId)) return Response.json({ error: "Invalid board" }, { status: 400 });
  try {
    const json = await api<{ items: RawPin[]; bookmark?: string | null }>(boardId ? `/boards/${boardId}/pins` : "/pins", {
      query: { page_size: "100", bookmark: params.get("bookmark") ?? undefined },
    });
    return Response.json({ results: toImages(json.items), bookmark: json.bookmark ?? null });
  } catch (e) {
    return errorResponse(e);
  }
}
