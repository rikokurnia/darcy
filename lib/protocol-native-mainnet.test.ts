import { scValToNative } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  BLEND_MAINNET_POOL_ID,
  BLEND_REQUEST_SUPPLY,
  BLEND_REQUEST_WITHDRAW,
  bTokensToUsdc,
  blendReserveMetrics,
  buildBlendRequestScVal,
} from "./blend-mainnet";
import { evaluatePolicyRules } from "./policy-engine";
import {
  MAX_STELLAR_MPP_CHARGE_USDC,
  clampStellarMppAmount,
  isStellarMppPaymentRequest,
} from "./stellar-mpp";

describe("Blend V2 Mainnet Vault helpers", () => {
  it("reports reserve supply and liabilities in USDC at their respective rates", () => {
    const reserve = blendReserveMetrics({
      b_supply: 72729774714373n, b_rate: 1163397187762n,
      d_supply: 161809695139n, d_rate: 1263537768710n,
    });
    expect(reserve.suppliedUsdc).toBeCloseTo(8461361.54, 2);
    expect(reserve.borrowedUsdc).toBeCloseTo(20445.263, 1);
    expect(reserve.utilizationPercent).toBeCloseTo(0.2416, 3);
  });

  it("converts Blend V2 bTokens to exact underlying USDC using 1e12 b_rate", () => {
    // 429,775 bTokens at b_rate = 1.163397146074 (1e12 scale) ≈ 0.050000 USDC
    const usdc = bTokensToUsdc(429_775n, 1_163_397_146_074n);
    expect(usdc).toBeCloseTo(0.05, 5);
    expect(bTokensToUsdc(0n, 1_163_397_146_074n)).toBe(0);
  });

  it("encodes Blend V2 Request struct with alphabetically sorted keys", () => {
    const usdcSac = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
    const supply = buildBlendRequestScVal(usdcSac, 500_000n, BLEND_REQUEST_SUPPLY);
    const supplyObj = scValToNative(supply);
    expect(Object.keys(supplyObj)).toEqual(["address", "amount", "request_type"]);
    expect(supplyObj.amount).toBe(500_000n);
    expect(supplyObj.request_type).toBe(0);

    const withdraw = buildBlendRequestScVal(usdcSac, 500_000n, BLEND_REQUEST_WITHDRAW);
    expect(scValToNative(withdraw).request_type).toBe(1);
    expect(BLEND_MAINNET_POOL_ID).toBe(
      "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD",
    );
  });
});

describe("Mainnet Server-Enforced Spending Policy engine", () => {
  const basePolicy = {
    paused: false,
    dailyCapUsdc: 5,
    perTxCapUsdc: 2,
    maxFeeBps: 50,
    minReserveUsdc: 0.05,
    spent24hUsdc: 1,
    inFlightUsdc: 0,
    contractCashUsdc: 1.5,
    approvedDestinations: [
      { chain: "Base" as const, domain: 6, address: "0xd1B97734D11A51A20815a123B35480C0F84dE410" },
    ],
  };

  it("approves valid allowlisted transfers within all limits", () => {
    const res = evaluatePolicyRules(basePolicy, {
      destChain: "Base",
      destAddress: "0xd1b97734d11a51a20815a123b35480c0f84de410",
      amountUsdc: 0.5,
      estFeeUsdc: 0.001,
    });
    expect(res.approved).toBe(true);
    expect(res.errorCode).toBeNull();
  });

  it("blocks per-tx cap violations (#12)", () => {
    const res = evaluatePolicyRules(basePolicy, {
      destChain: "Base",
      destAddress: "0xd1B97734D11A51A20815a123B35480C0F84dE410",
      amountUsdc: 10,
      estFeeUsdc: 0.01,
    });
    expect(res.approved).toBe(false);
    expect(res.errorCode).toBe(12);
  });

  it("blocks unapproved destinations (#13)", () => {
    const res = evaluatePolicyRules(basePolicy, {
      destChain: "Base",
      destAddress: "0x000000000000000000000000000000000000dEaD",
      amountUsdc: 0.5,
      estFeeUsdc: 0.001,
    });
    expect(res.approved).toBe(false);
    expect(res.errorCode).toBe(13);
  });

  it("refuses all destinations when the allowlist is empty", () => {
    const verdict = evaluatePolicyRules({ ...basePolicy, approvedDestinations: [] }, {
      destChain: "Base", destAddress: basePolicy.approvedDestinations[0].address,
      amountUsdc: 0.01, estFeeUsdc: 0,
    });
    expect(verdict).toMatchObject({ approved: false, errorCode: 13 });
  });

  it("blocks excessive bridge fees (#14) and reserve breaches (#15)", () => {
    const feeBlocked = evaluatePolicyRules(basePolicy, {
      destChain: "Base",
      destAddress: "0xd1B97734D11A51A20815a123B35480C0F84dE410",
      amountUsdc: 0.5,
      estFeeUsdc: 0.05, // 10% > 0.50%
    });
    expect(feeBlocked.approved).toBe(false);
    expect(feeBlocked.errorCode).toBe(14);

    const reserveBlocked = evaluatePolicyRules(basePolicy, {
      destChain: "Base",
      destAddress: "0xd1B97734D11A51A20815a123B35480C0F84dE410",
      amountUsdc: 1.48, // leaves 0.02 < 0.05 reserve
      estFeeUsdc: 0.001,
    });
    expect(reserveBlocked.approved).toBe(false);
    expect(reserveBlocked.errorCode).toBe(15);
  });
});

describe("@stellar/mpp Mainnet micro-cap & challenge helpers", () => {
  it("clamps requested charge amounts to the strict $0.05 micro-cap", () => {
    expect(clampStellarMppAmount(0.01)).toBe("0.01");
    expect(clampStellarMppAmount(5)).toBe(String(MAX_STELLAR_MPP_CHARGE_USDC));
    expect(clampStellarMppAmount(0)).toBe("0.001");
  });

  it("detects Payment authorization and X-Darcy-Payment-Mode headers", () => {
    expect(
      isStellarMppPaymentRequest(
        new Request("https://darrcy.vercel.app/v1/chat/completions", {
          headers: { Authorization: "Payment abc123" },
        }),
      ),
    ).toBe(true);
    expect(
      isStellarMppPaymentRequest(
        new Request("https://darrcy.vercel.app/v1/chat/completions", {
          headers: { "X-Darcy-Payment-Mode": "stellar-mpp" },
        }),
      ),
    ).toBe(true);
    expect(
      isStellarMppPaymentRequest(new Request("https://darrcy.vercel.app/v1/chat/completions")),
    ).toBe(false);
  });
});
