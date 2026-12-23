<div align="center">

<img src="public/marks/darcy.webp" alt="Darcy — Stellar AI inference payment router and dual-yield vault" width="180">

# Darcy

**Pay per token on Stellar. Put your idle USDC yield toward every AI session.**

A dual-network (Stellar Mainnet & Testnet) AI inference payment router, pay-per-token streaming gateway, and policy-enforced cross-chain treasury. Deposit USDC once on Stellar—your idle balance earns yield that pays for AI inference first, Darcy routes each prompt to the lowest-cost provider across Base, Solana, Arbitrum, and Polygon at **0% markup**, and an owner-bounded treasury agent rebalances liquidity across chains automatically.

[![Network](https://img.shields.io/badge/Stellar-Mainnet_%26_Testnet-0E7490?style=flat-square)](https://darrcy.vercel.app/verify)
[![Protocol](https://img.shields.io/badge/Protocol_30-Bell-115E59?style=flat-square)](#on-chain-payment--treasury-evidence)
[![Soroban](https://img.shields.io/badge/Soroban-4_Rust_Contracts-0F766E?style=flat-square)](#live-stellar-testnet-contracts--two-sided-proofs)
[![Cross-Chain](https://img.shields.io/badge/Rails-CCTP_V2_%2B_Axelar_GMP_%2B_MPP-0284C7?style=flat-square)](#how-darcy-works)
[![Tests](https://img.shields.io/badge/Tests-72_TS_%2B_29_Rust_Passing-16A34A?style=flat-square)](#testing-and-verification)

[Open Darcy](https://darrcy.vercel.app) · [Demo video](https://youtu.be/VIDEO_DEMO_LINK_HERE) · [Live verification](https://darrcy.vercel.app/verify) · [Judge walkthrough](#judge-walkthrough) · [How Darcy works](#how-darcy-works) · [On-chain evidence](#on-chain-payment--treasury-evidence) · [Run locally](#run-locally)

</div>

## Project overview

### The problem

Developers and autonomous AI agents paying for LLM inference with crypto hit three compounding frictions:

1. **Idle prepaid balances & non-refundable lock-in:** Centralized gateways require upfront top-ups that sit at **0% yield**. OpenRouter's crypto top-up charges an ~**5% non-refundable fee**, and its programmatic crypto top-up endpoint (`POST /api/v1/credits/coinbase`) has been deprecated (`410 Gone`).
2. **Per-request on-chain settlement stalls streaming:** Standard one-shot x402 billing triggers an on-chain transaction on every API call (~5 s Stellar ledger latency), even though **76% of AI agent payments are under $0.30** (**98.6%** settled in USDC).
3. **Cross-chain provider fragmentation & steep markups:** Crypto-native inference providers live across separate chains (**Base, Solana, Arbitrum, Polygon** — e.g., *BlockRun*, *Venice AI*, *LibertAI*). Users either juggle multiple wallets and gas tokens or pay heavy gateway markups (up to **20%** on existing agent gateways).

### Our approach

**Darcy** unites **Wild 4B** (pay-per-token AI streaming via MPP), **Wild 4C** (policy-enforced cross-chain treasury rebalancing via Circle CCTP V2 and Axelar GMP), and **Dual-Yield Vaults** in a single OpenAI-compatible gateway with **0% inference markup**.

| Core feature | What Darcy does | Settlement rail & live proof |
|---|---|---|
| **Dual-Yield Vaults (Yield-First Billing)** | Strictly isolates **User Vault** deposits from **Operator Float**. Idle user USDC earns yield and automatically applies accrued yield **first** toward every AI session before touching principal; unused session reserves refund back to the vault. | **Mainnet:** Official **Blend V2 Fixed Pool** (`CAJJZS...BXBD`, live `0.05 USDC` supply TX). **Testnet:** Custom `darcy-vault` Soroban contract with strict `PoolKind` isolation. |
| **4B Pay-Per-Token AI Streaming (MPP)** | Streams live SSE tokens through OpenAI-compatible `/v1/chat/completions` and Codex CLI `/v1/responses` endpoints with scoped session tokens, off-chain Ed25519 cumulative vouchers, and single-TX Stellar settlement. | **Mainnet:** `@stellar/mpp` RFC HTTP `402` + SEP-41 Circle USDC charge TX + Base Mainnet x402 settlement (`$0.05/call` micro-cap). **Testnet:** `darcy-channel` 1-TX open & settle. |
| **4C Cross-Chain Treasury & Spending Policy** | Monitors operator balances across 4 destination chains and executes policy-checked batch refills under owner-defined guardrails (**Daily Cap**, **Per-Transfer Cap**, **Max Bridge Fee**, **Min Reserve**, **Approved Destinations**). | **Mainnet:** Bidirectional **Circle CCTP V2** (Arbitrum One ↔ Stellar ↔ Base) + fail-closed Postgres Policy Engine. **Testnet:** 4-chain CCTP V2 (EVM + SVM) + atomic **Axelar GMP** (`EXECUTED` on Base Sepolia) + `darcy-policy` on-chain refusals. |
| **Live Multi-Chain Model Router** | Queries unmocked live pricing and availability across **BlockRun**, **Venice AI**, **LibertAI**, and **OpenRouter** (benchmark) for 150+ models, factoring in real relayer liquidity (`Ready` vs `Low Balance`) and route fees before execution. | Live keyless catalog at `/models` (`GET /api/models`), **0% Darcy markup**, dynamic per-`1M` / per-`1K` token comparison. |

**Dual-network architecture:** Darcy runs live in **both Mainnet and Testnet** modes from the same UI switch (zero `"Pending deploy"` states):
- **Stellar Mainnet (Protocol-Native):** Integrates audited official protocols (**Blend V2 Fixed Pool**, **`@stellar/mpp`**, **Circle CCTP V2**, **Base Mainnet x402**) + fail-closed server-enforced Spending Policy (Neon Postgres) with **$0 extra custom contract deployment overhead**.
- **Stellar Testnet (Protocol 30 "Bell"):** Runs **4 custom Soroban Rust contracts** (`darcy-vault`, `darcy-channel`, `darcy-policy`, `darcy-gmp`) + **Base Sepolia** `DarcyAxelarReceiver` end-to-end on official **Circle Testnet USDC**.

**Team Darcy** · [rikokurnia](https://github.com/rikokurnia) · **Stellar Hacks: Full Orbit** (*Wild 4B + Wild 4C*)

---

## Demo video

> **Watch the walkthrough:** [Demo video — Darcy on Stellar Mainnet & Testnet](https://youtu.be/VIDEO_DEMO_LINK_HERE) *(placeholder — replace with final recording URL)*

---

## Hackathon alignment

Built for **Stellar Hacks: Full Orbit** (Wild 4B *Pay-per-Token AI Streaming via MPP* + Wild 4C *Cross-Chain Treasury Agent*), engineered directly against the 100-point SDF rubric (**Working Product 30 · Innovation 25 · Market Fit 25 · Code Quality 20**).

| Rubric pillar | Darcy implementation and verifiable evidence |
|---|---|
| **Working Product (30)** | Live dual-network deployment at [darrcy.vercel.app](https://darrcy.vercel.app) with **Mainnet \| Testnet** toggle, **5 live routes** (`/`, `/models`, `/vault`, `/treasury`, `/verify`), **4 Soroban Rust contracts**, **101 passing tests** (`72` TS + `29` Rust), and real committed Mainnet & Testnet Explorer proofs. |
| **Innovation (25)** | Economically couples **4B MPP streaming**, **4C multi-rail cross-chain treasury**, and **Dual-Yield Vaults** (user idle yield pays inference first; operator float yield offsets bridge fees) with **0% inference markup** and **policy-linked failover**. |
| **Market Fit (25)** | Drop-in OpenAI-compatible `/v1/chat/completions` and Codex CLI `/v1/responses` endpoints (`OPENAI_BASE_URL`), live unmocked catalog of **150+ models** across 4 chains, and 1-click Freighter / Varial wallet onboarding. |
| **Code Quality & Security (20)** | **72** TypeScript/Vitest unit & fail-closed security tests + **29** Soroban Rust unit & adversarial tests (`PoolIsolationViolation`, replay protection, cap/fee/destination refusals), atomic budget reservation, zero secrets in git, and full [LIMITATIONS.md](./LIMITATIONS.md) transparency. |

---

## Judge walkthrough

**Start at [darrcy.vercel.app/verify](https://darrcy.vercel.app/verify).** No wallet, faucet, or API key is required to audit all Mainnet and Testnet contracts, balances, and Explorer links in under 60 seconds.

| Step | Route | What to inspect |
|---|---|---|
| **1. Audit Mainnet & Testnet proofs** | `/verify` | Toggle **Mainnet \| Testnet** in the header. On **Mainnet**, verify the official Blend V2 Fixed Pool supply TX, `@stellar/mpp` Stellar charge TX, Base Mainnet x402 inference TXs, bidirectional Circle CCTP V2 proofs, and live server policy refusals. On **Testnet**, inspect all 4 Soroban Contract IDs, Base Sepolia `DarcyAxelarReceiver`, 5 confirmed EVM + SVM cross-chain proofs, and 4 on-chain `darcy-policy` refusals. |
| **2. Compare live multi-chain quotes** | `/models` | Browse 150+ live, unmocked models across **BlockRun (Base)**, **Venice AI (Solana)**, **LibertAI (Arbitrum/Polygon)**, and **OpenRouter** (benchmark). Switch between `1M in / 1M out` and `1K in / 1K out` pricing and check real-time 4-chain relayer readiness. |
| **3. Stream real LLM tokens** | `/models` → **API Setup** | Connect a wallet (or use Testnet demo mode), issue a scoped session token, and call `/v1/chat/completions` or `/v1/responses` (Codex CLI compatible). Real SSE tokens stream at **0% markup** and record a receipt in **Vault → Sessions**. |
| **4. Inspect Dual-Yield Vault** | `/vault` | On **Mainnet**, view live Blend V2 Fixed Pool position (`0.0500 USDC` / `429,775` bTokens) and live DefiLlama APY, with direct Freighter/Varial supply & withdraw. On **Testnet**, inspect isolated `UserVault` vs `OperatorFloatVault` balances and receipt-driven yield usage charts. |
| **5. Audit 4C Treasury & Public Books** | `/treasury` | Inspect live 4-chain relayer balances, active Spending Policy guardrails (`Daily Cap`, `Per-Tx Cap`, `Max Fee`, `Min Reserve`), and **Public Books** showing both confirmed cross-chain transfers and `Blocked` policy refusals with direct Explorer links. |

### Additional flows to try

- **Codex CLI via `/v1/responses`:** Open **Models → API Setup → Codex CLI**, issue a scoped Darcy session token, export `DARCY_SESSION_TOKEN`, and run Codex CLI directly against `https://darrcy.vercel.app/v1`.
- **Mainnet Freighter / Varial wallet:** Switch the header toggle to **Mainnet**, connect Freighter or Varial, and supply/withdraw real Circle Mainnet USDC directly against the official Blend V2 Fixed Pool.
- **RFC HTTP 402 `@stellar/mpp` challenge:** Send an unauthenticated paid request to `/v1/chat/completions` in Mainnet mode to observe a live RFC `HTTP 402` response with `WWW-Authenticate: Payment ...` headers for Stellar Mainnet settlement.

---

## How Darcy works

Darcy separates **fast per-token streaming** (off-chain Ed25519 vouchers / `@stellar/mpp` settled in 1 TX) from **policy-bounded cross-chain liquidity rebalancing** (batched across Circle CCTP V2 and Axelar GMP), while keeping idle USDC productive on Stellar.

```mermaid
sequenceDiagram
    participant U as User / AI Agent
    participant V as Yield Vault (Blend V2 / darcy-vault)
    participant G as Darcy Gateway & Router (4B MPP)
    participant T as Treasury & Policy Engine (4C)
    participant P as Cross-Chain Providers (Base / Sol / Arb / Poly)

    U->>V: Deposit USDC on Stellar (earns yield while idle)
    U->>G: Open session & stream (/v1/chat/completions or /v1/responses)
    G->>V: Apply accrued yield first, lock session budget
    G->>P: Route to lowest-cost pre-funded provider (0% markup)
    P-->>G: Live SSE token stream
    G-->>U: Stream tokens + accumulate signed MPP vouchers
    G->>V: Settle exact usage in 1 TX + auto-refund unused balance

    alt Operator chain balance below refill threshold
        T->>T: Check Policy (Daily Cap, Per-Tx, Max Fee, Min Reserve, Dest)
        alt Policy violation
            T-->>T: Fail closed — record Blocked refusal proof
        else Policy approved
            T->>P: Batch refill via Circle CCTP V2 (USDC) or Axelar GMP
            P-->>T: Two-sided burn + mint / execution proof in Public Books
        end
    end
```

**Safety & accounting invariants:**
- **Strict pool isolation:** `UserVault` (`PoolKind::User`) and `OperatorFloatVault` (`PoolKind::Operator`) never commingle; enforced by on-chain Soroban assertions (`PoolIsolationViolation #9`) and unit tests.
- **Fail-closed policy enforcement:** Mainnet treasury actions atomically reserve budget before signing and require operator approval before Mainnet payment execution; any cap, fee, reserve, or destination violation rejects and logs a `Blocked` refusal proof.
- **Micro-capped Mainnet inference:** Paid Mainnet x402 calls are hard-capped at `$0.05/call` to prevent relayer drainage.

---

## On-chain payment & treasury evidence

Every hash below points to a real, committed on-chain transaction verifiable independently on public block explorers.

### Live Stellar Mainnet & Cross-Chain Proofs

| Proof | Protocol / Rail | Verified On-Chain Details | Explorer Links |
|---|---|---|---|
| **Blend V2 Mainnet Yield Vault** | Official Blend V2 Fixed Pool | Pool `CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD` · Live **`0.0500 USDC`** supply (`429,775` bTokens, ledger `66141361`) | [Pool Contract](https://stellar.expert/explorer/public/contract/CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD) · [Supply TX](https://stellar.expert/explorer/public/tx/4c040faf759ef088020d200580e5fd20e98e7e9f4993be68dbce9b0cc7ea0ae7) |
| **`@stellar/mpp` Mainnet Payment (4B)** | `@stellar/mpp` SEP-41 Circle USDC | Live **`0.01 USDC`** Mainnet charge TX (ledger `66141389`) + live RFC `HTTP 402` `WWW-Authenticate: Payment` challenge | [Stellar Expert TX](https://stellar.expert/explorer/public/tx/b454c1c718a71b6e8d6e2b1fe682bbfd8826a9c6efe4b6872eb77291c2c4f2fe) |
| **Paid x402 Inference (Base Mainnet)** | Codex CLI `/v1/responses` + x402 | `openai/gpt-4o-mini` (`$0.002 USDC`, micro-capped `$0.05/call`) — Production E2E (`HTTP 200`, `Codex Mainnet x402 Verified`) + Direct gateway proof | [Production E2E TX](https://basescan.org/tx/0xe517742ab56a46185d5f648465fd9a897f4f4b449ab0663cf59cd626aa2da672) · [Gateway TX](https://basescan.org/tx/0xb99ed9feb499844a1e5f035ba5159537cfed035fa53c97ce42ccd406b5a9fd22) |
| **Circle CCTP V2 · Arbitrum One → Stellar** | Circle CCTP V2 (Mainnet) | **`0.90 USDC`** burned on Arbitrum One and minted natively on Stellar Mainnet (ledger `66140736`) | [Arbiscan Burn](https://arbiscan.io/tx/0x5959f4cddc7d5a538e86d93e02cfff620d137ab1dacab0bc70f41f762c42143d) · [Stellar Expert Mint](https://stellar.expert/explorer/public/tx/bd3e6e1a6a6dbebe996f02fcd47ff0ef9f3da2e7741810511568d5d4752c05cb) |
| **Circle CCTP V2 · Stellar → Base Mainnet** | Circle CCTP V2 (Mainnet) | **`0.28 USDC`** burned on Stellar Mainnet (ledger `66140784`) and minted natively on Base Mainnet | [Stellar Expert Burn](https://stellar.expert/explorer/public/tx/f992ce399b23d32352d4770b1232076d62218bf208f5ea9ba7f06aab0d9b8b9b) · [BaseScan Mint](https://basescan.org/tx/0xaddd0a41650563d208c026146cd914b3d6be1dd449014da14d1d6063d91579e9) |
| **Mainnet Spending Policy Engine (4C)** | Server-Enforced (Neon Postgres) | Daily Cap `$5.00`, Per-Tx `$2.00`, Max Fee `0.50%`, Min Reserve `$0.05` · **2 live `Blocked` refusals:** `#12 PerTxCapExceeded` (`10.00 > 2.00 USDC`), `#13 DestinationNotApproved` | Inspect live in [Mainnet `/treasury`](https://darrcy.vercel.app/treasury) & [`/verify`](https://darrcy.vercel.app/verify) |

> **Live Mainnet Relayer Balances (verified on-chain):** Stellar Mainnet `4.3893 XLM` + `0.0670 USDC` wallet + `0.0500 USDC` supplied in Blend V2 · Base Mainnet `0.276 USDC` + `0.000117 ETH` · Arbitrum One `0.250 USDC` + `0.000073 ETH` (gaslessly bootstrapped via EIP-3009).

---

### Live Stellar Testnet Contracts & Two-Sided Proofs

#### Deployed Contracts (Stellar Testnet Protocol 30 "Bell" + Base Sepolia)

| Component | Contract ID / Address | Explorer |
|---|---|---|
| **`darcy-vault`** (Dual-Yield Vault) | `CD67GYGCCLR2ZGIVPNSXKASUTH6T6VJ6ZXZJJXWKHYJLPQJ3AUJ4YRNJ` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CD67GYGCCLR2ZGIVPNSXKASUTH6T6VJ6ZXZJJXWKHYJLPQJ3AUJ4YRNJ) |
| **`darcy-channel`** (4B MPP Streaming) | `CDTENC3MJAOARJVUDS6AAU6SJQF2UKYCPC372GFAVDXEKHS5XMC5HZW6` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CDTENC3MJAOARJVUDS6AAU6SJQF2UKYCPC372GFAVDXEKHS5XMC5HZW6) |
| **`darcy-policy`** (4C Spending Policy) | `CCYYRNRQ5NZSIRIOZJ2R5SXMIB5IB6H2YWW6PQL3YXIKVPYYMLFNZNWK` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CCYYRNRQ5NZSIRIOZJ2R5SXMIB5IB6H2YWW6PQL3YXIKVPYYMLFNZNWK) |
| **`darcy-gmp`** (Atomic Axelar Dispatcher) | `CB233JICW2NYO45YEK5FCHTBS3SLYQJ72LTELXAJCOZQVSQZU2NUOAER` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CB233JICW2NYO45YEK5FCHTBS3SLYQJ72LTELXAJCOZQVSQZU2NUOAER) |
| **`DarcyAxelarReceiver`** (Base Sepolia EVM) | `0xfb3f8be1b3079f12582597b5faadc39b66621504` | [BaseScan Sepolia](https://sepolia.basescan.org/address/0xfb3f8be1b3079f12582597b5faadc39b66621504) |
| **Circle Testnet USDC SAC** | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |

#### Verified Two-Sided Testnet Proofs (EVM + SVM + Axelar GMP + 4B MPP + Policy Refusals)

| Proof | Description | Verifiable Explorer Links |
|---|---|---|
| **Circle CCTP V2 · Stellar → Base Sepolia (EVM)** | **2.00 Circle USDC** burned on Stellar (Domain 27) & minted on Base Sepolia (Domain 6) + `darcy-policy::mark_settled(Confirmed)` | [Stellar Burn](https://stellar.expert/explorer/testnet/tx/92b5f2ecb01184cc5df72af2c127a0217372bdb93851fcabd34c3eb8f67c1001) · [BaseScan Mint](https://sepolia.basescan.org/tx/0x5504cc8eb0ac199ca2f4e2413339fd27c0c6bfc35e16d965181c28155482baea) · [Policy Confirmed](https://stellar.expert/explorer/testnet/tx/6a83c86f6345cbe6a733edf8fb3530b0ff82e86c737dfa89fbdf57591cb41ff4) |
| **Circle CCTP V2 · Stellar → Solana Devnet (SVM)** | **2.00 Circle USDC** burned on Stellar (Domain 27) & minted on Solana Devnet (Domain 5) to ATA `2kPkiv5brz...o1B7` | [Stellar Burn](https://stellar.expert/explorer/testnet/tx/5d80ff9533b21bd9e86c02b3b4ab09e0b9d1252eff5f3a0aa49511975b4c4c46) · [Solscan Devnet Mint](https://solscan.io/tx/5dBE7RKTN2UzKFVsRJqchT4yRtATkN4Fhxa7EYH6hUbp1mu4dgaAvVoQmh9i624GwDQtvGG87hvEecxt7B4mV9BZ?cluster=devnet) |
| **Circle CCTP V2 · Stellar → Arbitrum Sepolia (EVM)** | **1.50 Circle USDC** burned on Stellar (Domain 27) & minted on Arbitrum Sepolia (Domain 3) | [Stellar Burn](https://stellar.expert/explorer/testnet/tx/5df0b7ac2062f773e72de3e91150ad5563ed304c2dd06c9c9d30a0ce03354a87) · [Arbiscan Mint](https://sepolia.arbiscan.io/tx/0xe38b80bb3817aa99ff52899580e54d90613e55808eb0174c57c6a50ac5f9f265) |
| **Circle CCTP V2 · Stellar → Polygon Amoy (EVM)** | **1.50 Circle USDC** burned on Stellar (Domain 27) & minted on Polygon Amoy (Domain 7) | [Stellar Burn](https://stellar.expert/explorer/testnet/tx/18a8bbbe9e5506a74ad1e37492f530ec122d9eca1ee662a62b657ab148122955) · [PolygonScan Mint](https://amoy.polygonscan.com/tx/0x38b5082069dae31225aaf41e7f64d436cc7c383cf5438895ea78edc051f60366) |
| **Axelar GMP · Stellar → Base Sepolia (`EXECUTED`)** | Atomic `darcy-gmp::send_with_gas` (5 XLM gas paid in same TX) → verified & **executed** on `DarcyAxelarReceiver` emitting `EscrowAuthorized` | [Stellar TX](https://stellar.expert/explorer/testnet/tx/b4f811e1d32712db63436e438f8f51781b609575b330c569265f2ee78fbc6128) · [Axelarscan](https://testnet.axelarscan.io/gmp/b4f811e1d32712db63436e438f8f51781b609575b330c569265f2ee78fbc6128) · [BaseScan Executed](https://sepolia.basescan.org/tx/0x4a13c73d1f4c6b0b5d60a2d46da364b68245a282965fb360d8aded9e29d8e7e) |
| **4B MPP Ed25519 Channel Open & Settle** | 1.00 Circle USDC channel opened & settled in 1 TX with native Ed25519 verification (`0.012 USDC` paid, `0.988 USDC` refunded) | [Channel Open](https://stellar.expert/explorer/testnet/tx/3a0a20d81cc0c2317ad577e239c6160c639c95957c16fe50f06ff276b1000171) · [Channel Settle](https://stellar.expert/explorer/testnet/tx/32bb25cdbd90a65ad9461d10bb4012983c0dde0388df9fc7f3283c7f24583345) |
| **Dual-Yield Vault Deposits & Yield** | Isolated `UserVault` (`15 USDC` + `0.25` yield) & `OperatorFloatVault` (`15 USDC` + `0.50` yield) | [User Deposit](https://stellar.expert/explorer/testnet/tx/adc7eb0142a54ce30012767f4dba69e4df7c6498e49ab3408695651c43c77241) · [Operator Deposit](https://stellar.expert/explorer/testnet/tx/1f72055360f9289a27f1e44147578b35cff27f87f54044ce9139baef0f69be6f) |
| **On-Chain Adversarial Refusals (`darcy-policy`)** | Live on-chain refusals verified: `#12` PerTxCap, `#13` UnapprovedDest, `#14` BridgeFeeTooHigh, `#15` ReserveBreached | Inspect in [`/treasury`](https://darrcy.vercel.app/treasury) Public Books & [`/verify`](https://darrcy.vercel.app/verify) |

---

## Technical architecture

```mermaid
flowchart LR
    Clients["Web Dashboard + OpenAI / Codex CLI Clients"]
    Next["Next.js 16 App Router (Gateway, Router, Policy Engine)"]
    DB["Neon Postgres (Drizzle ORM · Sessions, Books, Policy State)"]
    Mainnet["Stellar Mainnet (Blend V2 Fixed Pool + @stellar/mpp + CCTP V2)"]
    Testnet["Stellar Testnet (darcy-vault, darcy-channel, darcy-policy, darcy-gmp)"]
    Chains["Cross-Chain Providers (Base, Solana, Arbitrum, Polygon · x402 / CCTP / Axelar)"]

    Clients -->|HTTPS / SSE / Wallet Sign| Next
    Next -->|Atomic Reservations & Audit Log| DB
    Next -->|Protocol-Native Mainnet RPC| Mainnet
    Next -->|Soroban RPC + Horizon| Testnet
    Mainnet -->|CCTP V2 / x402| Chains
    Testnet -->|CCTP V2 / Axelar GMP| Chains
```

| Component | Responsibility |
|---|---|
| [Dashboard UI](app/) | Next.js 16 + React 19 interface for `/models`, `/vault`, `/treasury`, `/verify`, and dual-network switching |
| [OpenAI & Codex Gateway](app/v1/) | Streaming `/v1/chat/completions` and `/v1/responses` endpoints with scoped session tokens, RFC 402 `@stellar/mpp`, and Base x402 settlement |
| [Soroban Contracts](contracts/) | 4 Rust contracts (`darcy-vault`, `darcy-channel`, `darcy-policy`, `darcy-gmp`) with 29 unit & adversarial tests |
| [Protocol & Policy Libraries](lib/) | Blend V2 Mainnet reader/tx builder, `@stellar/mpp` verifier, fail-closed `policy-engine`, live provider router, and EVM/Stellar clients |
| [Database Layer](db/) | Neon serverless Postgres + Drizzle ORM schema for receipts, sessions, Public Books, and atomic budget reservations |
| [Test Suite](tests/) | 72 Vitest unit & security tests covering gateway auth, route cost, USDC precision, vault shares, Blend markets, x402, and fail-closed policy enforcement |

**Security & key isolation:** **Zero private keys exist in git.** All Mainnet and Testnet relayer secrets live strictly as encrypted server-side environment secrets. Mainnet budget checks fail closed and atomically reserve invoices before payment signing.

### Repository structure

```text
app/
  models/         Live multi-provider model catalog, cost comparison & API/Codex setup
  vault/          User Yield Vault (Blend V2 Mainnet / darcy-vault Testnet) & session receipts
  treasury/       4C cross-chain relayer balances, Spending Policy & Public Books
  verify/         60-second dual-network live verification console
  v1/             OpenAI-compatible /v1/chat/completions & Codex CLI /v1/responses
  api/            Backend API routes (models, blend, vault, session, treasury, verify)
contracts/        4 Soroban Rust crates (darcy-vault, darcy-channel, darcy-policy, darcy-gmp)
db/               Neon Postgres Drizzle schema & client
lib/              Blend V2 Mainnet, @stellar/mpp, x402, policy-engine, providers & wallet helpers
scripts/          Deployment, CCTP/Axelar proof execution, and E2E verification scripts
tests/            Vitest unit & adversarial test suites
```

---

## Run locally

Use **Node.js 20+ / 24 LTS** and **Rust** (with `wasm32v1-none` target if running Soroban contract builds). *(The hosted app at [darrcy.vercel.app](https://darrcy.vercel.app) is the fastest way to evaluate both Mainnet and Testnet without local setup.)*

```sh
npm ci
npm run dev
```

Open `http://localhost:3000`. Copy `.env.example` to `.env.local` and configure the required server-side variables:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon Postgres connection string for sessions, Public Books, and policy reservations |
| `STELLAR_RPC_URL` / `STELLAR_HORIZON_URL` | Stellar RPC and Horizon endpoints |
| `NEXT_PUBLIC_DARCY_*_CONTRACT_ID` | Deployed Soroban contract IDs (`vault`, `channel`, `policy`) for Testnet mode |
| `OPERATOR_STELLAR_SECRET` / `EVM_RELAYER_PRIVATE_KEY` | Server-only signing keys for relayer operations *(never commit)* |
| `OPERATOR_API_SECRET` | Operator approval bearer secret protecting Mainnet treasury actions |

### Testing and verification

```sh
# 1. Run all 29 Soroban Rust contract unit & adversarial tests
cd contracts && cargo test --workspace && cd ..

# 2. Run TypeScript typecheck
npm run test

# 3. Run all 72 Vitest unit & fail-closed security tests
npx vitest run

# 4. Run Next.js production build
npm run build
```

### MVP boundaries & transparency

- **Mainnet vs. Testnet policy execution:** Mainnet runs a protocol-native architecture (**Blend V2 Fixed Pool**, **`@stellar/mpp`**, **Circle CCTP V2**, **Base x402**) with fail-closed **server-enforced Spending Policy** (Neon Postgres) to avoid ~66.6 XLM in custom Soroban storage rent during the hackathon, while Testnet runs all 4 custom Soroban Rust contracts live on-chain.
- **Testnet Blend issuer split:** Official Circle Testnet USDC (required for CCTP Domain 27) uses a different issuer than Blend Testnet's faucet USDC; Testnet `darcy-vault` uses a Circle-USDC-backed SEP-41 adapter while Mainnet supplies directly into Blend V2's canonical Circle USDC Fixed Pool.
- **LayerZero V2 USDT0:** Canonical Stellar USDT0 (`EID 30600`) is Mainnet-only and scoped for post-hackathon expansion alongside Circle CCTP V2 and Axelar GMP.

See [`LIMITATIONS.md`](./LIMITATIONS.md) for full engineering disclosures.

---

## Go-to-market and roadmap

| Phase | Action | Decision metric |
|---|---|---|
| **Phase 1 — Indie Devs & Agent Builders (Month 1)** | Onboard 50+ indie AI developers and Codex CLI / MCP users via `OPENAI_BASE_URL` with Freighter/Varial Mainnet Blend V2 yield-first sessions and 0% inference markup. | `≥ 40%` of connected Mainnet wallets run repeat inference sessions within 14 days. |
| **Phase 2 — Full On-Chain Mainnet Soroban & DeFindex (Months 2–3)** | Deploy audited `darcy-vault`, `darcy-channel`, and `darcy-policy` contracts on Stellar Mainnet, add DeFindex multi-strategy yield routing, and enable automated CCTP V2 + Axelar GMP rebalancing across all 4 chains. | `> 95%` of cross-chain refills settle within policy caps with zero manual intervention. |
| **Phase 3 — Multi-Asset Treasury & Enterprise Gateways (Months 4–6)** | Add LayerZero V2 USDT0 (`EID 30600`) routing, programmable team spending policies, and white-label Stellar MPP settlement for third-party AI gateways. | First 3 external AI gateway operators settling cross-chain GPU bills through Darcy Treasury. |
