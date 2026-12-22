import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Address, Contract, Keypair as StellarKeypair, TransactionBuilder, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { createPublicClient, createWalletClient, http, parseAbi, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, arbitrumSepolia, polygonAmoy } from "viem/chains";
import {
  Connection,
  Keypair as SolKeypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { neon } from "@neondatabase/serverless";

const EVM_MSG_TRANSMITTER_V2 = "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275";
const SOL_MSG_TRANSMITTER_V2 = new PublicKey("CCTPV2Sm4AdWt5296sk4P66VBZ7bEhcARwFaaS9YPbeC");
const SOL_TOKEN_MESSENGER_V2 = new PublicKey("CCTPV2vPZJS2u2BBsUoscuikbYjnpFmbFsvVuJdgUMQe");
const SOL_USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const RPC_URL = "https://soroban-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";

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

const pendingPath = path.resolve(".cctp-pending-all.json");
const pending = JSON.parse(fs.readFileSync(pendingPath, "utf8"));
const sql = neon(env.DATABASE_URL);
const evmAccount = privateKeyToAccount(env.EVM_RELAYER_PRIVATE_KEY);

// 1. Complete EVM CCTP V2 receiveMessage for Base Sepolia, Arbitrum Sepolia, Polygon Amoy
const evmChains = [
  {
    key: "Base",
    chain: baseSepolia,
    rpc: "https://sepolia.base.org",
    explorer: "https://sepolia.basescan.org/tx/",
    minGas: 50000000000000n,
  },
  {
    key: "Arbitrum",
    chain: arbitrumSepolia,
    rpc: "https://sepolia-rollup.arbitrum.io/rpc",
    explorer: "https://sepolia.arbiscan.io/tx/",
    minGas: 50000000000000n,
  },
  {
    key: "Polygon",
    chain: polygonAmoy,
    rpc: "https://polygon-amoy-bor-rpc.publicnode.com",
    explorer: "https://amoy.polygonscan.com/tx/",
    minGas: 10000000000000000n,
  },
];

for (const cfg of evmChains) {
  const item = pending[cfg.key];
  if (!item || item.completedDestTx) {
    console.log(`${cfg.key}: already completed or no pending burn`);
    continue;
  }
  const pubClient = createPublicClient({ chain: cfg.chain, transport: http(cfg.rpc) });
  const bal = await pubClient.getBalance({ address: evmAccount.address });
  console.log(`${cfg.key} native gas balance:`, formatEther(bal));
  if (bal < cfg.minGas) {
    console.log(`SKIP ${cfg.key}: needs gas on ${evmAccount.address}`);
    continue;
  }
  const walletClient = createWalletClient({
    account: evmAccount,
    chain: cfg.chain,
    transport: http(cfg.rpc),
  });
  const txHash = await walletClient.writeContract({
    address: EVM_MSG_TRANSMITTER_V2,
    abi: parseAbi(["function receiveMessage(bytes message, bytes attestation) returns (bool)"]),
    functionName: "receiveMessage",
    args: [item.message, item.attestation],
  });
  console.log(`${cfg.key} receiveMessage TX:`, txHash);
  await pubClient.waitForTransactionReceipt({ hash: txHash });
  const destUrl = cfg.explorer + txHash;
  console.log(`${cfg.key} CONFIRMED:`, destUrl);

  item.completedDestTx = txHash;
  fs.writeFileSync(pendingPath, JSON.stringify(pending, null, 2));

  await sql`
    UPDATE treasury_routes
    SET dest_tx_hash = ${txHash},
        dest_explorer_url = ${destUrl},
        settlement_status = 'confirmed',
        confirmed_at = NOW()
    WHERE source_tx_hash = ${item.burnTxHash}
  `;

  // Promote darcy-policy route to Confirmed for Base Sepolia
  if (cfg.key === "Base" && item.routeIdHex && env.NEXT_PUBLIC_DARCY_POLICY_CONTRACT_ID) {
    const server = new rpc.Server(RPC_URL);
    const agKp = StellarKeypair.fromSecret(env.AGENT_STELLAR_SECRET);
    const opKp = StellarKeypair.fromSecret(env.OPERATOR_STELLAR_SECRET);
    const policyId = env.NEXT_PUBLIC_DARCY_POLICY_CONTRACT_ID;
    for (const [kp, verified] of [
      [agKp, false],
      [opKp, true],
    ]) {
      try {
        const acc = await server.getAccount(kp.publicKey());
        const tx = new TransactionBuilder(acc, { fee: "200000", networkPassphrase: PASSPHRASE })
          .addOperation(
            new Contract(policyId).call(
              "mark_settled",
              new Address(kp.publicKey()).toScVal(),
              nativeToScVal(Buffer.from(item.routeIdHex, "hex"), { type: "bytes" }),
              nativeToScVal(Buffer.from(txHash, "utf8"), { type: "bytes" }),
              nativeToScVal(verified, { type: "bool" }),
            ),
          )
          .setTimeout(180)
          .build();
        const prep = await server.prepareTransaction(tx);
        prep.sign(kp);
        const sent = await server.sendTransaction(prep);
        console.log(`darcy-policy mark_settled(verified=${verified}) TX:`, sent.hash);
      } catch (e) {
        console.log(`darcy-policy mark_settled(verified=${verified}) note:`, e.message.slice(0, 100));
      }
    }
  }
}

// 2. Complete Solana Devnet (SVM) CCTP V2 receive_message
const solItem = pending.Solana;
if (solItem && !solItem.completedDestTx && env.SOLANA_RELAYER_SECRET_JSON) {
  const solKp = SolKeypair.fromSecretKey(Uint8Array.from(JSON.parse(env.SOLANA_RELAYER_SECRET_JSON)));
  const conn = new Connection("https://api.devnet.solana.com", "confirmed");
  const solBal = await conn.getBalance(solKp.publicKey);
  console.log("Solana Devnet SOL balance:", solBal / LAMPORTS_PER_SOL);
  if (solBal < 0.02 * LAMPORTS_PER_SOL) {
    console.log(`SKIP Solana: needs >= 0.05 Devnet SOL on ${solKp.publicKey.toBase58()}`);
  } else {
    // Ensure recipient USDC ATA exists on Solana Devnet
    const recipientAta = await getOrCreateAssociatedTokenAccount(conn, solKp, SOL_USDC_MINT, solKp.publicKey);
    console.log("Solana Devnet USDC ATA ready:", recipientAta.address.toBase58());

    const msgBytes = Buffer.from(solItem.message.replace(/^0x/, ""), "hex");
    const attBytes = Buffer.from(solItem.attestation.replace(/^0x/, ""), "hex");
    const nonceBytes = msgBytes.subarray(12, 44);
    const burnTokenBytes = msgBytes.subarray(148 + 4, 148 + 36);

    const [authorityPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("message_transmitter_authority"), SOL_TOKEN_MESSENGER_V2.toBuffer()],
      SOL_MSG_TRANSMITTER_V2,
    );
    const [messageTransmitterPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("message_transmitter")],
      SOL_MSG_TRANSMITTER_V2,
    );
    const [usedNoncePda] = PublicKey.findProgramAddressSync(
      [Buffer.from("used_nonce"), nonceBytes],
      SOL_MSG_TRANSMITTER_V2,
    );
    const [mtEventAuth] = PublicKey.findProgramAddressSync(
      [Buffer.from("__event_authority")],
      SOL_MSG_TRANSMITTER_V2,
    );

    const [tokenMessengerPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("token_messenger")],
      SOL_TOKEN_MESSENGER_V2,
    );
    const [remoteTokenMessengerPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("remote_token_messenger"), Buffer.from("27")],
      SOL_TOKEN_MESSENGER_V2,
    );
    const [tokenMinterPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("token_minter")],
      SOL_TOKEN_MESSENGER_V2,
    );
    const [localTokenPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("local_token"), SOL_USDC_MINT.toBuffer()],
      SOL_TOKEN_MESSENGER_V2,
    );
    const [tokenPairPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("token_pair"), Buffer.from("27"), burnTokenBytes],
      SOL_TOKEN_MESSENGER_V2,
    );
    const [custodyPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("custody"), SOL_USDC_MINT.toBuffer()],
      SOL_TOKEN_MESSENGER_V2,
    );
    const [tmmEventAuth] = PublicKey.findProgramAddressSync(
      [Buffer.from("__event_authority")],
      SOL_TOKEN_MESSENGER_V2,
    );

    // Read fee_recipient pubkey from TokenMessenger account data (offset 8 + 32 denylister + 32 owner + 32 pending_owner + 32 message_body_version? Let's decode live!)
    const tmInfo = await conn.getAccountInfo(tokenMessengerPda);
    if (!tmInfo) throw new Error("Could not fetch TokenMessenger PDA on Solana Devnet");
    // In Circle TokenMessengerV2 struct:
    // 8 disc | 32 denylister | 32 owner | 32 pending_owner | 4 message_body_version | 1 authority_bump | 32 fee_recipient
    const feeRecipient = new PublicKey(tmInfo.data.subarray(8 + 32 + 32 + 32 + 4 + 1, 8 + 32 + 32 + 32 + 4 + 1 + 32));
    const feeRecipientAta = getAssociatedTokenAddressSync(SOL_USDC_MINT, feeRecipient, true);
    console.log("Solana CCTP V2 fee_recipient:", feeRecipient.toBase58(), "ATA:", feeRecipientAta.toBase58());

    // Anchor discriminator for global:receive_message
    const disc = crypto.createHash("sha256").update("global:receive_message").digest().subarray(0, 8);
    const msgLen = Buffer.alloc(4);
    msgLen.writeUInt32LE(msgBytes.length);
    const attLen = Buffer.alloc(4);
    attLen.writeUInt32LE(attBytes.length);
    const ixData = Buffer.concat([disc, msgLen, msgBytes, attLen, attBytes]);

    const ix = new TransactionInstruction({
      programId: SOL_MSG_TRANSMITTER_V2,
      keys: [
        { pubkey: solKp.publicKey, isSigner: true, isWritable: true },
        { pubkey: solKp.publicKey, isSigner: true, isWritable: false },
        { pubkey: authorityPda, isSigner: false, isWritable: false },
        { pubkey: messageTransmitterPda, isSigner: false, isWritable: false },
        { pubkey: usedNoncePda, isSigner: false, isWritable: true },
        { pubkey: SOL_TOKEN_MESSENGER_V2, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: mtEventAuth, isSigner: false, isWritable: false },
        { pubkey: SOL_MSG_TRANSMITTER_V2, isSigner: false, isWritable: false },
        // remainingAccounts for handle_receive_finalized_message CPI
        { pubkey: tokenMessengerPda, isSigner: false, isWritable: false },
        { pubkey: remoteTokenMessengerPda, isSigner: false, isWritable: false },
        { pubkey: tokenMinterPda, isSigner: false, isWritable: false },
        { pubkey: localTokenPda, isSigner: false, isWritable: true },
        { pubkey: tokenPairPda, isSigner: false, isWritable: false },
        { pubkey: feeRecipientAta, isSigner: false, isWritable: true },
        { pubkey: recipientAta.address, isSigner: false, isWritable: true },
        { pubkey: custodyPda, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: tmmEventAuth, isSigner: false, isWritable: false },
        { pubkey: SOL_TOKEN_MESSENGER_V2, isSigner: false, isWritable: false },
      ],
      data: ixData,
    });

    const tx = new Transaction().add(ix);
    const sig = await sendAndConfirmTransaction(conn, tx, [solKp], { commitment: "confirmed" });
    const solscanUrl = `https://solscan.io/tx/${sig}?cluster=devnet`;
    console.log("Solana Devnet CCTP receiveMessage CONFIRMED:", solscanUrl);

    solItem.completedDestTx = sig;
    fs.writeFileSync(pendingPath, JSON.stringify(pending, null, 2));

    await sql`
      UPDATE treasury_routes
      SET dest_tx_hash = ${sig},
          dest_explorer_url = ${solscanUrl},
          settlement_status = 'confirmed',
          confirmed_at = NOW()
      WHERE source_tx_hash = ${solItem.burnTxHash}
    `;
  }
}
