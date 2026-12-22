import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { voucherPayload } from "./voucher-payload";

type ChannelOptions = {
  channelContractId: string;
  recipient: string;
  depositStroops: bigint;
  deadline: bigint;
};

type Voucher = {
  cumulativeSpentStroops: bigint;
  nonce: bigint;
  timestampSec: bigint;
};

type Wallet = {
  address: string;
  signTransaction(xdr: string): Promise<string>;
};

/**
 * The wallet authorizes a funded channel whose registered voucher public key is
 * separate from the wallet account's key. The private voucher key stays in
 * memory for the lifetime of this handle. Only public registration metadata
 * and signed vouchers should be sent to Darcy's API.
 */
export async function prepareMppChannel(
  wallet: Wallet,
  options: ChannelOptions,
) {
  const { channelContractId, recipient, depositStroops, deadline } = options;
  if (
    depositStroops <= 0n ||
    deadline <= BigInt(Math.floor(Date.now() / 1_000))
  ) {
    throw new Error("A positive deposit and a future deadline are required.");
  }
  const delegate = Keypair.random();
  const rawPublicKey = delegate.rawPublicKey();
  const pubkeyHex = xdr.encodeBytes(rawPublicKey, "hex");
  const contract = new Contract(channelContractId);
  const server = new rpc.Server("https://soroban-testnet.stellar.org");
  const source = await server.getAccount(wallet.address);
  const tx = new TransactionBuilder(source, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      contract.call(
        "open",
        Address.fromString(wallet.address).toScVal(),
        Address.fromString(recipient).toScVal(),
        xdr.ScVal.scvBytes(rawPublicKey),
        nativeToScVal(depositStroops, { type: "i128" }),
        nativeToScVal(deadline, { type: "u64" }),
      ),
    )
    .setTimeout(120)
    .build();
  const prepared = await server.prepareTransaction(tx);
  const hash = xdr.encodeBytes(prepared.hash(), "hex");
  let submitted = false;
  let submitting: ReturnType<typeof confirm> | undefined;

  async function confirm() {
    if (!submitted)
      throw new Error(
        "Submit the signed channel transaction before confirming it.",
      );
    const result = await server.pollTransaction(hash);
    if (result.status !== "SUCCESS" || !result.returnValue) {
      throw new Error(
        result.status === "FAILED"
          ? `Stellar rejected the channel transaction (${hash}).`
          : `Channel confirmation is pending (${hash}). Call confirm again before opening another channel.`,
      );
    }
    const id: unknown = scValToNative(result.returnValue);
    if (!(id instanceof Uint8Array) || id.length !== 32)
      throw new Error("Stellar returned an invalid channel ID.");
    const channelId = xdr.encodeBytes(id, "hex");

    return {
      channelId,
      openTxHash: hash,
      walletAddress: wallet.address,
      pubkeyHex,
      depositStroops,
      deadline,
      signVoucher({ cumulativeSpentStroops, nonce, timestampSec }: Voucher) {
        if (
          cumulativeSpentStroops > depositStroops ||
          timestampSec > deadline
        ) {
          throw new Error(
            "The voucher exceeds the authorized deposit or deadline.",
          );
        }
        const payload = voucherPayload(
          channelId,
          cumulativeSpentStroops,
          nonce,
          timestampSec,
        );
        return xdr.encodeBytes(delegate.sign(payload), "hex");
      },
    };
  }

  async function submitOnce() {
    if (submitted) return confirm();
    const signedXdr = await wallet.signTransaction(prepared.toXDR());
    const signed = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
    if (
      !(signed instanceof Transaction) ||
      xdr.encodeBytes(signed.hash(), "hex") !== hash
    ) {
      throw new Error("The wallet returned a different channel transaction.");
    }
    // If a transport error obscures the response, confirm the original hash
    // before trying to open another channel.
    submitted = true;
    let receipt: Awaited<ReturnType<typeof server.sendTransaction>>;
    try {
      receipt = await server.sendTransaction(signed);
    } catch {
      throw new Error(
        `Channel submission could not be confirmed (${hash}). Call confirm before opening another channel.`,
      );
    }
    if (receipt.status === "ERROR" || receipt.status === "TRY_AGAIN_LATER") {
      submitted = false;
      throw new Error(`Stellar declined the channel submission (${hash}).`);
    }
    return confirm();
  }

  return {
    hash,
    confirm,
    submit() {
      submitting ??= submitOnce().finally(() => {
        submitting = undefined;
      });
      return submitting;
    },
  };
}
