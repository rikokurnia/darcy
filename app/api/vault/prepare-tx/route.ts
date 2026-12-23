import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Transaction, scValToNative } from "@stellar/stellar-sdk";
import {
  getRpcServer,
  stroopsToUsdc,
  prepareVaultTransactionXdr,
} from "../../../../lib/stellar";
import { getStellarConfig, stellarTxUrl } from "../../../../lib/config";
import { getDb, vaultEvents } from "../../../../db";

export const dynamic = "force-dynamic";

const PrepareSchema = z.object({
  network: z.enum(["testnet", "mainnet"]).default("testnet"),
  walletAddress: z.string().regex(/^G[A-Z2-7]{55}$/),
  action: z.enum([
    "deposit",
    "withdraw",
    "withdraw_refund",
    "redeposit_refund",
    "trustline",
    "submit",
  ]),
  amountUsdc: z.number().positive().refine(
    (n) => Number.isSafeInteger(Math.round(n * 10_000_000)) && Number(n.toFixed(7)) === n,
    "USDC supports up to seven decimal places.",
  ).optional(),
  signedXdr: z.string().optional(),
  eventType: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = PrepareSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid vault transaction request", issues: parsed.error.issues },
        { status: 400 },
      );
    }

    const { network, walletAddress, action, amountUsdc, signedXdr, eventType } = parsed.data;
    const cfg = getStellarConfig(network);

    if (action === "submit") {
      if (!signedXdr) {
        return NextResponse.json({ error: "signedXdr is required" }, { status: 400 });
      }
      const server = getRpcServer(network);
      const tx = new Transaction(signedXdr, cfg.networkPassphrase);
      const sendRes = await server.sendTransaction(tx);
      if (sendRes.status === "ERROR") {
        return NextResponse.json(
          { error: "Transaction rejected by Soroban RPC", details: sendRes.errorResult },
          { status: 400 },
        );
      }

      let finalStatus: string = sendRes.status;
      let payoutUsdc: number | null = null;
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const getRes = await server.getTransaction(sendRes.hash);
        if (getRes.status === "SUCCESS") {
          finalStatus = "SUCCESS";
          if (eventType === "withdraw" && getRes.returnValue) {
            const payout: unknown = scValToNative(getRes.returnValue);
            if (typeof payout === "bigint") payoutUsdc = stroopsToUsdc(payout);
          }
          break;
        }
        if (getRes.status === "FAILED") {
          return NextResponse.json(
            { error: "Transaction failed on-chain", hash: sendRes.hash },
            { status: 400 },
          );
        }
      }

      const explorerUrl = stellarTxUrl(sendRes.hash, network);
      if (process.env.DATABASE_URL) {
        const db = getDb();
        await db.insert(vaultEvents).values({
          id: "ve_" + crypto.randomBytes(8).toString("hex"),
          network,
          walletAddress,
          poolKind: "User",
          eventType: eventType || "deposit",
          amountUsdc: (payoutUsdc ?? amountUsdc ?? 0).toFixed(7),
          txHash: sendRes.hash,
          explorerUrl,
          status: finalStatus === "SUCCESS" ? "confirmed" : "pending",
        });
      }

      return NextResponse.json({
        hash: sendRes.hash,
        status: finalStatus,
        payoutUsdc,
        explorerUrl,
      });
    }

    const prepared = await prepareVaultTransactionXdr({
      walletAddress,
      action,
      amountUsdc,
      network,
    });
    return NextResponse.json(prepared);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to prepare vault transaction" },
      { status: 500 },
    );
  }
}
