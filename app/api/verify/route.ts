import { NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { getDb, receipts, treasuryRoutes, vaultEvents } from "../../../db";
import {
  getDeployedContracts,
  STELLAR_CONFIG,
  stellarContractUrl,
} from "../../../lib/config";
import {
  readOnChainPolicyState,
  readOnChainVaultState,
} from "../../../lib/stellar";

export const dynamic = "force-dynamic";

export async function GET() {
  const contracts = getDeployedContracts();

  try {
    const [vaultState, policyState] = await Promise.all([
      readOnChainVaultState(contracts.operatorAddress || undefined),
      readOnChainPolicyState(),
    ]);

    let recentReceipts: any[] = [];
    let recentRoutes: any[] = [];
    let recentVaultEvents: any[] = [];

    if (process.env.DATABASE_URL) {
      const db = getDb();
      [recentReceipts, recentRoutes, recentVaultEvents] = await Promise.all([
        db.select().from(receipts).orderBy(desc(receipts.createdAt)).limit(10),
        db.select().from(treasuryRoutes).orderBy(desc(treasuryRoutes.createdAt)).limit(15),
        db.select().from(vaultEvents).orderBy(desc(vaultEvents.createdAt)).limit(10),
      ]);
    }

    return NextResponse.json({
      network: STELLAR_CONFIG.network,
      protocol: "Protocol 30 (Bell)",
      asset: {
        code: STELLAR_CONFIG.usdcCode,
        issuer: STELLAR_CONFIG.usdcIssuer,
        sac: STELLAR_CONFIG.usdcSac,
      },
      contracts: {
        vault: {
          id: contracts.vaultContractId || null,
          explorerUrl: contracts.vaultContractId
            ? stellarContractUrl(contracts.vaultContractId)
            : null,
        },
        channel: {
          id: contracts.channelContractId || null,
          explorerUrl: contracts.channelContractId
            ? stellarContractUrl(contracts.channelContractId)
            : null,
        },
        policy: {
          id: contracts.policyContractId || null,
          explorerUrl: contracts.policyContractId
            ? stellarContractUrl(contracts.policyContractId)
            : null,
        },
        gmp: {
          id: contracts.gmpContractId || null,
          explorerUrl: contracts.gmpContractId
            ? stellarContractUrl(contracts.gmpContractId)
            : null,
        },
      },
      externalProtocols: {
        cctpTokenMessengerMinter: STELLAR_CONFIG.cctpTokenMessengerMinter,
        cctpMessageTransmitter: STELLAR_CONFIG.cctpMessageTransmitter,
        cctpForwarder: STELLAR_CONFIG.cctpForwarder,
        axelarGateway: STELLAR_CONFIG.axelarGateway,
        axelarGasService: STELLAR_CONFIG.axelarGasService,
        blendTestnetPool: STELLAR_CONFIG.blendTestnetPool,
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
