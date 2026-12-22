// Official verified Stellar Testnet (Protocol 30 "Bell") & cross-chain constants.
// Contract IDs for Darcy contracts are loaded from environment variables after deployment.

export const STELLAR_CONFIG = {
  network: "testnet" as const,
  networkPassphrase: "Test SDF Network ; September 2015",
  rpcUrl: process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org",
  horizonUrl: process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
  explorerBase: "https://stellar.expert/explorer/testnet",
  // Official Circle Testnet USDC (7 decimals on Stellar)
  usdcCode: "USDC",
  usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  xlmSac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  // Blend Protocol V2 Testnet Pool (used for live APY reference; uses Blend testnet USDC issuer)
  blendTestnetPool: "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF",
  blendTestnetUsdc: "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
  // Circle CCTP V2 on Stellar Testnet (Domain 27)
  cctpDomain: 27,
  cctpTokenMessengerMinter: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
  cctpMessageTransmitter: "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
  cctpForwarder: "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
  irisSandboxUrl: "https://iris-api-sandbox.circle.com",
  // Axelar GMP on Stellar Testnet
  axelarChainName: "stellar-2026-q1-2",
  axelarGateway: "CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3",
  axelarGasService: "CCLZOCGHHC6F6JCZHEUP53LDQHRBPPCNRYXOVFZFS3O63OGRC47CKCGV",
  // LayerZero V2 Stellar Testnet EID (USDT0 is mainnet-only at EID 30600)
  layerZeroTestnetEid: 40600,
  layerZeroMainnetEid: 30600,
};

export const CROSS_CHAIN_DESTINATIONS = {
  Base: {
    testnetName: "Base Sepolia",
    chainId: 84532,
    cctpDomain: 6,
    axelarChain: "base-sepolia",
    rpcUrl: process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
    usdcAddress: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    cctpMessageTransmitterV2: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
    axelarGateway: "0xe432150cce91c13a887f7D836923d5597adD8E31",
    explorerTxBase: "https://sepolia.basescan.org/tx/",
    explorerAddressBase: "https://sepolia.basescan.org/address/",
  },
  Solana: {
    testnetName: "Solana Devnet",
    chainId: 0,
    cctpDomain: 5,
    axelarChain: "solana-devnet",
    rpcUrl: process.env.SOLANA_DEVNET_RPC_URL || "https://api.devnet.solana.com",
    usdcAddress: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
    explorerTxBase: "https://solscan.io/tx/",
    explorerTxSuffix: "?cluster=devnet",
    explorerAddressBase: "https://solscan.io/account/",
  },
  Arbitrum: {
    testnetName: "Arbitrum Sepolia",
    chainId: 421614,
    cctpDomain: 3,
    axelarChain: "arbitrum-sepolia",
    rpcUrl: process.env.ARBITRUM_SEPOLIA_RPC_URL || "https://sepolia-rollup.arbitrum.io/rpc",
    usdcAddress: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d",
    cctpMessageTransmitterV2: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
    axelarGateway: "0xe1cE95479C84e9809269227C7F8524aE051Ae77a",
    explorerTxBase: "https://sepolia.arbiscan.io/tx/",
    explorerAddressBase: "https://sepolia.arbiscan.org/address/",
  },
  Polygon: {
    testnetName: "Polygon Amoy",
    chainId: 80002,
    cctpDomain: 7,
    axelarChain: "polygon-sepolia",
    rpcUrl: process.env.POLYGON_AMOY_RPC_URL || "https://polygon-amoy-bor-rpc.publicnode.com",
    usdcAddress: "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582",
    cctpMessageTransmitterV2: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
    axelarGateway: "0xe432150cce91c13a887f7D836923d5597adD8E31",
    explorerTxBase: "https://amoy.polygonscan.com/tx/",
    explorerAddressBase: "https://amoy.polygonscan.com/address/",
  },
} as const;

export type SupportedChain = keyof typeof CROSS_CHAIN_DESTINATIONS;

export function getDeployedContracts() {
  return {
    vaultContractId: process.env.NEXT_PUBLIC_DARCY_VAULT_CONTRACT_ID || "",
    channelContractId: process.env.NEXT_PUBLIC_DARCY_CHANNEL_CONTRACT_ID || "",
    policyContractId: process.env.NEXT_PUBLIC_DARCY_POLICY_CONTRACT_ID || "",
    gmpContractId: process.env.NEXT_PUBLIC_DARCY_GMP_CONTRACT_ID || "",
    operatorAddress: process.env.NEXT_PUBLIC_OPERATOR_STELLAR_ADDRESS || "",
    agentAddress: process.env.NEXT_PUBLIC_AGENT_STELLAR_ADDRESS || "",
    evmRelayerAddress: process.env.NEXT_PUBLIC_EVM_RELAYER_ADDRESS || "",
    solanaRelayerAddress: process.env.NEXT_PUBLIC_SOLANA_RELAYER_ADDRESS || "",
    axelarReceiverAddress: process.env.NEXT_PUBLIC_AXELAR_RECEIVER_ADDRESS || "",
  };
}

export function solanaDevnetTxUrl(sig: string) {
  return `https://solscan.io/tx/${sig}?cluster=devnet`;
}

export function stellarTxUrl(hash: string) {
  return `${STELLAR_CONFIG.explorerBase}/tx/${hash}`;
}

export function stellarContractUrl(contractId: string) {
  return `${STELLAR_CONFIG.explorerBase}/contract/${contractId}`;
}

export function axelarscanUrl(txHash: string) {
  return `https://testnet.axelarscan.io/gmp/${txHash}`;
}
