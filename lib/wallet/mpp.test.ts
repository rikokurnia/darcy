import {
  Account,
  Keypair,
  Networks,
  StrKey,
  Transaction,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { afterEach, expect, it, vi } from "vitest";
import { verifyVoucherEd25519 } from "../stellar";
import { prepareMppChannel } from "./mpp";
import { demoSession } from "./signing";

afterEach(() => vi.restoreAllMocks());

it.each(["demo", "extension-shaped signer"])(
  "opens a channel with a separate voucher signer using a %s",
  async (mode) => {
    const owner = Keypair.random();
    const recipient = Keypair.random().publicKey();
    const channelContractId = StrKey.encodeContract(new Uint8Array(32).fill(7));
    const channelId = new Uint8Array(32).fill(9);
    vi.spyOn(rpc.Server.prototype, "getAccount").mockResolvedValue(
      new Account(owner.publicKey(), "0"),
    );
    let allowedKey: unknown;
    vi.spyOn(rpc.Server.prototype, "prepareTransaction").mockImplementation(
      async (tx) => {
        if (!(tx instanceof Transaction))
          throw new Error("Expected a normal transaction.");
        const op = tx.operations[0];
        if (op.type !== "invokeHostFunction")
          throw new Error("Expected a contract call.");
        if (op.func.type !== "hostFunctionTypeInvokeContract")
          throw new Error("Expected a contract invocation.");
        const invoke = op.func.invokeContract;
        expect(invoke.functionName.toString()).toBe("open");
        allowedKey = scValToNative(invoke.args[2]);
        return tx;
      },
    );
    const send = vi
      .spyOn(rpc.Server.prototype, "sendTransaction")
      .mockResolvedValue({ status: "PENDING" } as Awaited<
        ReturnType<rpc.Server["sendTransaction"]>
      >);
    vi.spyOn(rpc.Server.prototype, "pollTransaction").mockResolvedValue({
      status: "SUCCESS",
      returnValue: xdr.ScVal.scvBytes(channelId),
    } as Awaited<ReturnType<rpc.Server["pollTransaction"]>>);
    const wallet =
      mode === "demo"
        ? demoSession(owner)
        : {
            address: owner.publicKey(),
            async signTransaction(value: string) {
              const tx = TransactionBuilder.fromXDR(value, Networks.TESTNET);
              tx.sign(owner);
              return tx.toXDR();
            },
          };
    const now = BigInt(Math.floor(Date.now() / 1000));
    const channel = await prepareMppChannel(wallet, {
      channelContractId,
      recipient,
      depositStroops: 1000n,
      deadline: now + 600n,
    });
    const [opened, repeated] = await Promise.all([
      channel.submit(),
      channel.submit(),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(repeated.channelId).toBe(opened.channelId);
    expect(opened.pubkeyHex).toBe(
      xdr.encodeBytes(allowedKey as Uint8Array, "hex"),
    );
    expect(opened.pubkeyHex).not.toBe(
      xdr.encodeBytes(owner.rawPublicKey(), "hex"),
    );
    const voucher = {
      cumulativeSpentStroops: 123n,
      nonce: 1n,
      timestampSec: now,
    };
    const signature = opened.signVoucher(voucher);
    expect(
      verifyVoucherEd25519(
        opened.pubkeyHex,
        opened.channelId,
        123n,
        1n,
        now,
        signature,
      ),
    ).toBe(true);
    expect(
      verifyVoucherEd25519(
        opened.pubkeyHex,
        opened.channelId,
        124n,
        1n,
        now,
        signature,
      ),
    ).toBe(false);
    expect(() =>
      opened.signVoucher({ ...voucher, cumulativeSpentStroops: 1001n }),
    ).toThrow();
    expect(() =>
      opened.signVoucher({ ...voucher, timestampSec: now + 601n }),
    ).toThrow();
  },
);
