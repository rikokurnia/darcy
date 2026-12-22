# Testnet Scope & Limitations (`LIMITATIONS.md`)

Darcy prioritizes verifiable truth over hidden mocks. Every constraint of the **Stellar Testnet (Protocol 30 "Bell")** MVP is documented explicitly below.

---

## 1. Circle Testnet USDC vs. Blend Testnet USDC Issuer Fragmentation

- **Fact:** On Stellar Testnet, **official Circle Testnet USDC** (`USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`) is required for **Circle CCTP V2** (`Domain 27`). However, Blend Protocol V2's testnet pool (`CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF`) accepts Blend's separate testnet faucet USDC (`CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU`).
- **How Darcy handles this:** Rather than deploying a custom mock USDC or splitting user assets across incompatible issuers, `darcy-vault`, `darcy-channel`, and `darcy-policy` all operate end-to-end on **official Circle Testnet USDC** using a modular SEP-41 yield strategy accounting adapter (`accrue_yield` backed 1:1 by real Circle Testnet USDC transferred into the contract). On Mainnet, both Blend V2 and Circle CCTP share the single canonical Circle USDC SAC, enabling direct Blend pool supply/withdraw calls without changing the vault interface.

---

## 2. LayerZero V2 & Official Tether USDT0

- **Fact:** Official **USDT0** on Stellar is **Mainnet-only** (LayerZero Endpoint ID `30600`). Stellar Testnet LayerZero V2 (`EID 40600`) does not host official USDT0.
- **How Darcy handles this:** `darcy-policy` supports all three cross-chain rail enums (`Rail::Cctp`, `Rail::AxelarGmp`, `Rail::LayerZeroV2`), and our mandatory live Testnet cross-chain proofs run on **Circle CCTP V2** (Stellar Domain `27` → Base Sepolia Domain `6`) and **Axelar GMP** (`CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3` → `base-sepolia`). LayerZero V2 Test OFT is documented as a testnet stretch target, with official USDT0 reserved for Mainnet.

---

## 3. Live LLM Inference vs. Testnet Cross-Chain Provider Settlement

- **Fact:** External AI providers (`BlockRun`, `Venice AI`, `LibertAI`) accept paid x402 stablecoin settlement on Mainnet chains. They do not accept testnet USDC to pay for commercial proprietary frontier models.
- **How Darcy handles this:**
  - **Catalog pricing** (`GET /api/models`) is fetched live, keyless, and unmocked from BlockRun, Venice AI, LibertAI, and OpenRouter (OpenRouter is strictly a market benchmark reference and never a 4C auto-top-up target).
  - **Live SSE streaming inference** (`POST /v1/chat/completions`) calls **BlockRun's verified keyless open-weight models** (e.g., `nvidia/nemotron-3.5-lightning`, `nvidia/nemotron-3-super-120b`) directly—producing genuine live LLM completions with zero hardcoded or canned text.
  - **Testnet cross-chain transfers** (Circle CCTP V2 and Axelar GMP) move real Circle Testnet USDC and real GMP payloads to Darcy's testnet relayer address (`0x58377A7e942E75bB1284B51b48D84601f95304A4`), clearly separated from Mainnet supplier settlement.

---

## 4. Circle CCTP Base Sepolia Destination `receiveMessage` Gas Requirement

- **Fact:** The Stellar Testnet Circle CCTP V2 burn TX (`92b5f2ecb01184cc5df72af2c127a0217372bdb93851fcabd34c3eb8f67c1001`) has already been finalized and signed (`status: complete`) by **Circle Iris Sandbox Attestation API**.
- **Base Sepolia Relay:** Submitting `receiveMessage(message, attestation)` on Base Sepolia `MessageTransmitterV2` (`0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275`) requires ~0.001 Base Sepolia ETH on the relayer address (`0x58377A7e942E75bB1284B51b48D84601f95304A4`). Because public Base Sepolia faucets require human CAPTCHA verification (which automated tooling does not bypass), `scripts/complete-cctp-mint.mjs` is ready to execute the destination mint and promote the `darcy-policy` route from `Reported` → `Confirmed` as soon as Base Sepolia ETH is funded.

---

## 5. Unit Economics & Yield Disclosures

- Darcy applies **0% markup** on provider inference rates.
- Displayed APY reflects the active on-chain strategy parameter (`3.82%` on Testnet) and varies with real lending pool utilization on Mainnet.
- Small idle balances can generate less yield than amortized batch cross-chain refill fees; receipts transparently break down `providerCostUsdc`, `netRouteCostUsdc`, `userYieldUsedUsdc`, `principalUsedUsdc`, and `refundUsdc`.
- User Vault funds (`PoolKind::User`) and Operator Float funds (`PoolKind::Operator`) are strictly isolated in `darcy-vault`, enforced by on-chain unit and adversarial tests (`PoolIsolationViolation #9`).
