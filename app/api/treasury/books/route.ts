import { NextRequest, NextResponse } from "next/server";
import { desc, gte } from "drizzle-orm";
import { getDb, treasuryRoutes } from "../../../../db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const days = Math.min(Math.max(Number(req.nextUrl.searchParams.get("days") || 90), 1), 365);
  try {
    const db = getDb();
    const since = new Date(Date.now() - days * 86_400 * 1000);
    const rows = await db
      .select()
      .from(treasuryRoutes)
      .where(gte(treasuryRoutes.createdAt, since))
      .orderBy(desc(treasuryRoutes.createdAt))
      .limit(100);

    return NextResponse.json({
      periodDays: days,
      count: rows.length,
      books: rows,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load Public Books" },
      { status: 500 },
    );
  }
}
