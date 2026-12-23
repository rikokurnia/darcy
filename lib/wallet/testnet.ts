import {
  Asset,
  BASE_FEE,
  Horizon,
  Memo,
  Networks,
  NotFoundError,
  Operation,
  Transaction,
  TransactionBuilder,
  TransactionFailedError,
} from "@stellar/stellar-sdk";

export const TESTNET = Networks.TESTNET;
export const CIRCLE_USDC_ISSUER =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const MAINNET_CIRCLE_USDC_ISSUER =
  "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
export const CIRCLE_FAUCET = "https://faucet.circle.com";
export const CLAIM_AMOUNT = "10.00";
export const COOLDOWN_MS = 60_000;

const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const mainnetHorizon = new Horizon.Server("https://horizon.stellar.org");
const circleUsdc = new Asset("USDC", CIRCLE_USDC_ISSUER);
const native = Asset.native();
const claimMemo = "Darcy Circle USDC";
const scale = BigInt(10_000_000);
const balanceThreshold = BigInt(20) * scale;
const maximumSpend = BigInt(50) * scale;

type SignTransaction = (xdr: string) => Promise<string>;

export class FundingError extends Error {
  constructor(
    message: string,
    public readonly offerCircleFaucet = false,
  ) {
    super(message);
  }
}

function stroops(decimal: string) {
  if (!/^\d+(\.\d{1,7})?$/.test(decimal))
    throw new Error("Invalid Stellar amount.");
  const [whole, fraction = ""] = decimal.split(".");
  return BigInt(whole) * scale + BigInt(fraction.padEnd(7, "0"));
}

function formatStroops(value: bigint) {
  return `${value / scale}.${String(value % scale).padStart(7, "0")}`;
}

export function atFundingCap(balance: string) {
  return stroops(balance) >= balanceThreshold;
}

async function loadAccount(address: string) {
  try {
    return await horizon.loadAccount(address);
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

function trustline(account: Awaited<ReturnType<typeof loadAccount>>) {
  return account?.balances.find(
    (balance) =>
      "asset_issuer" in balance &&
      balance.asset_code === "USDC" &&
      balance.asset_issuer === CIRCLE_USDC_ISSUER,
  );
}

function pendingKey(address: string) {
  return `darcy:wallet:cooldown:${address}`;
}

async function cooldownUntil(address: string) {
  const pending = Number(localStorage.getItem(pendingKey(address))) || 0;
  const { records } = await horizon
    .transactions()
    .forAccount(address)
    .order("desc")
    .limit(100)
    .call();
  const cutoff = Date.now() - COOLDOWN_MS;
  for (const tx of records) {
    const created = Date.parse(tx.created_at);
    if (created <= cutoff) return pending;
    if (
      tx.successful &&
      tx.source_account === address &&
      tx.memo === claimMemo
    ) {
      return Math.max(pending, created + COOLDOWN_MS);
    }
  }
  if (records.length === 100) {
    throw new FundingError(
      "This account has too much recent activity. Wait one minute and try again.",
    );
  }
  return pending;
}

export async function readWallet(address: string) {
  const account = await loadAccount(address);
  return {
    balance: trustline(account)?.balance ?? "0.0000000",
    cooldownUntil: account ? await cooldownUntil(address) : 0,
    exists: account !== null,
  };
}

export async function readMainnetWallet(address: string) {
  try {
    const account = await mainnetHorizon.loadAccount(address);
    const usdc = account.balances.find(
      (b) =>
        "asset_issuer" in b &&
        b.asset_code === "USDC" &&
        b.asset_issuer === MAINNET_CIRCLE_USDC_ISSUER,
    );
    return {
      balance: usdc?.balance ?? "0.0000000",
      cooldownUntil: 0,
      exists: true,
    };
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { balance: "0.0000000", cooldownUntil: 0, exists: false };
    }
    throw error;
  }
}

function builder(
  account: NonNullable<Awaited<ReturnType<typeof loadAccount>>>,
) {
  return new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET,
  });
}

async function signPrepared(tx: Transaction, signer: SignTransaction) {
  const signed = TransactionBuilder.fromXDR(await signer(tx.toXDR()), TESTNET);
  if (
    !(signed instanceof Transaction) ||
    signed.hash().toString() !== tx.hash().toString()
  ) {
    throw new FundingError(
      "The signed transaction differs from the requested swap.",
    );
  }
  return signed;
}

