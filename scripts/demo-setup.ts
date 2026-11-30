// Week 15: prepares the live demo.
// Creates a test stablecoin (6 decimals, like USDC) on Devnet, mints 100 to your wallet and,
// optionally, sends 50 to a second wallet that will play the customer.
//
// Usage (from the repository root):
//   npm install
//   npx tsx scripts/demo-setup.ts [CUSTOMER_WALLET_ADDRESS]
//
// Then copy the printed VITE_STABLE_MINT line into web/.env.
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  clusterApiUrl,
} from "@solana/web3.js";
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  transfer,
} from "@solana/spl-token";
import fs from "fs";
import os from "os";
import path from "path";

const DECIMALS = 6;
const unit = (n: number) => BigInt(n) * 10n ** BigInt(DECIMALS);

async function main() {
  const connection = new Connection(clusterApiUrl("devnet"), "confirmed");

  const keyPath = path.join(os.homedir(), ".config", "solana", "id.json");
  const payer = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(keyPath, "utf-8")))
  );
  console.log("Merchant wallet:", payer.publicKey.toBase58());

  const balance = await connection.getBalance(payer.publicKey);
  console.log("SOL balance:", balance / LAMPORTS_PER_SOL);
  if (balance < 0.1 * LAMPORTS_PER_SOL) {
    throw new Error("Not enough SOL. Run `solana airdrop 2` or use https://faucet.solana.com");
  }

  // 1. Test stablecoin
  const mint = await createMint(connection, payer, payer.publicKey, null, DECIMALS);
  console.log("Stablecoin mint:", mint.toBase58());

  // 2. 100 tokens for the merchant wallet
  const myAta = await getOrCreateAssociatedTokenAccount(connection, payer, mint, payer.publicKey);
  await mintTo(connection, payer, mint, myAta.address, payer, unit(100));
  console.log("Minted 100 tokens to", payer.publicKey.toBase58());

  // 3. Optional: 50 tokens for the customer wallet
  const customerArg = process.argv[2];
  if (customerArg) {
    const customer = new PublicKey(customerArg);
    const customerAta = await getOrCreateAssociatedTokenAccount(connection, payer, mint, customer);
    await transfer(connection, payer, myAta.address, customerAta.address, payer, unit(50));
    console.log("Sent 50 tokens to customer", customer.toBase58());
  } else {
    console.log("(No customer address given: pass one as the first argument to fund a second wallet)");
  }

  console.log("\nAdd this line to web/.env:");
  console.log(`VITE_STABLE_MINT=${mint.toBase58()}`);
  console.log(`\nExplorer: https://explorer.solana.com/address/${mint.toBase58()}?cluster=devnet`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
