import { Keypair, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { FundingError, TESTNET } from "./testnet";

export type WalletSession = {
  address: string;
  mode: "stellar" | "demo";
  signTransaction: (transactionXdr: string) => Promise<string>;
  signAuthPayload: (bytes: Uint8Array) => Promise<Uint8Array>;
};

// Freighter's API takes text. Both modes sign the same canonical base64
// representation via SEP-53. Verifiers should use verifyMessage with this text.
export function encodeWalletAuthPayload(bytes: Uint8Array) {
  return xdr.encodeBytes(bytes, "base64");
}

export function demoSession(keypair: Keypair): WalletSession {
  return {
    address: keypair.publicKey(),
    mode: "demo",
    async signTransaction(transactionXdr) {
      const tx = TransactionBuilder.fromXDR(transactionXdr, TESTNET);
      tx.sign(keypair);
      return tx.toXDR();
    },
    async signAuthPayload(bytes) {
      return keypair.signMessage(encodeWalletAuthPayload(bytes));
    },
  };
}

export async function connectStellarWallet(): Promise<WalletSession> {
  const api = await import("@stellar/freighter-api");
  if (!(await api.isConnected()).isConnected) {
    throw new FundingError(
      "Open the Freighter or Varial browser extension to connect.",
    );
  }
  async function requireTestnet() {
    const { networkPassphrase, error } = await api.getNetwork();
    if (error || networkPassphrase !== TESTNET) {
      throw new FundingError(
        "Switch your Stellar wallet to Testnet, then try again.",
      );
    }
  }

  await requireTestnet();
  const { address, error } = await api.requestAccess();
  if (error || !address)
    throw new FundingError("Wallet access was not granted.");
  const publicKey = Keypair.fromPublicKey(address);
  const options = { address, networkPassphrase: TESTNET };

  return {
    address,
    mode: "stellar",
    async signTransaction(transactionXdr) {
      await requireTestnet();
      const result = await api.signTransaction(transactionXdr, options);
      if (
        result.error ||
        result.signerAddress !== address ||
        !result.signedTxXdr
      ) {
        throw new FundingError(
          "The connected wallet did not sign the transaction.",
        );
      }
      return result.signedTxXdr;
    },
    async signAuthPayload(bytes) {
      await requireTestnet();
      const message = encodeWalletAuthPayload(bytes);
      const result = await api.signMessage(message, options);
      if (
        result.error ||
        result.signerAddress !== address ||
        !result.signedMessage
      ) {
        throw new FundingError(
          "The connected wallet did not sign the message.",
        );
      }
      const signature =
        typeof result.signedMessage === "string"
          ? xdr.decodeBytes(result.signedMessage, "base64")
          : result.signedMessage;
      if (!publicKey.verifyMessage(message, signature)) {
        throw new FundingError(
          "The wallet returned a signature that does not verify as SEP-53.",
        );
      }
      return signature;
    },
  };
}
