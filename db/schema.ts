import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  integer,
  bigint,
  boolean,
  numeric,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const modelsCache = pgTable(
  "models_cache",
  {
    id: text("id").primaryKey(),
    canonicalId: text("canonical_id").notNull(),
    name: text("name").notNull(),
    family: text("family").notNull(),
    logoFile: text("logo_file").notNull(),
    contextLength: integer("context_length").notNull().default(128000),
    modality: text("modality").notNull().default("text->text"),
    isFreeUpstream: boolean("is_free_upstream").notNull().default(false),
    routesJson: jsonb("routes_json").notNull(),
    openrouterBenchmarkJson: jsonb("openrouter_benchmark_json"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("models_cache_fetched_idx").on(table.fetchedAt)],
);

export const apiCredentials = pgTable(
  "api_credentials",
  {
    id: text("id").primaryKey(),
    network: text("network").notNull().default("testnet"),
    tokenHash: text("token_hash").notNull(),
    tokenPrefix: text("token_prefix").notNull(),
    walletAddress: text("wallet_address").notNull(),
    label: text("label").notNull().default("API Client"),
    clientType: text("client_type").notNull().default("Apps"),
    sessionCapUsdc: numeric("session_cap_usdc", { precision: 18, scale: 7 }).notNull(),
    spentUsdc: numeric("spent_usdc", { precision: 18, scale: 7 }).notNull().default("0"),
    spendYieldOnly: boolean("spend_yield_only").notNull().default(false),
    allowedModels: jsonb("allowed_models").notNull().default([]),
    preferredProvider: text("preferred_provider").notNull().default("auto"),
    preferredChain: text("preferred_chain").notNull().default("auto"),
    signerPubkeyHex: text("signer_pubkey_hex"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("api_credentials_token_hash_idx").on(table.tokenHash),
    index("api_credentials_wallet_idx").on(table.walletAddress),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    network: text("network").notNull().default("testnet"),
    channelId: text("channel_id").notNull(),
    walletAddress: text("wallet_address").notNull(),
    credentialId: text("credential_id"),
    clientLabel: text("client_label").notNull().default("API Client"),
    clientType: text("client_type").notNull().default("Apps"),
    modelId: text("model_id").notNull(),
    provider: text("provider").notNull(),
    chain: text("chain").notNull(),
    pubkeyHex: text("pubkey_hex").notNull(),
    depositStroops: bigint("deposit_stroops", { mode: "bigint" }).notNull(),
    cumulativeSpentStroops: bigint("cumulative_spent_stroops", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    lastNonce: bigint("last_nonce", { mode: "bigint" }).notNull().default(sql`0`),
    spendYieldOnly: boolean("spend_yield_only").notNull().default(false),
    status: text("status").notNull().default("open"), // open | settling | settled | interrupted | expired
    openTxHash: text("open_tx_hash"),
    settleTxHash: text("settle_tx_hash"),
    refundStroops: bigint("refund_stroops", { mode: "bigint" }).notNull().default(sql`0`),
    refundStatus: text("refund_status").notNull().default("none"), // none | redeposited | claimable | withdrawn
    redepositTxHash: text("redeposit_tx_hash"),
    failoverReason: text("failover_reason"),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    settledAt: timestamp("settled_at", { withTimezone: true }),
  },
  (table) => [
    index("sessions_wallet_idx").on(table.walletAddress),
    index("sessions_channel_idx").on(table.channelId),
  ],
);

export const vouchers = pgTable(
  "vouchers",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    channelId: text("channel_id").notNull(),
    nonce: bigint("nonce", { mode: "bigint" }).notNull(),
    cumulativeSpentStroops: bigint("cumulative_spent_stroops", { mode: "bigint" }).notNull(),
    chunkTokens: integer("chunk_tokens").notNull().default(0),
    timestampSec: bigint("timestamp_sec", { mode: "bigint" }).notNull(),
    signatureHex: text("signature_hex").notNull(),
    accepted: boolean("accepted").notNull().default(true),
    rejectReason: text("reject_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("vouchers_session_nonce_idx").on(table.sessionId, table.nonce),
  ],
);

export const receipts = pgTable(
  "receipts",
  {
    id: text("id").primaryKey(),
    network: text("network").notNull().default("testnet"),
    sessionId: text("session_id").notNull(),
    walletAddress: text("wallet_address").notNull(),
    clientLabel: text("client_label").notNull(),
    clientType: text("client_type").notNull(),
    modelId: text("model_id").notNull(),
    modelName: text("model_name").notNull(),
    modelFamily: text("model_family").notNull(),
    provider: text("provider").notNull(),
    chain: text("chain").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    providerCostUsdc: numeric("provider_cost_usdc", { precision: 18, scale: 7 }).notNull(),
    grossRouteCostUsdc: numeric("gross_route_cost_usdc", { precision: 18, scale: 7 }).notNull(),
    operatorSubsidyUsdc: numeric("operator_subsidy_usdc", { precision: 18, scale: 7 }).notNull(),
    netRouteCostUsdc: numeric("net_route_cost_usdc", { precision: 18, scale: 7 }).notNull(),
    userYieldUsedUsdc: numeric("user_yield_used_usdc", { precision: 18, scale: 7 }).notNull(),
    principalUsedUsdc: numeric("principal_used_usdc", { precision: 18, scale: 7 }).notNull(),
    totalChargedUsdc: numeric("total_charged_usdc", { precision: 18, scale: 7 }).notNull(),
    refundUsdc: numeric("refund_usdc", { precision: 18, scale: 7 }).notNull().default("0"),
    refundStatus: text("refund_status").notNull().default("none"),
    openrouterDeltaUsdc: numeric("openrouter_delta_usdc", { precision: 18, scale: 7 }),
    rhizoDeltaUsdc: numeric("rhizo_delta_usdc", { precision: 18, scale: 7 }),
    settleTxHash: text("settle_tx_hash"),
    explorerUrl: text("explorer_url"),
    failoverFrom: text("failover_from"),
    status: text("status").notNull().default("Settled"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("receipts_wallet_idx").on(table.walletAddress)],
);

export const treasuryRoutes = pgTable(
  "treasury_routes",
  {
    id: text("id").primaryKey(),
    network: text("network").notNull().default("testnet"),
    routeId: text("route_id").notNull(),
    rail: text("rail").notNull(), // CCTP | Axelar GMP | LayerZero V2
    sourceChain: text("source_chain").notNull().default("Stellar"),
    destChain: text("dest_chain").notNull(), // Base | Solana | Arbitrum | Polygon
    provider: text("provider").notNull(),
    asset: text("asset").notNull().default("USDC"),
    destAddress: text("dest_address").notNull(),
    amountUsdc: numeric("amount_usdc", { precision: 18, scale: 7 }).notNull(),
    estFeeUsdc: numeric("est_fee_usdc", { precision: 18, scale: 7 }).notNull().default("0"),
    feeBps: integer("fee_bps").notNull().default(0),
    policyStatus: text("policy_status").notNull(), // Approved | Blocked
    policyErrorCode: integer("policy_error_code"),
    policyResult: text("policy_result").notNull(),
    settlementStatus: text("settlement_status").notNull(), // reported | confirmed | blocked | failed
    sourceTxHash: text("source_tx_hash"),
    destTxHash: text("dest_tx_hash"),
    sourceExplorerUrl: text("source_explorer_url"),
    destExplorerUrl: text("dest_explorer_url"),
    attestationStatus: text("attestation_status"),
    isControlledTest: boolean("is_controlled_test").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  },
  (table) => [index("treasury_routes_created_idx").on(table.createdAt)],
);

export const vaultEvents = pgTable(
  "vault_events",
  {
    id: text("id").primaryKey(),
    network: text("network").notNull().default("testnet"),
    walletAddress: text("wallet_address").notNull(),
    poolKind: text("pool_kind").notNull().default("User"), // User | Operator
    eventType: text("event_type").notNull(), // deposit | withdraw | allocate | refund | redeposit | yield_claim
    amountUsdc: numeric("amount_usdc", { precision: 18, scale: 7 }).notNull(),
    txHash: text("tx_hash"),
    explorerUrl: text("explorer_url"),
    status: text("status").notNull().default("confirmed"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("vault_events_wallet_idx").on(table.walletAddress)],
);

export const policyConfigs = pgTable("policy_configs", {
  network: text("network").primaryKey(), // mainnet | testnet
  enforcementMode: text("enforcement_mode").notNull().default("server-enforced"),
  dailyCapUsdc: numeric("daily_cap_usdc", { precision: 18, scale: 7 }).notNull().default("5.0000000"),
  perTxCapUsdc: numeric("per_tx_cap_usdc", { precision: 18, scale: 7 }).notNull().default("2.0000000"),
  maxFeeBps: integer("max_fee_bps").notNull().default(50),
  minReserveUsdc: numeric("min_reserve_usdc", { precision: 18, scale: 7 }).notNull().default("0.0500000"),
  approvedDestinations: jsonb("approved_destinations").notNull().default([]),
  paused: boolean("paused").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
