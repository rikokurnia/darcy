# Testnet Scope & Limitations (`LIMITATIONS.md`)

Darcy prioritizes verifiable truth over hidden mocks. Every constraint of the **Stellar Testnet (Protocol 30 "Bell")** MVP is documented explicitly below.

---

## 1. Circle Testnet USDC vs. Blend Testnet USDC Issuer Fragmentation

- **Fact:** On Stellar Testnet, **official Circle Testnet USDC** (`USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`) is required for **Circle CCTP V2** (`Domain 27`). However, Blend Protocol V2's testnet pool (`CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF`) accepts Blend's separate testnet faucet USDC (`CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU`).
- **How Darcy handles this:** Rather than deploying a custom mock USDC or splitting assets across incompatible issuers, `darcy-vault`, `darcy-channel`, and `darcy-policy` run end-to-end on **official Circle Testnet USDC** via a modular **Blend-Compatible SEP-41 Adapter** (`accrue_yield` backed 1:1 by real Circle Testnet USDC transferred into the contract). On Mainnet, both Blend V2 and Circle CCTP share canonical Circle USDC.

---

## 2. Live Two-Sided Cross-Chain Coverage (EVM + SVM + Axelar GMP)

- **Confirmed End-to-End (Two-Sided Explorer Proofs):**
  - **Base Sepolia (EVM · CCTP Domain 27 → 6):** 2.00 Circle USDC burned on Stellar (`92b5f2ec…`) and minted on Base Sepolia (`0x5504cc8e…`), with `darcy-policy` promoted to `Confirmed` (`6a83c86f…`).
  - **Solana Devnet (SVM · CCTP Domain 27 → 5):** 2.00 Circle USDC burned on Stellar (`5d80ff95…`) and minted on Solana Devnet (`5dBE7RKT…`, Solscan Devnet).
  - **Arbitrum Sepolia (EVM · CCTP Domain 27 → 3):** 1.50 Circle USDC burned on Stellar (`5df0b7ac…`) and minted on Arbitrum Sepolia (`0xe38b80bb…`).
  - **Axelar GMP (Stellar → Base Sepolia):** Atomic `darcy-gmp::send_with_gas` (`b4f811e1…`, 5 XLM gas paid in same TX) verified by Axelar validators and **executed** on `DarcyAxelarReceiver` (`0xfb3f8be1…`, TX `0x4a13c73d…`).
- **Polygon Amoy (EVM · CCTP Domain 27 → 7):** 1.50 Circle USDC is already burned on Stellar (`18a8bbbe…`) and signed (`complete`) by Circle Iris Sandbox. Completing `receiveMessage` on Polygon Amoy requires ~0.05 Polygon Amoy POL gas on `0x58377A7e942E75bB1284B51b48D84601f95304A4` (public Amoy faucets are CAPTCHA-gated and never bypassed automatically).
- **LayerZero V2 USDT0:** Official Tether USDT0 on Stellar is Mainnet-only (`EID 30600`); Testnet (`EID 40600`) is reserved for Test OFT stretch testing.

---

## 3. Live LLM Inference vs. Testnet Cross-Chain Provider Settlement

- **Catalog pricing** (`GET /api/models`) is fetched live, keyless, and unmocked from BlockRun, Venice AI, LibertAI, and OpenRouter (OpenRouter is strictly a market benchmark reference and never a 4C auto-top-up target).
- **Live SSE streaming inference** (`POST /v1/chat/completions`) calls **BlockRun's verified keyless open-weight models** directly—zero canned or hardcoded responses.
- **Testnet cross-chain transfers** settle real Circle Testnet USDC to Darcy's testnet EVM & Solana relayer wallets separately from Mainnet x402 provider billing.

---

## 4. Unit Economics & Yield Disclosures

- Darcy applies **0% markup** on provider inference rates.
- `Route fees covered` on `/treasury` strictly sums **confirmed** settled routes only (excluding blocked, failed, or unconfirmed routes).
- User Vault (`PoolKind::User`) and Operator Float (`PoolKind::Operator`) accounting are strictly isolated in `darcy-vault`, enforced by on-chain unit and adversarial tests (`PoolIsolationViolation #9`).
