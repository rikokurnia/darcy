import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { desc, eq, and } from "drizzle-orm";
import { getDb, apiCredentials } from "../../../db";
import { hashApiToken } from "../../../lib/stellar";
import { parseNetwork } from "../../../lib/config";

export const dynamic = "force-dynamic";

const CreateCredSchema = z.object({
  network: z.enum(["testnet", "mainnet"]).default("testnet"),
  walletAddress: z.string().regex(/^G[A-Z2-7]{55}$/, "Valid Stellar G-address required"),
  label: z.string().min(1).max(60).default("API Client"),
  clientType: z.enum(["Apps", "Agents"]).default("Apps"),
  sessionCapUsdc: z.number().min(0.01).max(10000),
  expiresInHours: z.number().min(1).max(720).default(24),
  spendYieldOnly: z.boolean().default(false),
  allowedModels: z.array(z.string()).default([]),
  preferredProvider: z.string().default("auto"),
  preferredChain: z.string().default("auto"),
  signerPubkeyHex: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const wallet = req.nextUrl.searchParams.get("wallet");
  const network = parseNetwork(req.nextUrl.searchParams.get("network"));
  if (!wallet) {
    return NextResponse.json({ credentials: [] });
  }
  try {
    const db = getDb();
    const rows = await db
      .select({
        id: apiCredentials.id,
        network: apiCredentials.network,
        tokenPrefix: apiCredentials.tokenPrefix,
        walletAddress: apiCredentials.walletAddress,
        label: apiCredentials.label,
        clientType: apiCredentials.clientType,
        sessionCapUsdc: apiCredentials.sessionCapUsdc,
        spentUsdc: apiCredentials.spentUsdc,
        spendYieldOnly: apiCredentials.spendYieldOnly,
        allowedModels: apiCredentials.allowedModels,
        preferredProvider: apiCredentials.preferredProvider,
        preferredChain: apiCredentials.preferredChain,
        expiresAt: apiCredentials.expiresAt,
        revokedAt: apiCredentials.revokedAt,
        createdAt: apiCredentials.createdAt,
      })
      .from(apiCredentials)
      .where(
        and(
          eq(apiCredentials.walletAddress, wallet),
          eq(apiCredentials.network, network),
        ),
      )
      .orderBy(desc(apiCredentials.createdAt))
      .limit(25);

    return NextResponse.json({ credentials: rows });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to list credentials" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = CreateCredSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid credential request", issues: parsed.error.issues },
        { status: 400 },
      );
    }

    const data = parsed.data;
    const id = "cred_" + crypto.randomBytes(10).toString("hex");
    const rawToken = "drc_sess_" + crypto.randomBytes(24).toString("hex");
    const tokenHash = hashApiToken(rawToken);
    const tokenPrefix = rawToken.slice(0, 16) + "…";
    const expiresAt = new Date(Date.now() + data.expiresInHours * 3600 * 1000);

    const db = getDb();
    await db.insert(apiCredentials).values({
      id,
      network: data.network,
      tokenHash,
      tokenPrefix,
      walletAddress: data.walletAddress,
      label: data.label,
      clientType: data.clientType,
      sessionCapUsdc: data.sessionCapUsdc.toFixed(7),
      spentUsdc: "0.0000000",
      spendYieldOnly: data.spendYieldOnly,
      allowedModels: data.allowedModels,
      preferredProvider: data.preferredProvider,
      preferredChain: data.preferredChain,
      signerPubkeyHex: data.signerPubkeyHex || null,
      expiresAt,
    });

    return NextResponse.json(
      {
        id,
        token: rawToken, // Shown once at issuance; only SHA-256 hash is stored
        tokenPrefix,
        walletAddress: data.walletAddress,
        sessionCapUsdc: data.sessionCapUsdc,
        spendYieldOnly: data.spendYieldOnly,
        allowedModels: data.allowedModels,
        expiresAt: expiresAt.toISOString(),
        scopeNotice:
          "Scoped inference session credential only. Cannot withdraw principal or yield from Vault.",
      },
      { status: 201 },
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to issue credential" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  const wallet = req.nextUrl.searchParams.get("wallet");
  if (!id || !wallet) {
    return NextResponse.json({ error: "id and wallet are required" }, { status: 400 });
  }
  try {
    const db = getDb();
    await db
      .update(apiCredentials)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiCredentials.id, id), eq(apiCredentials.walletAddress, wallet)));
    return NextResponse.json({ revoked: true, id });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to revoke credential" },
      { status: 500 },
    );
  }
}
