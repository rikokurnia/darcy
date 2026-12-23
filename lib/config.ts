// Official verified Stellar Testnet & Mainnet (Protocol 30 "Bell") + cross-chain constants.
// Darcy contracts are loaded from environment variables per network.

export type NetworkMode = "testnet" | "mainnet";

export function parseNetwork(raw?: string | null): NetworkMode {
  const v = (raw || "").trim().toLowerCase();
  return v === "mainnet" || v === "public" ? "mainnet" : "testnet";
}

export const STELLAR_NETWORKS = {
  testnet: {
    network: "testnet" as const,
    label: "Stellar Testnet",
    networkPassphrase: "Test SDF Network ; September 2015",
    rpcUrl: process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org",
    horizonUrl: process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org",
    friendbotUrl: "https://friendbot.stellar.org",
    explorerBase: "https://stellar.expert/explorer/testnet",
    usdcCode: "USDC",
    usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    xlmSac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    blendPool: "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF",
    cctpDomain: 27,
    cctpTokenMessengerMinter: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
    cctpMessageTransmitter: "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
    cctpForwarder: "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
    irisApiUrl: "https://iris-api-sandbox.circle.com",
    axelarChainName: "stellar-2026-q1-2",
    axelarGateway: "CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3",
    axelarGasService: "CCLZOCGHHC6F6JCZHEUP53LDQHRBPPCNRYXOVFZFS3O63OGRC47CKCGV",
  },
  mainnet: {
    network: "mainnet" as const,
    label: "Stellar Mainnet",
    networkPassphrase: "Public Global Stellar Network ; September 2015",
    rpcUrl: process.env.STELLAR_MAINNET_RPC_URL || "https://mainnet.sorobanrpc.com",
    horizonUrl: process.env.STELLAR_MAINNET_HORIZON_URL || "https://horizon.stellar.org",
    friendbotUrl: "",
    explorerBase: "https://stellar.expert/explorer/public",
    usdcCode: "USDC",
    usdcIssuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    usdcSac: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
    xlmSac: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
    blendPool: "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD",
    cctpDomain: 27,
    cctpTokenMessengerMinter: "CAE2G5Z77UP7GYPYGFOWFGW7C7J6I4YP2AFGSADRKQY62SYUFLPNFTXL",
    cctpMessageTransmitter: "CACMENFFJPJMSDAJQLX4R7K3SFZIW2LJSE3R2UMLGSWHFHS353FVXAZV",
    cctpForwarder: "CBZL2IH7F6BIDAA3WBNXYKIXSATJGMSW7K5P5MJ6STX5RXN47TZJDF5T",
    irisApiUrl: "https://iris-api.circle.com",
    axelarChainName: "stellar",
    axelarGateway: "",
    axelarGasService: "",
  },
} as const;

// Backwards-compatible default export (Testnet)
export const STELLAR_CONFIG = {
  ...STELLAR_NETWORKS.testnet,
  blendTestnetPool: STELLAR_NETWORKS.testnet.blendPool,
  blendTestnetUsdc: "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
  irisSandboxUrl: STELLAR_NETWORKS.testnet.irisApiUrl,
  layerZeroTestnetEid: 40600,
  layerZeroMainnetEid: 30600,
};

export function getStellarConfig(network: NetworkMode = "testnet") {
  return STELLAR_NETWORKS[network];
}

