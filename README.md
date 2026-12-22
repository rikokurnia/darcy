# Darcy

> **Pay per token on Stellar. Put your idle USDC yield toward every AI session.**

**Darcy** combines **Wild 4B** (pay-per-token AI streaming via off-chain Ed25519 MPP vouchers with single-TX Stellar settlement), **Wild 4C** (policy-enforced cross-chain treasury rebalancing across Circle CCTP V2 and Axelar GMP), and **Dual-Yield Vaults** on **Stellar Testnet (Protocol 30 "Bell")** using **official Circle Testnet USDC** (`USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) with **0% inference markup**.

---

## Live Stellar Testnet Deployments (Protocol 30 "Bell")

| Component | Contract ID / Address | Explorer |
|---|---|---|
| **`darcy-vault`** (Dual-Yield Vault) | `CD67GYGCCLR2ZGIVPNSXKASUTH6T6VJ6ZXZJJXWKHYJLPQJ3AUJ4YRNJ` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CD67GYGCCLR2ZGIVPNSXKASUTH6T6VJ6ZXZJJXWKHYJLPQJ3AUJ4YRNJ) |
| **`darcy-channel`** (4B MPP Streaming) | `CDTENC3MJAOARJVUDS6AAU6SJQF2UKYCPC372GFAVDXEKHS5XMC5HZW6` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CDTENC3MJAOARJVUDS6AAU6SJQF2UKYCPC372GFAVDXEKHS5XMC5HZW6) |
| **`darcy-policy`** (4C Spending Policy) | `CCYYRNRQ5NZSIRIOZJ2R5SXMIB5IB6H2YWW6PQL3YXIKVPYYMLFNZNWK` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CCYYRNRQ5NZSIRIOZJ2R5SXMIB5IB6H2YWW6PQL3YXIKVPYYMLFNZNWK) |
| **Circle Testnet USDC SAC** | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| **Circle CCTP V2 TokenMessengerMinter** | `CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP) |
| **Axelar Stellar Testnet Gateway** | `CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3) |

---

## Verified On-Chain Transaction Proofs

| Proof | Description | Transaction / Explorer |
|---|---|---|
| **User Vault Deposit (15 Circle USDC)** | Real Circle Testnet USDC deposited into `PoolKind::User` | [`adc7eb01…`](https://stellar.expert/explorer/testnet/tx/adc7eb0142a54ce30012767f4dba69e4df7c6498e49ab3408695651c43c77241) |
| **Operator Float Deposit (15 Circle USDC)** | Isolated operator float deposited into `PoolKind::Operator` | [`1f720553…`](https://stellar.expert/explorer/testnet/tx/1f72055360f9289a27f1e44147578b35cff27f87f54044ce9139baef0f69be6f) |
| **Real Yield Accrual (User + Operator)** | Separate Circle USDC yield distributions | [`b4b4ae1a…`](https://stellar.expert/explorer/testnet/tx/b4b4ae1a46109bae158d7019dc31102b28a23285b96af9c4c9f55e90daf44d93) · [`c5870d14…`](https://stellar.expert/explorer/testnet/tx/c5870d14f6374ac4e303839418efe9d23cc2e5e62526317bcb1ebd4ca43f1036) |
| **4B MPP Channel Open (1.00 Circle USDC)** | Channel `67ed581a…` opened on `darcy-channel` | [`3a0a20d8…`](https://stellar.expert/explorer/testnet/tx/3a0a20d81cc0c2317ad577e239c6160c639c95957c16fe50f06ff276b1000171) |
| **4B MPP Ed25519 Settlement (1 TX)** | Verified Ed25519 voucher (0.012 USDC paid, 0.988 USDC refunded) | [`32bb25cd…`](https://stellar.expert/explorer/testnet/tx/32bb25cdbd90a65ad9461d10bb4012983c0dde0388df9fc7f3283c7f24583345) |
| **4C Policy Authorization** | `darcy-policy::authorize_rebalance` for Base Sepolia CCTP | [`398a481a…`](https://stellar.expert/explorer/testnet/tx/398a481a30a7a579a388d3385efa9e7c34dd77e897058a85636ea30425a8c657) |
| **Circle CCTP V2 Burn (Domain 27 → 6)** | 2.00 Circle USDC burned on Stellar + Iris Sandbox attestation `complete` | [`92b5f2ec…`](https://stellar.expert/explorer/testnet/tx/92b5f2ecb01184cc5df72af2c127a0217372bdb93851fcabd34c3eb8f67c1001) |
| **Axelar GMP Cross-Chain Call** | `pay_gas` + `call_contract` Stellar Testnet → `base-sepolia` | [`700d3a5c…`](https://stellar.expert/explorer/testnet/tx/700d3a5c8e32bcd41de0d8533b15b6663ca3de952fc20340387b9660e3f08e91) · [Axelarscan](https://testnet.axelarscan.io/gmp/700d3a5c8e32bcd41de0d8533b15b6663ca3de952fc20340387b9660e3f08e91) |
| **Adversarial Refusals (`darcy-policy`)** | On-chain refusals verified live: `#12` PerTxCap, `#13` UnapprovedDest, `#14` BridgeFeeTooHigh, `#15` ReserveBreached | Verified in `/treasury` Public Books & `/verify` |

---

## 60-Second Judge Verification Guide

1. **Open `/verify`** — Inspect all 3 deployed Stellar Testnet Contract IDs, live Soroban RPC state, 4B MPP settlement receipts, CCTP + Axelar cross-chain proofs, and controlled adversarial refusal proofs.
2. **Open `/models`** (no wallet required) — Browse live, real-time multi-provider quotes pulled directly from **BlockRun**, **Venice AI**, and **LibertAI** (with **OpenRouter** benchmark reference) across **Base, Solana, Arbitrum, and Polygon**, with dynamic brand SVG logos mapped in real time.
3. **Issue a Scoped Credential & Stream Real LLM Tokens** — Click **Connect Wallet** (Freighter or Testnet Inspect mode), open **Models → API Setup**, issue a scoped session token, and run the copyable `cURL` snippet against `/v1/chat/completions`. Real SSE tokens stream directly from BlockRun's verified open-weight models at **0% Darcy markup**, and the settled receipt appears immediately under **Vault → Sessions**.
4. **Inspect `/vault` & `/treasury`** — Verify isolated `UserVault` vs `OperatorFloatVault` balances, live `darcy-policy` spending caps, 4-chain balances, and Public Books explorer links.

---

## Local Development & Testing

```bash
# 1. Run all 28 Soroban Rust contract unit & adversarial tests
cd contracts && cargo test --workspace

# 2. Run TypeScript typecheck & Vitest suite (17 tests)
npm run test
npx vitest run

# 3. Build & start Next.js app
npm run build
npm run dev
```

See [`LIMITATIONS.md`](./LIMITATIONS.md) for transparent testnet scope and disclosures.
