import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, sum } from "drizzle-orm";
import { getDb, treasuryRoutes } from "../../../../db";
import {
  getCrossChainDestinations,
  getDeployedContracts,
  getStellarConfig,
  parseNetwork,
} from "../../../../lib/config";
import {
  getWalletCircleUsdcBalance,
  readOnChainPolicyState,
  readOnChainVaultState,
} from "../../../../lib/stellar";
import { readAllProviderChainBalances } from "../../../../lib/evm";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const days = Math.min(Math.max(Number(req.nextUrl.searchParams.get("days") || 30), 1), 365);
  const network = parseNetwork(req.nextUrl.searchParams.get("network"));
  const cfg = getStellarConfig(network);
  const dests = getCrossChainDestinations(network);
  const contracts = getDeployedContracts(network);

  try {
    const [onChainVault, onChainPolicy, operatorStellarBal, chainBalances] = await Promise.all([
      readOnChainVaultState(undefined, network),
      readOnChainPolicyState(network),
      contracts.operatorAddress
        ? getWalletCircleUsdcBalance(contracts.operatorAddress, network)
        : Promise.resolve({ usdc: 0, hasTrustline: false, exists: false }),
      readAllProviderChainBalances(
        contracts.evmRelayerAddress,
        contracts.solanaRelayerAddress,
        network,
      ),
    ]);

    const since = new Date(Date.now() - days * 86_400 * 1000);
    let routes: (typeof treasuryRoutes.$inferSelect)[] = [];
    let routeFeesCoveredUsdc = 0;
    if (process.env.DATABASE_URL) {
      const db = getDb();
      const inPeriod = and(
        eq(treasuryRoutes.network, network),
        gte(treasuryRoutes.createdAt, since),
      );
      // Only the visible ledger is paged. The fee card covers the entire range.
      const [recent, [fees]] = await Promise.all([
        db
          .select()
          .from(treasuryRoutes)
          .where(inPeriod)
          .orderBy(desc(treasuryRoutes.createdAt))
          .limit(100),
        db
          .select({ total: sum(treasuryRoutes.estFeeUsdc) })
          .from(treasuryRoutes)
          .where(
            and(
              inPeriod,
              eq(treasuryRoutes.policyStatus, "Approved"),
              eq(treasuryRoutes.settlementStatus, "confirmed"),
            ),
          ),
      ]);
      routes = recent;
      routeFeesCoveredUsdc = Number(fees?.total ?? 0);
    }

    const opPool = onChainVault?.operatorPool;
    const isMainnetProtocolNative = network === "mainnet" && !contracts.policyContractId;
    const operatorCashUsdc = isMainnetProtocolNative
      ? (opPool?.totalPrincipal ?? 0) + operatorStellarBal.usdc
      : (opPool?.totalPrincipal ?? 0) +
        (onChainPolicy?.contractCashUsdc ?? 0) +
        operatorStellarBal.usdc;
    const operatorYieldEarnedUsdc = opPool?.totalYieldAccrued ?? 0;
    const operatorYieldAvailableUsdc = opPool?.totalYieldAvailable ?? 0;

    const providerBalances = [
      {
        provider: "BlockRun",
        chain: "Base" as const,
        testnetName: dests.Base.testnetName,
        balanceUsdc: chainBalances.Base,
        refillThresholdUsdc: network === "mainnet" ? 0.25 : 1,
        estRefillFeeUsdc: 0.005,
        rail: "CCTP",
        address: contracts.evmRelayerAddress || null,
      },
      {
        provider: "Venice AI",
        chain: "Solana" as const,
        testnetName: dests.Solana.testnetName,
        balanceUsdc: chainBalances.Solana,
        refillThresholdUsdc: network === "mainnet" ? 0.25 : 1,
        estRefillFeeUsdc: 0.004,
        rail: "CCTP",
        address: contracts.solanaRelayerAddress || null,
      },
      {
        provider: "LibertAI",
        chain: "Arbitrum" as const,
        testnetName: dests.Arbitrum.testnetName,
        balanceUsdc: chainBalances.Arbitrum,
        refillThresholdUsdc: network === "mainnet" ? 0.25 : 1,
        estRefillFeeUsdc: 0.004,
        rail: "CCTP",
        address: contracts.evmRelayerAddress || null,
      },
      {
        provider: "LibertAI",
        chain: "Polygon" as const,
        testnetName: dests.Polygon.testnetName,
        balanceUsdc: chainBalances.Polygon,
        refillThresholdUsdc: network === "mainnet" ? 0.25 : 1,
        estRefillFeeUsdc: 0.003,
        rail: "CCTP",
        address: contracts.evmRelayerAddress || null,
      },
    ];

    return NextResponse.json({
      network: cfg.network,
      periodDays: days,
      operatorCashAvailable: Boolean(
        onChainPolicy && operatorStellarBal.exists && (opPool || isMainnetProtocolNative),
      ),
      operatorYieldAvailable: Boolean(opPool),
      routeFeesAvailable: Boolean(process.env.DATABASE_URL),
      operatorCashUsdc,
      operatorWalletUsdc: operatorStellarBal.usdc,
      operatorFloatPrincipalUsdc: opPool?.totalPrincipal ?? 0,
      operatorPolicyCashUsdc: onChainPolicy?.contractCashUsdc ?? 0,
      operatorYieldEarnedUsdc,
      operatorYieldAvailableUsdc,
      routeFeesCoveredUsdc,
      userVaultSeparatedUsdc: onChainVault?.userPool?.totalPrincipal ?? 0,
      policy: onChainPolicy,
      providerBalances,
      routes,
      contracts: {
        vaultContractId: contracts.vaultContractId || onChainVault?.vaultContractId || null,
        policyContractId: contracts.policyContractId || onChainPolicy?.policyContractId || null,
        channelContractId: contracts.channelContractId || null,
        cctpTokenMessengerMinter: cfg.cctpTokenMessengerMinter,
        axelarGateway: cfg.axelarGateway || null,
      },
      fetchedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load live treasury status" },
      { status: 500 },
    );
  }
}
