import fs from "node:fs";
import path from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const envPath = path.resolve(".env.local");
let txt = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";

function hasKey(k) {
  return new RegExp(`^${k}=`, "m").test(txt);
}

const additions = [];
if (!hasKey("MAINNET_OPERATOR_STELLAR_SECRET")) {
  const kp = Keypair.random();
  additions.push(`MAINNET_OPERATOR_STELLAR_SECRET=${kp.secret()}`);
  additions.push(`NEXT_PUBLIC_MAINNET_OPERATOR_STELLAR_ADDRESS=${kp.publicKey()}`);
}
if (!hasKey("MAINNET_EVM_RELAYER_PRIVATE_KEY")) {
  const priv = generatePrivateKey();
  const acc = privateKeyToAccount(priv);
  additions.push(`MAINNET_EVM_RELAYER_PRIVATE_KEY=${priv}`);
  additions.push(`NEXT_PUBLIC_MAINNET_EVM_RELAYER_ADDRESS=${acc.address}`);
}
if (additions.length > 0) {
  txt = txt.trimEnd() + "\n" + additions.join("\n") + "\n";
  fs.writeFileSync(envPath, txt, "utf8");
}

const map = Object.fromEntries(
  txt
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")];
    }),
);

console.log("MAINNET_STELLAR_ADDRESS:", map.NEXT_PUBLIC_MAINNET_OPERATOR_STELLAR_ADDRESS);
console.log("MAINNET_EVM_ADDRESS:", map.NEXT_PUBLIC_MAINNET_EVM_RELAYER_ADDRESS);
