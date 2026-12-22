import { NextRequest, NextResponse } from "next/server";
import { getCatalog } from "../../../lib/providers";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const refresh = req.nextUrl.searchParams.get("refresh") === "1";
    const catalog = await getCatalog(refresh);
    return NextResponse.json(catalog, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=240",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load live model catalog" },
      { status: 500 },
    );
  }
}