export async function claimUsdc({
  address,
  demo,
  sign,
  progress,
}: {
  address: string;
  demo: boolean;
  sign: SignTransaction;
  progress: (message: string) => void;
}) {
  // Serialize submissions from tabs on this origin. Stellar sequence numbers also
  // prevent two transactions built from the same account state from succeeding.
  if (!navigator.locks)
    throw new FundingError(
      "This browser cannot safely coordinate funding across tabs.",
    );
  return navigator.locks.request(
    `darcy:claim:${address}`,
    { ifAvailable: true },
    async (lock) => {
      if (!lock)
        throw new FundingError(
          "A funding request is already active in another tab.",
        );
      let account = await loadAccount(address);
      if (!account) {
        if (!demo)
          throw new FundingError(
            "Fund this address with Testnet XLM before requesting USDC.",
          );
        progress("Funding the demo account with Testnet XLM…");
        const response = await fetch(
          `https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`,
          {
            signal: AbortSignal.timeout(20_000),
          },
        );
        account = await loadAccount(address);
        if (!account)
          throw new FundingError(
            response.ok
              ? "Friendbot funding is still settling. Try again shortly."
              : "Friendbot could not fund this account. Try again shortly.",
          );
      }

      if (atFundingCap(trustline(account)?.balance ?? "0")) {
        throw new FundingError("Claims are disabled at 20.00 USDC or more.");
      }
      if ((await cooldownUntil(address)) > Date.now()) {
        throw new FundingError(
          "Wait for the 60-second cooldown before claiming again.",
        );
      }

      if (!trustline(account)) {
        progress("Adding the official Circle USDC trustline…");
        const tx = builder(account)
          .addOperation(Operation.changeTrust({ asset: circleUsdc }))
          .setTimeout(60)
          .build();
        await horizon.submitTransaction(await signPrepared(tx, sign));
        account = await loadAccount(address);
        if (!account || !trustline(account)) {
          throw new FundingError(
            "The trustline is still settling. Try again shortly.",
          );
        }
        if (atFundingCap(trustline(account)!.balance)) {
          throw new FundingError("Claims are disabled at 20.00 USDC or more.");
        }
        if ((await cooldownUntil(address)) > Date.now()) {
          throw new FundingError(
            "Wait for the 60-second cooldown before claiming again.",
          );
        }
      }

      progress("Finding a Testnet DEX route for exactly 10.00 USDC…");
      const { records } = await horizon
        .strictReceivePaths([native], circleUsdc, CLAIM_AMOUNT)
        .call();
      const quotes = records.filter(
        (quote) =>
          quote.source_asset_type === "native" &&
          quote.destination_asset_code === circleUsdc.code &&
          quote.destination_asset_issuer === circleUsdc.issuer &&
          stroops(quote.destination_amount) === stroops(CLAIM_AMOUNT),
      );
      const best = quotes.reduce<(typeof quotes)[number] | undefined>(
        (lowest, quote) =>
          !lowest ||
          stroops(quote.source_amount) < stroops(lowest.source_amount)
            ? quote
            : lowest,
        undefined,
      );
      if (!best || stroops(best.source_amount) > maximumSpend) {
        throw new FundingError(
          "The Testnet DEX has no suitable quote for 10.00 USDC right now.",
          true,
        );
      }
      // Allow up to 1% movement while keeping the maximum XLM spend bounded.
      const quoteAmount = stroops(best.source_amount);
      const sendMax = quoteAmount + (quoteAmount + BigInt(99)) / BigInt(100);
      const tx = builder(account)
        .addMemo(Memo.text(claimMemo))
        .addOperation(
          Operation.pathPaymentStrictReceive({
            sendAsset: native,
            sendMax: formatStroops(
              sendMax > maximumSpend ? maximumSpend : sendMax,
            ),
            destination: address,
            destAsset: circleUsdc,
            destAmount: CLAIM_AMOUNT,
            path: best.path.map((asset) =>
              asset.asset_type === "native"
                ? native
                : new Asset(asset.asset_code, asset.asset_issuer),
            ),
          }),
        )
        .setTimeout(60)
        .build();
      progress("Signing the swap for 10.00 USDC…");
      const signed = await signPrepared(tx, sign);
      // Wallet approval can take time. Recheck both limits before submission.
      const confirmed = await readWallet(address);
      if (!confirmed.exists) {
        throw new FundingError("The Testnet account is no longer available.");
      }
      if (atFundingCap(confirmed.balance)) {
        throw new FundingError("Claims are disabled at 20.00 USDC or more.");
      }
      if (confirmed.cooldownUntil > Date.now()) {
        throw new FundingError("Wait for the 60-second cooldown before claiming again.");
      }
      const addressCooldownKey = pendingKey(address);
      // An HTTP timeout can still leave a submitted transaction on the ledger.
      localStorage.setItem(
        addressCooldownKey,
        String(Date.now() + COOLDOWN_MS),
      );
      try {
        await horizon.submitTransaction(signed);
      } catch (error) {
        if (error instanceof TransactionFailedError) {
          localStorage.removeItem(addressCooldownKey);
          const { operations } = error.getResultCodes();
          if (
            operations.some((code) =>
              ["op_too_few_offers", "op_over_sendmax"].includes(code),
            )
          ) {
            throw new FundingError(
              "The quote moved or Testnet DEX liquidity ran out. Try again or use Circle’s testnet faucet.",
              true,
            );
          }
          if (operations.includes("op_underfunded")) {
            throw new FundingError(
              "This account needs more Testnet XLM to cover the swap and reserve.",
            );
          }
          throw new FundingError(
            "Stellar declined the swap. Refresh and try again.",
          );
        }
        throw new FundingError(
          "Swap confirmation is pending. Check the explorer or wait for the cooldown before retrying.",
        );
      }
      localStorage.setItem(
        addressCooldownKey,
        String(Date.now() + COOLDOWN_MS),
      );
    },
  );
}
