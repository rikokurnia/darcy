import { NextRequest, NextResponse } from "next/server";
import { eq, or } from "drizzle-orm";
import { getDb, receipts } from "../../../../db";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const db = getDb();
    const [receipt] = await db
      .select()
      .from(receipts)
      .where(or(eq(receipts.id, id), eq(receipts.sessionId, id)))
      .limit(1);

    if (!receipt) {
      return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
    }
    return NextResponse.json({ receipt });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to fetch receipt" },
      { status: 500 },
    );
  }
}
