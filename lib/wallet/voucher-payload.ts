import { xdr } from "@stellar/stellar-sdk";

const unsigned64Limit = 1n << 64n;
const positiveI128Limit = 1n << 127n;

/** The exact 76-byte DARCY_MPP_V1 payload shared by the API and Soroban. */
export function voucherPayload(
  channelIdHex: string,
  cumulativeSpent: bigint,
  nonce: bigint,
  timestamp: bigint,
) {
  const id = channelIdHex.replace(/^0x/, "");
  if (!/^[a-f\d]{64}$/i.test(id))
    throw new Error("Invalid voucher channel ID.");
  if (cumulativeSpent < 0n || cumulativeSpent >= positiveI128Limit) {
    throw new Error("Invalid cumulative voucher amount.");
  }
  if (
    nonce < 0n ||
    nonce >= unsigned64Limit ||
    timestamp < 0n ||
    timestamp >= unsigned64Limit
  ) {
    throw new Error("Invalid voucher nonce or timestamp.");
  }
  const payload = new Uint8Array(76);
  payload.set(new TextEncoder().encode("DARCY_MPP_V1"));
  payload.set(xdr.decodeBytes(id, "hex"), 12);
  const view = new DataView(payload.buffer);
  view.setBigUint64(44, cumulativeSpent >> 64n);
  view.setBigUint64(52, BigInt.asUintN(64, cumulativeSpent));
  view.setBigUint64(60, nonce);
  view.setBigUint64(68, timestamp);
  return payload;
}
