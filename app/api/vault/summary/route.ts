import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { getDb, receipts, vaultEvents } from "../../../../db";
import {
  getDeployedContracts,
  getStellarConfig,
  parseNetwork,
} from "../../../../lib/config";
import {
  getWalletCircleUsdcBalance,
  readOnChainVaultState,
} from "../../../../lib/stellar";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const wallet = req.nextUrl.searchParams.get("wallet") || "";
  const network = parseNetwork(req.nextUrl.searchParams.get("network"));
  const cfg = getStellarConfig(network);
  const contracts = getDeployedContracts(network);

  try {
    const [onChainVault, walletBal] = await Promise.all([
      readOnChainVaultState(wallet || undefined, network),
      wallet
        ? getWalletCircleUsdcBalance(wallet, network)
        : Promise.resolve({ usdc: 0, hasTrustline: false, exists: false }),
    ]);

    let walletReceipts: any[] = [];
    let events: any[] = [];
    let historyAvailable = Boolean(process.env.DATABASE_URL);
    // A receipt index outage should not hide balances read directly from Stellar.
    try {
      if (historyAvailable && wallet) {
        const db = getDb();
        [walletReceipts, events] = await Promise.all([
          db
            .select()
            .from(receipts)
            .where(and(eq(receipts.walletAddress, wallet), eq(receipts.network, network)))
            .orderBy(desc(receipts.createdAt))
            .limit(50),
          db
            .select()
            .from(vaultEvents)
            .where(and(eq(vaultEvents.walletAddress, wallet), eq(vaultEvents.network, network)))
            .orderBy(desc(vaultEvents.createdAt))
            .limit(30),
        ]);
      } else if (historyAvailable) {
        const db = getDb();
        walletReceipts = await db
          .select()
          .from(receipts)
          .where(eq(receipts.network, network))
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
      network: cfg.network,
      asset: {
        code: cfg.usdcCode,
        issuer: cfg.usdcIssuer,
        sac: cfg.usdcSac,
      },
      vaultContractId: contracts.vaultContractId || onChainVault?.vaultContractId || null,
      channelContractId: contracts.channelContractId || null,
      blendPoolReference: cfg.blendPool,
      poolName: network === "mainnet" ? "Blend V2 Fixed Pool" : "Darcy Vault (Testnet)",
      walletBalanceUsdc: walletBal.usdc,
      hasUsdcTrustline: walletBal.hasTrustline,
      accountExists: walletBal.exists,
      positionAvailable: Boolean(pos),
      yieldAvailable: pos?.availableYield != null,
      yieldSource: network === "mainnet" ? "blend_v2_mainnet" : "funded_distributions",
      principalUsdc: principal,
      accruedYieldUsdc: accruedYield,
      claimableRefundUsdc: claimableRefund,
      withdrawableUsdc: pos?.redeemable ?? null,
      availableUsdc: (pos?.redeemable ?? (principal + accruedYield)) + claimableRefund,
      yieldUsedUsdc: yieldUsed,
      apyPercent: onChainVault?.apyPercent ?? 0,
      protocolUserPool: onChainVault?.userPool ?? null,
      blendReserve: onChainVault && "blendReserve" in onChainVault ? onChainVault.blendReserve : null,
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
