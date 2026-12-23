import { describe, expect, it, vi } from "vitest";
import {
  getCrossChainDestinations,
  getStellarConfig,
  parseNetwork,
  stellarAccountUrl,
  stellarContractUrl,
  stellarTxUrl,
} from "./config";
import {
  BASE_MAINNET_USDC,
  buildX402PaymentHeader,
  fetchWithBaseX402,
  parseX402Challenge,
  selectSafeBaseUsdcOption,
} from "./x402";

describe("Testnet | Mainnet network configuration", () => {
  it("defaults safely to testnet for unknown values and accepts mainnet", () => {
    expect(parseNetwork(undefined)).toBe("testnet");
    expect(parseNetwork("testnet")).toBe("testnet");
    expect(parseNetwork("mainnet")).toBe("mainnet");
    expect(parseNetwork("MAINNET")).toBe("mainnet");
    expect(parseNetwork("public")).toBe("mainnet");
    expect(parseNetwork("random")).toBe("testnet");
  });

  it("returns verified canonical Stellar Mainnet Circle USDC and CCTP V2 addresses", () => {
    const net = getStellarConfig("mainnet");
    expect(net.network).toBe("mainnet");
    expect(net.usdcIssuer).toBe("GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN");
    expect(net.usdcSac).toBe("CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75");
    expect(net.cctpTokenMessengerMinter).toBe("CAE2G5Z77UP7GYPYGFOWFGW7C7J6I4YP2AFGSADRKQY62SYUFLPNFTXL");
    expect(net.cctpMessageTransmitter).toBe("CACMENFFJPJMSDAJQLX4R7K3SFZIW2LJSE3R2UMLGSWHFHS353FVXAZV");
  });

  it("formats Stellar Expert explorer URLs per network", () => {
    expect(stellarTxUrl("abc", "testnet")).toBe("https://stellar.expert/explorer/testnet/tx/abc");
    expect(stellarTxUrl("abc", "mainnet")).toBe("https://stellar.expert/explorer/public/tx/abc");
    expect(stellarContractUrl("C123", "mainnet")).toBe("https://stellar.expert/explorer/public/contract/C123");
    expect(stellarAccountUrl("G123", "mainnet")).toBe("https://stellar.expert/explorer/public/account/G123");
  });

  it("maps mainnet provider chain USDC tokens accurately", () => {
    const dests = getCrossChainDestinations("mainnet");
    expect(dests.Base.usdcAddress).toBe(BASE_MAINNET_USDC);
    expect(dests.Arbitrum.usdcAddress).toBe("0xaf88d065e77c8cC2239327C5EDb3A432268e5831");
    expect(dests.Polygon.usdcAddress).toBe("0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359");
    expect(dests.Solana.usdcAddress).toBe("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  });
});

describe("Base Mainnet x402 payment helper", () => {
  const sampleChallenge = {
    x402Version: 2,
    accepts: [
      {
        scheme: "exact",
        network: "eip155:8453",
        amount: "2000",
        asset: BASE_MAINNET_USDC,
        payTo: "0xe9030014F5DAe217d0A152f02A043567b16c1aBf",
        maxTimeoutSeconds: 300,
        extra: { name: "USD Coin", version: "2" },
      },
    ],
    resource: {
      url: "https://blockrun.ai/api/v1/chat/completions",
      description: "GPT-4o Mini",
      mimeType: "application/json",
    },
  };

  it("does not send a payment when its reservation is rejected", async () => {
    const request = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(sampleChallenge), { status: 402 }),
    );
    try {
      const authorizePayment = vi.fn().mockResolvedValue(false);
      const result = await fetchWithBaseX402({
        url: sampleChallenge.resource.url,
        payload: {},
        privateKeyHex: "unused",
        authorizePayment,
      });
      expect(authorizePayment).toHaveBeenCalledWith(2000n);
      expect(request).toHaveBeenCalledTimes(1);
      expect(result.response.status).toBe(402);
      expect(result.x402PaidUsdc).toBe(0);
    } finally {
      request.mockRestore();
    }
  });

  it("parses base64 PAYMENT-REQUIRED header challenges", () => {
    const encoded = Buffer.from(JSON.stringify(sampleChallenge), "utf8").toString("base64");
    const parsed = parseX402Challenge(encoded, "");
    expect(parsed?.x402Version).toBe(2);
    expect(parsed?.accepts).toHaveLength(1);
    expect(parsed?.accepts[0].amount).toBe("2000");
  });

  it("refuses invoices exceeding the micro-cap safety limit", () => {
    const expensive = {
      ...sampleChallenge,
      accepts: [{ ...sampleChallenge.accepts[0], amount: "500000" }], // $0.50 > $0.05 cap
    };
    const res = selectSafeBaseUsdcOption(expensive, 50_000n);
    expect("error" in res).toBe(true);
    if ("error" in res) {
      expect(res.error).toContain("micro-cap limit");
    }
  });

  it("refuses non-Base or non-USDC payment challenges", () => {
    const wrongChain = {
      ...sampleChallenge,
      accepts: [{ ...sampleChallenge.accepts[0], network: "eip155:1" }],
    };
    const res = selectSafeBaseUsdcOption(wrongChain);
    expect("error" in res).toBe(true);
  });

  it("signs a valid EIP-3009 Base Mainnet x402 v2 PAYMENT-SIGNATURE header", async () => {
    const selected = selectSafeBaseUsdcOption(sampleChallenge);
    expect("error" in selected).toBe(false);
    if ("error" in selected) return;

    // Well-known deterministic Hardhat test key #0 (never used for real funds)
    const testKey = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
    const built = await buildX402PaymentHeader({
      challenge: sampleChallenge,
      accept: selected.accept,
      amountMicroUsdc: selected.amountMicroUsdc,
      privateKeyHex: testKey,
    });

    expect(built.headerName).toBe("PAYMENT-SIGNATURE");
    expect(built.amountUsdc).toBeCloseTo(0.002, 6);

    const decoded = JSON.parse(Buffer.from(built.headerValue, "base64").toString("utf8"));
    expect(decoded.x402Version).toBe(2);
    expect(decoded.payload.authorization.value).toBe("2000");
    expect(decoded.payload.authorization.to).toBe("0xe9030014F5DAe217d0A152f02A043567b16c1aBf");
    expect(decoded.payload.signature).toMatch(/^0x[0-9a-fA-F]{130}$/);
  });
});
