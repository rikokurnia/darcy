import { describe, it, expect } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { resolveModelBrand } from "../lib/model-logos";
import {
  buildVoucherPayload,
  signVoucherEd25519,
  verifyVoucherEd25519,
  stroopsToUsdc,
  usdcToStroops,
} from "../lib/stellar";

describe("Dynamic real-time model brand & logo resolver", () => {
  const cases: Array<[string, string, string]> = [
    ["openai/gpt-6.3-astra", "OpenAI", "/models/openai.svg"],
    ["anthropic/claude-opus-5.6", "Anthropic", "/models/claude-color.svg"],
    ["gemini-4-carbon", "Google Gemini", "/models/gemini-color.svg"],
    ["meta-llama/llama-3.3-70b-instruct", "Meta", "/models/meta-color.svg"],
    ["deepseek-ai/DeepSeek-V4.1-Flash-1214", "DeepSeek", "/models/deepseek-color.svg"],
    ["Qwen/Qwen3.6-35B-A3B", "Qwen", "/models/qwen-color.svg"],
    ["mistral/mistral-large-3", "Mistral", "/models/mistral-color.svg"],
    ["xai/grok-4", "xAI", "/models/grok.svg"],
    ["moonshot/kimi-k2", "Moonshot", "/models/kimi-color.svg"],
    ["zai-org/GLM-5.3-Flash", "Z.ai", "/models/zhipu-color.svg"],
    ["nvidia/nemotron-3.5-lightning", "NVIDIA", "/models/nvidia-color.svg"],
    ["nvidia/minimax-m3.1-flash", "NVIDIA", "/models/nvidia-color.svg"],
    ["minimax/minimax-m3", "MiniMax", "/models/minimax-color.svg"],
    ["stepfun/step-5-preview", "StepFun", "/models/stepfun-color.svg"],
    ["poolside/laguna-xs-2.1", "Poolside", "/models/poolside-color.svg"],
  ];

  for (const [modelId, expectedFamily, expectedLogo] of cases) {
    it(`maps ${modelId} -> ${expectedLogo}`, () => {
      const res = resolveModelBrand(modelId);
      expect(res.family).toBe(expectedFamily);
      expect(res.logo).toBe(expectedLogo);
    });
  }
});

describe("4B MPP Ed25519 off-chain voucher signing & 1-stroop tamper protection", () => {
  it("produces exact 76-byte DARCY_MPP_V1 payload and verifies signature", () => {
    const kp = Keypair.random();
    const channelId = "ab".repeat(32);
    const payload = buildVoucherPayload(channelId, 2_5000000n, 1n, 1_797_967_000n);
    expect(payload.length).toBe(76);
    expect(payload.subarray(0, 12).toString("ascii")).toBe("DARCY_MPP_V1");

    const signed = signVoucherEd25519(kp.secret(), channelId, 2_5000000n, 1n, 1_797_967_000n);
    expect(
      verifyVoucherEd25519(
        signed.pubkeyHex,
        channelId,
        2_5000000n,
        1n,
        1_797_967_000n,
        signed.signatureHex,
      ),
    ).toBe(true);

    // 1-stroop tamper MUST fail verification
    expect(
      verifyVoucherEd25519(
        signed.pubkeyHex,
        channelId,
        2_4999999n,
        1n,
        1_797_967_000n,
        signed.signatureHex,
      ),
    ).toBe(false);

    // Nonce tamper MUST fail verification
    expect(
      verifyVoucherEd25519(
        signed.pubkeyHex,
        channelId,
        2_5000000n,
        2n,
        1_797_967_000n,
        signed.signatureHex,
      ),
    ).toBe(false);
  });

  it("converts Stellar 7-decimal stroops accurately", () => {
    expect(usdcToStroops(1.25)).toBe(12_500_000n);
    expect(stroopsToUsdc(12_500_000n)).toBe(1.25);
  });
});