export const CROSS_CHAIN_BY_NETWORK = {
  testnet: {
    Base: {
      networkName: "Base Sepolia",
      testnetName: "Base Sepolia",
      chainId: 84532,
      cctpDomain: 6,
      axelarChain: "base-sepolia",
      rpcUrl: process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
      usdcAddress: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
      cctpTokenMessengerV2: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
      cctpMessageTransmitterV2: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
      explorerTxBase: "https://sepolia.basescan.org/tx/",
      explorerTxSuffix: "",
      explorerAddressBase: "https://sepolia.basescan.org/address/",
    },
    Solana: {
      networkName: "Solana Devnet",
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
      networkName: "Arbitrum Sepolia",
      testnetName: "Arbitrum Sepolia",
      chainId: 421614,
      cctpDomain: 3,
      axelarChain: "arbitrum-sepolia",
      rpcUrl: process.env.ARBITRUM_SEPOLIA_RPC_URL || "https://sepolia-rollup.arbitrum.io/rpc",
      usdcAddress: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d",
      cctpTokenMessengerV2: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
      cctpMessageTransmitterV2: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
      explorerTxBase: "https://sepolia.arbiscan.io/tx/",
      explorerTxSuffix: "",
      explorerAddressBase: "https://sepolia.arbiscan.io/address/",
    },
    Polygon: {
      networkName: "Polygon Amoy",
      testnetName: "Polygon Amoy",
      chainId: 80002,
      cctpDomain: 7,
      axelarChain: "polygon-sepolia",
      rpcUrl: process.env.POLYGON_AMOY_RPC_URL || "https://polygon-amoy-bor-rpc.publicnode.com",
      usdcAddress: "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582",
      cctpTokenMessengerV2: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
      cctpMessageTransmitterV2: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
      explorerTxBase: "https://amoy.polygonscan.com/tx/",
      explorerTxSuffix: "",
      explorerAddressBase: "https://amoy.polygonscan.com/address/",
    },
  },
  mainnet: {
    Base: {
      networkName: "Base",
      testnetName: "Base Mainnet",
      chainId: 8453,
      cctpDomain: 6,
      axelarChain: "base",
      rpcUrl: process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org",
      usdcAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      cctpTokenMessengerV2: "0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d",
      cctpMessageTransmitterV2: "0x81D40F21F12A8F0E3252Bccb954D722d4c464B64",
      explorerTxBase: "https://basescan.org/tx/",
      explorerTxSuffix: "",
      explorerAddressBase: "https://basescan.org/address/",
    },
    Solana: {
      networkName: "Solana",
      testnetName: "Solana Mainnet",
      chainId: 0,
      cctpDomain: 5,
      axelarChain: "solana",
      rpcUrl: process.env.SOLANA_MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com",
      usdcAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      explorerTxBase: "https://solscan.io/tx/",
      explorerTxSuffix: "",
      explorerAddressBase: "https://solscan.io/account/",
    },
    Arbitrum: {
      networkName: "Arbitrum One",
      testnetName: "Arbitrum One",
      chainId: 42161,
      cctpDomain: 3,
      axelarChain: "arbitrum",
      rpcUrl: process.env.ARBITRUM_MAINNET_RPC_URL || "https://arb1.arbitrum.io/rpc",
      usdcAddress: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
      cctpTokenMessengerV2: "0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d",
      cctpMessageTransmitterV2: "0x81D40F21F12A8F0E3252Bccb954D722d4c464B64",
      explorerTxBase: "https://arbiscan.io/tx/",
      explorerTxSuffix: "",
      explorerAddressBase: "https://arbiscan.io/address/",
    },
    Polygon: {
      networkName: "Polygon PoS",
      testnetName: "Polygon PoS",
      chainId: 137,
      cctpDomain: 7,
      axelarChain: "polygon",
      rpcUrl: process.env.POLYGON_MAINNET_RPC_URL || "https://polygon-bor-rpc.publicnode.com",
      usdcAddress: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
      cctpTokenMessengerV2: "0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d",
      cctpMessageTransmitterV2: "0x81D40F21F12A8F0E3252Bccb954D722d4c464B64",
      explorerTxBase: "https://polygonscan.com/tx/",
      explorerTxSuffix: "",
      explorerAddressBase: "https://polygonscan.com/address/",
    },
  },
} as const;

export const CROSS_CHAIN_DESTINATIONS = CROSS_CHAIN_BY_NETWORK.testnet;
export type SupportedChain = keyof typeof CROSS_CHAIN_DESTINATIONS;

export function getCrossChainDestinations(network: NetworkMode = "testnet") {
  return CROSS_CHAIN_BY_NETWORK[network];
}

export function getDeployedContracts(network: NetworkMode = "testnet") {
  if (network === "mainnet") {
    return {
      vaultContractId: process.env.NEXT_PUBLIC_MAINNET_DARCY_VAULT_CONTRACT_ID || "",
      channelContractId: process.env.NEXT_PUBLIC_MAINNET_DARCY_CHANNEL_CONTRACT_ID || "",
      policyContractId: process.env.NEXT_PUBLIC_MAINNET_DARCY_POLICY_CONTRACT_ID || "",
      gmpContractId: "",
      operatorAddress: process.env.NEXT_PUBLIC_MAINNET_OPERATOR_STELLAR_ADDRESS || "",
      agentAddress: process.env.NEXT_PUBLIC_MAINNET_OPERATOR_STELLAR_ADDRESS || "",
      evmRelayerAddress: process.env.NEXT_PUBLIC_MAINNET_EVM_RELAYER_ADDRESS || "",
      solanaRelayerAddress: process.env.NEXT_PUBLIC_MAINNET_SOLANA_RELAYER_ADDRESS || "",
      axelarReceiverAddress: "",
    };
  }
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

export function stellarTxUrl(hash: string, network: NetworkMode = "testnet") {
  return `${STELLAR_NETWORKS[network].explorerBase}/tx/${hash}`;
}

export function stellarContractUrl(contractId: string, network: NetworkMode = "testnet") {
  return `${STELLAR_NETWORKS[network].explorerBase}/contract/${contractId}`;
}

export function stellarAccountUrl(address: string, network: NetworkMode = "testnet") {
  return `${STELLAR_NETWORKS[network].explorerBase}/account/${address}`;
}

export function solanaDevnetTxUrl(sig: string) {
  return `https://solscan.io/tx/${sig}?cluster=devnet`;
}

export function axelarscanUrl(txHash: string, network: NetworkMode = "testnet") {
  return network === "mainnet"
    ? `https://axelarscan.io/gmp/${txHash}`
    : `https://testnet.axelarscan.io/gmp/${txHash}`;
}
