import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, http, parseEther, parseAbi, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia, baseSepolia, arbitrumSepolia } from "viem/chains";

const BASE_PORTAL = "0x49f53e41452C74589E85cA1677426Ba426459e85";
const env = Object.fromEntries(
  fs
    .readFileSync(path.resolve(".env.local"), "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")];
    }),
);

const account = privateKeyToAccount(env.EVM_RELAYER_PRIVATE_KEY);
const l1Pub = createPublicClient({ chain: sepolia, transport: http("https://ethereum-sepolia-rpc.publicnode.com") });
const l1Wallet = createWalletClient({
  account,
  chain: sepolia,
  transport: http("https://ethereum-sepolia-rpc.publicnode.com"),
});
const basePub = createPublicClient({ chain: baseSepolia, transport: http("https://sepolia.base.org") });
const arbPub = createPublicClient({ chain: arbitrumSepolia, transport: http("https://sepolia-rollup.arbitrum.io/rpc") });

console.log("L1 Sepolia ETH:", formatEther(await l1Pub.getBalance({ address: account.address })));

const baseBal = await basePub.getBalance({ address: account.address });
if (baseBal < parseEther("0.002")) {
  const txHash = await l1Wallet.writeContract({
    address: BASE_PORTAL,
    abi: parseAbi([
      "function depositTransaction(address _to, uint256 _value, uint64 _gasLimit, bool _isCreation, bytes _data) payable",
    ]),
    functionName: "depositTransaction",
    args: [account.address, parseEther("0.02"), 100000n, false, "0x"],
    value: parseEther("0.02"),
  });
  console.log("Base Sepolia depositTransaction TX:", txHash);
  const rcpt = await l1Pub.waitForTransactionReceipt({ hash: txHash });
  console.log("Base L1 deposit status:", rcpt.status, "logs:", rcpt.logs.length);
}

console.log("Polling Base Sepolia & Arbitrum Sepolia balances...");
for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const [b, a] = await Promise.all([
    basePub.getBalance({ address: account.address }),
    arbPub.getBalance({ address: account.address }),
  ]);
  console.log(`Poll #${i + 1} | Base: ${formatEther(b)} ETH | Arbitrum: ${formatEther(a)} ETH`);
  if (b >= parseEther("0.001") && a >= parseEther("0.001")) {
    console.log("BOTH BASE SEPOLIA AND ARBITRUM SEPOLIA FUNDED!");
    break;
  }
}
