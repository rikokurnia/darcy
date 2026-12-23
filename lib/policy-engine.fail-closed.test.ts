import { beforeEach, describe, expect, it, vi } from "vitest";

const { batch } = vi.hoisted(() => ({ batch: vi.fn() }));
vi.mock("../db", async (original) => ({
  ...await original<typeof import("../db")>(),
  getDb: () => {
    const aggregate = { where: () => ({ groupBy: () => "aggregate" }) };
    const config = { where: () => ({ limit: () => "config" }) };
    return { batch, select: (columns?: unknown) => ({ from: () => columns ? aggregate : config }) };
  },
}));

import { MainnetPolicyUnavailable, readMainnetPolicyState } from "./policy-engine";

describe("Mainnet policy database guard", () => {
  beforeEach(() => { batch.mockReset(); });

  it("closes spending on a database failure", async () => {
    batch.mockRejectedValue(new Error("database offline"));
    await expect(readMainnetPolicyState(100)).rejects.toBeInstanceOf(MainnetPolicyUnavailable);
  });

  it("does not provision an unpaused policy when the row is missing", async () => {
    batch.mockResolvedValue([[], []]);
    await expect(readMainnetPolicyState(100)).rejects.toBeInstanceOf(MainnetPolicyUnavailable);
  });
});
