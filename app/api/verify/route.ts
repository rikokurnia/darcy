import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getDb, receipts, treasuryRoutes, vaultEvents } from "../../../db";
import {
  getDeployedContracts,
  getStellarConfig,
  parseNetwork,
  stellarContractUrl,
} from "../../../lib/config";
import {
  readOnChainPolicyState,
  readOnChainVaultState,
} from "../../../lib/stellar";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const network = parseNetwork(req.nextUrl.searchParams.get("network"));
  const cfg = getStellarConfig(network);
  const contracts = getDeployedContracts(network);

  try {
    const [vaultState, policyState] = await Promise.all([
      readOnChainVaultState(contracts.operatorAddress || undefined, network),
      readOnChainPolicyState(network),
    ]);

    let recentReceipts: any[] = [];
    let recentRoutes: any[] = [];
    let recentVaultEvents: any[] = [];

    if (process.env.DATABASE_URL) {
      const db = getDb();
      [recentReceipts, recentRoutes, recentVaultEvents] = await Promise.all([
        db
          .select()
          .from(receipts)
          .where(eq(receipts.network, network))
          .orderBy(desc(receipts.createdAt))
          .limit(10),
        db
          .select()
          .from(treasuryRoutes)
          .where(eq(treasuryRoutes.network, network))
          .orderBy(desc(treasuryRoutes.createdAt))
          .limit(15),
        db
          .select()
          .from(vaultEvents)
          .where(eq(vaultEvents.network, network))
          .orderBy(desc(vaultEvents.createdAt))
          .limit(10),
      ]);
    }

    return NextResponse.json({
      network: cfg.network,
      protocol: "Protocol 30 (Bell)",
      asset: {
        code: cfg.usdcCode,
        issuer: cfg.usdcIssuer,
        sac: cfg.usdcSac,
      },
      contracts: {
        vault: {
          id: contracts.vaultContractId || null,
          explorerUrl: contracts.vaultContractId
            ? stellarContractUrl(contracts.vaultContractId, network)
            : null,
        },
        channel: {
          id: contracts.channelContractId || null,
          explorerUrl: contracts.channelContractId
            ? stellarContractUrl(contracts.channelContractId, network)
            : null,
        },
        policy: {
          id: contracts.policyContractId || null,
          explorerUrl: contracts.policyContractId
            ? stellarContractUrl(contracts.policyContractId, network)
            : null,
        },
        gmp: {
          id: contracts.gmpContractId || null,
          explorerUrl: contracts.gmpContractId
            ? stellarContractUrl(contracts.gmpContractId, network)
            : null,
        },
      },
      externalProtocols: {
        cctpTokenMessengerMinter: cfg.cctpTokenMessengerMinter,
        cctpMessageTransmitter: cfg.cctpMessageTransmitter,
        cctpForwarder: cfg.cctpForwarder,
        axelarGateway: cfg.axelarGateway || null,
        axelarGasService: cfg.axelarGasService || null,
        blendPool: cfg.blendPool,
      },
      vaultState,
      policyState,
      evidence: {
        receipts: recentReceipts,
        treasuryRoutes: recentRoutes,
        vaultEvents: recentVaultEvents,
      },
      fetchedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load verification telemetry" },
      { status: 500 },
    );
  }
}
