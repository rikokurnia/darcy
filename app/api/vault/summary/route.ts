import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getDb, receipts, vaultEvents } from "../../../../db";
import { getDeployedContracts, STELLAR_CONFIG } from "../../../../lib/config";
import {
  getWalletCircleUsdcBalance,
  readOnChainVaultState,
} from "../../../../lib/stellar";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const wallet = req.nextUrl.searchParams.get("wallet") || "";
  const contracts = getDeployedContracts();

  try {
    const [onChainVault, walletBal] = await Promise.all([
      readOnChainVaultState(wallet || undefined),
      wallet
        ? getWalletCircleUsdcBalance(wallet)
        : Promise.resolve({ usdc: 0, hasTrustline: false, exists: false }),
    ]);

    let walletReceipts: any[] = [];
    let events: any[] = [];
    let historyAvailable = Boolean(process.env.DATABASE_URL && (wallet || contracts.operatorAddress));
    // A receipt index outage should not hide balances read directly from Stellar.
    try {
      if (historyAvailable && wallet) {
        const db = getDb();
        [walletReceipts, events] = await Promise.all([
          db
            .select()
            .from(receipts)
            .where(eq(receipts.walletAddress, wallet))
            .orderBy(desc(receipts.createdAt))
            .limit(50),
          db
            .select()
            .from(vaultEvents)
            .where(eq(vaultEvents.walletAddress, wallet))
            .orderBy(desc(vaultEvents.createdAt))
            .limit(30),
        ]);
      } else if (historyAvailable) {
        // Public vault overview without wallet connected: show protocol-level pool metrics only, no fake user balances
        const db = getDb();
        walletReceipts = await db
          .select()
          .from(receipts)
          .orderBy(desc(receipts.createdAt))
          .limit(10);
      }
    } catch {
      historyAvailable = false;
    }

    const pos = onChainVault?.userPosition;
    const principal = pos?.principal ?? 0;
    const accruedYield = pos?.availableYield ?? 0;
    const claimableRefund = pos?.claimableRefund ?? 0;
    const yieldUsed =
      pos?.yieldUsed ??
      walletReceipts.reduce((sum, r) => sum + Number(r.userYieldUsedUsdc || 0), 0);

    return NextResponse.json({
      connected: Boolean(wallet),
      walletAddress: wallet || null,
      network: STELLAR_CONFIG.network,
      asset: {
        code: STELLAR_CONFIG.usdcCode,
        issuer: STELLAR_CONFIG.usdcIssuer,
        sac: STELLAR_CONFIG.usdcSac,
      },
      vaultContractId: contracts.vaultContractId || null,
      channelContractId: contracts.channelContractId || null,
      blendPoolReference: STELLAR_CONFIG.blendTestnetPool,
      walletBalanceUsdc: walletBal.usdc,
      hasUsdcTrustline: walletBal.hasTrustline,
      accountExists: walletBal.exists,
      positionAvailable: Boolean(pos),
      yieldAvailable: pos?.availableYield != null,
      yieldSource: "funded_distributions",
      principalUsdc: principal,
      accruedYieldUsdc: accruedYield,
      claimableRefundUsdc: claimableRefund,
      withdrawableUsdc: pos?.redeemable ?? null,
      availableUsdc: (pos?.redeemable ?? (principal + accruedYield)) + claimableRefund,
      yieldUsedUsdc: yieldUsed,
      apyPercent: onChainVault?.apyPercent ?? 0,
      protocolUserPool: onChainVault?.userPool ?? null,
      historyAvailable,
      receipts: walletReceipts,
      events,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load live vault summary" },
      { status: 500 },
    );
  }
}
