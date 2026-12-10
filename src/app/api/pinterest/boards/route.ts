import type { NextRequest } from "next/server";
import { api, errorResponse, toBoard, type RawBoard } from "@/lib/pinterest";

/** The signed-in user's boards (including secret ones). */
export async function GET(request: NextRequest) {
  try {
    const json = await api<{ items: RawBoard[]; bookmark?: string | null }>("/boards", {
      query: { page_size: "100", bookmark: request.nextUrl.searchParams.get("bookmark") ?? undefined },
    });
    return Response.json({ boards: json.items.map(toBoard), bookmark: json.bookmark ?? null });
  } catch (e) {
    return errorResponse(e);
  }
}
