# Darcy

> **Pay per token on Stellar. Put your idle USDC yield toward every AI session.**

**Darcy** combines **Wild 4B** (pay-per-token AI streaming via off-chain Ed25519 MPP vouchers with single-TX Stellar settlement), **Wild 4C** (policy-enforced cross-chain treasury rebalancing across Circle CCTP V2 and Axelar GMP), and **Dual-Yield Vaults** on **Stellar Testnet (Protocol 30 "Bell")** using **official Circle Testnet USDC** (`USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) with **0% inference markup**.

---

## Live Deployments (Stellar Testnet + Base Sepolia Receiver)

| Component | Contract ID / Address | Explorer |
|---|---|---|
| **`darcy-vault`** (Dual-Yield Vault) | `CD67GYGCCLR2ZGIVPNSXKASUTH6T6VJ6ZXZJJXWKHYJLPQJ3AUJ4YRNJ` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CD67GYGCCLR2ZGIVPNSXKASUTH6T6VJ6ZXZJJXWKHYJLPQJ3AUJ4YRNJ) |
| **`darcy-channel`** (4B MPP Streaming) | `CDTENC3MJAOARJVUDS6AAU6SJQF2UKYCPC372GFAVDXEKHS5XMC5HZW6` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CDTENC3MJAOARJVUDS6AAU6SJQF2UKYCPC372GFAVDXEKHS5XMC5HZW6) |
| **`darcy-policy`** (4C Spending Policy) | `CCYYRNRQ5NZSIRIOZJ2R5SXMIB5IB6H2YWW6PQL3YXIKVPYYMLFNZNWK` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CCYYRNRQ5NZSIRIOZJ2R5SXMIB5IB6H2YWW6PQL3YXIKVPYYMLFNZNWK) |
| **`darcy-gmp`** (Atomic Axelar Dispatcher) | `CB233JICW2NYO45YEK5FCHTBS3SLYQJ72LTELXAJCOZQVSQZU2NUOAER` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CB233JICW2NYO45YEK5FCHTBS3SLYQJ72LTELXAJCOZQVSQZU2NUOAER) |
| **`DarcyAxelarReceiver`** (Base Sepolia EVM) | `0xfb3f8be1b3079f12582597b5faadc39b66621504` | [BaseScan Sepolia](https://sepolia.basescan.org/address/0xfb3f8be1b3079f12582597b5faadc39b66621504) |
| **Circle Testnet USDC SAC** | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |

---

## Verified Two-Sided On-Chain Transaction Proofs (EVM + SVM + Axelar GMP)

| Proof | Description | Verifiable Explorer Links |
|---|---|---|
| **Circle CCTP V2 · Stellar → Base Sepolia (EVM)** | **2.00 Circle USDC** burned on Stellar (Domain 27) & minted on Base Sepolia (Domain 6) + `darcy-policy::mark_settled(Confirmed)` | [Stellar Burn](https://stellar.expert/explorer/testnet/tx/92b5f2ecb01184cc5df72af2c127a0217372bdb93851fcabd34c3eb8f67c1001) · [BaseScan Mint](https://sepolia.basescan.org/tx/0x5504cc8eb0ac199ca2f4e2413339fd27c0c6bfc35e16d965181c28155482baea) · [Policy Confirmed](https://stellar.expert/explorer/testnet/tx/6a83c86f6345cbe6a733edf8fb3530b0ff82e86c737dfa89fbdf57591cb41ff4) |
| **Circle CCTP V2 · Stellar → Solana Devnet (SVM)** | **2.00 Circle USDC** burned on Stellar (Domain 27) & minted on Solana Devnet (Domain 5) to ATA `2kPkiv5brz...o1B7` | [Stellar Burn](https://stellar.expert/explorer/testnet/tx/5d80ff9533b21bd9e86c02b3b4ab09e0b9d1252eff5f3a0aa49511975b4c4c46) · [Solscan Devnet Mint](https://solscan.io/tx/5dBE7RKTN2UzKFVsRJqchT4yRtATkN4Fhxa7EYH6hUbp1mu4dgaAvVoQmh9i624GwDQtvGG87hvEecxt7B4mV9BZ?cluster=devnet) |
| **Circle CCTP V2 · Stellar → Arbitrum Sepolia (EVM)** | **1.50 Circle USDC** burned on Stellar (Domain 27) & minted on Arbitrum Sepolia (Domain 3) | [Stellar Burn](https://stellar.expert/explorer/testnet/tx/5df0b7ac2062f773e72de3e91150ad5563ed304c2dd06c9c9d30a0ce03354a87) · [Arbiscan Mint](https://sepolia.arbiscan.io/tx/0xe38b80bb3817aa99ff52899580e54d90613e55808eb0174c57c6a50ac5f9f265) |
| **Axelar GMP · Stellar → Base Sepolia (`EXECUTED`)** | Atomic `darcy-gmp::send_with_gas` (5 XLM gas paid in same TX) → verified & **executed** on `DarcyAxelarReceiver` emitting `EscrowAuthorized` | [Stellar TX](https://stellar.expert/explorer/testnet/tx/b4f811e1d32712db63436e438f8f51781b609575b330c569265f2ee78fbc6128) · [Axelarscan](https://testnet.axelarscan.io/gmp/b4f811e1d32712db63436e438f8f51781b609575b330c569265f2ee78fbc6128) · [BaseScan Executed](https://sepolia.basescan.org/tx/0x4a13c73d1f14c6b0b5d60a2d46da364b68245a282965fb360d8aded9e29d8e7e) |
| **Circle CCTP V2 · Stellar → Polygon Amoy (EVM)** | **1.50 Circle USDC** burned on Stellar (Domain 27) & minted on Polygon Amoy (Domain 7) | [Stellar Burn](https://stellar.expert/explorer/testnet/tx/18a8bbbe9e5506a74ad1e37492f530ec122d9eca1ee662a62b657ab148122955) · [PolygonScan Mint](https://amoy.polygonscan.com/tx/0x38b5082069dae31225aaf41e7f64d436cc7c383cf5438895ea78edc051f60366) |
| **4B MPP Ed25519 Channel Open & Settle** | 1.00 Circle USDC channel opened & settled in 1 TX with native Ed25519 verification (0.012 USDC paid, 0.988 USDC refunded) | [Channel Open](https://stellar.expert/explorer/testnet/tx/3a0a20d81cc0c2317ad577e239c6160c639c95957c16fe50f06ff276b1000171) · [Channel Settle](https://stellar.expert/explorer/testnet/tx/32bb25cdbd90a65ad9461d10bb4012983c0dde0388df9fc7f3283c7f24583345) |
| **Dual-Yield Vault Deposits & Yield** | Isolated `UserVault` (15 USDC + 0.25 yield) & `OperatorFloatVault` (15 USDC + 0.50 yield) | [User Deposit](https://stellar.expert/explorer/testnet/tx/adc7eb0142a54ce30012767f4dba69e4df7c6498e49ab3408695651c43c77241) · [Operator Deposit](https://stellar.expert/explorer/testnet/tx/1f72055360f9289a27f1e44147578b35cff27f87f54044ce9139baef0f69be6f) |
| **Adversarial Refusals (`darcy-policy`)** | Live on-chain refusals verified: `#12` PerTxCap, `#13` UnapprovedDest, `#14` BridgeFeeTooHigh, `#15` ReserveBreached | Inspect in `/treasury` Public Books & `/verify` |

---

## 60-Second Judge Verification Guide

1. **Open `/verify`** — Inspect all 4 deployed Stellar Testnet Contract IDs + Base Sepolia `DarcyAxelarReceiver`, live Soroban state, 4B MPP settlement receipts, confirmed two-sided EVM + SVM CCTP and Axelar GMP proofs, and adversarial policy refusals.
2. **Open `/models`** (no wallet required) — Browse live, unmocked multi-provider quotes from **BlockRun**, **Venice AI**, and **LibertAI** (plus **OpenRouter** benchmark), toggle between **`1M in / 1M out`** and **`1K in / 1K out`**, compare dynamic brand logos, and see live 4-chain relayer liquidity status (`Ready` vs `Low Balance`).
3. **Stream Real LLM Tokens** — Connect a wallet, open **Models → API Setup**, issue a scoped session token, and call `/v1/chat/completions`. Real SSE tokens stream directly from BlockRun's open-weight models at **0% Darcy markup**, and the receipt appears under **Vault → Sessions**.
4. **Inspect `/vault` & `/treasury`** — View interactive receipt-driven yield usage charts, isolated `UserVault` vs `OperatorFloatVault` balances, read-only on-chain `darcy-policy` rules, live 4-chain relayer balances, and Public Books explorer links.

---

## Local Development & Testing

```bash
# 1. Run all 29 Soroban Rust contract unit & adversarial tests
cd contracts && cargo test --workspace

# 2. Run TypeScript typecheck & Vitest suite (19 tests)
npm run test
npx vitest run

# 3. Build & start Next.js app
npm run build
npm run dev
```

See [`LIMITATIONS.md`](./LIMITATIONS.md) for transparent testnet scope and disclosures.
