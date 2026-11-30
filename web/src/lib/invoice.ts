// Week 14: client for the stable_pay program (stablecoin invoices).
import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";

// After `anchor deploy` put the real id into web/.env as VITE_STABLE_PAY_ID.
export const STABLE_PAY_ID = new PublicKey(
  import.meta.env.VITE_STABLE_PAY_ID ?? "FZmbRa7Vt1PjjVQEi2EmziuKwMaTautei97q9eosncqp"
);

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

async function discriminator(name: string): Promise<Buffer> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`global:${name}`)
  );
  return Buffer.from(hash).subarray(0, 8);
}

function u64(value: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value);
  return buf;
}

export function findInvoicePda(merchant: PublicKey, invoiceId: bigint): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("invoice"), merchant.toBuffer(), u64(invoiceId)],
    STABLE_PAY_ID
  )[0];
}

export async function createInvoiceIx(
  merchant: PublicKey,
  mint: PublicKey,
  invoiceId: bigint,
  amount: bigint
): Promise<TransactionInstruction> {
  return new TransactionInstruction({
    programId: STABLE_PAY_ID,
    keys: [
      { pubkey: findInvoicePda(merchant, invoiceId), isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: merchant, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([await discriminator("create_invoice"), u64(invoiceId), u64(amount)]),
  });
}

export async function payInvoiceIx(
  invoice: PublicKey,
  mint: PublicKey,
  payerToken: PublicKey,
  merchantToken: PublicKey,
  payer: PublicKey
): Promise<TransactionInstruction> {
  return new TransactionInstruction({
    programId: STABLE_PAY_ID,
    keys: [
      { pubkey: invoice, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: payerToken, isSigner: false, isWritable: true },
      { pubkey: merchantToken, isSigner: false, isWritable: true },
      { pubkey: payer, isSigner: true, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: await discriminator("pay_invoice"),
  });
}

export async function cancelInvoiceIx(
  invoice: PublicKey,
  merchant: PublicKey
): Promise<TransactionInstruction> {
  return new TransactionInstruction({
    programId: STABLE_PAY_ID,
    keys: [
      { pubkey: invoice, isSigner: false, isWritable: true },
      { pubkey: merchant, isSigner: true, isWritable: true },
    ],
    data: await discriminator("cancel_invoice"),
  });
}

export interface InvoiceData {
  merchant: PublicKey;
  mint: PublicKey;
  payer: PublicKey;
  amount: bigint;
  invoiceId: bigint;
  paid: boolean;
  paidAt: number;
}

// Layout: 8 disc | 32 merchant | 32 mint | 32 payer | 8 amount | 8 id | 1 paid | 8 paid_at | 1 bump
export function decodeInvoice(data: Buffer): InvoiceData {
  let o = 8;
  const merchant = new PublicKey(data.subarray(o, o + 32)); o += 32;
  const mint = new PublicKey(data.subarray(o, o + 32)); o += 32;
  const payer = new PublicKey(data.subarray(o, o + 32)); o += 32;
  const amount = data.readBigUInt64LE(o); o += 8;
  const invoiceId = data.readBigUInt64LE(o); o += 8;
  const paid = data.readUInt8(o) === 1; o += 1;
  const paidAt = Number(data.readBigInt64LE(o));
  return { merchant, mint, payer, amount, invoiceId, paid, paidAt };
}

/** Decimals of an SPL mint account (byte 44 of the Mint layout). */
export function mintDecimals(data: Buffer): number {
  return data.readUInt8(44);
}

export const toBaseUnits = (value: string, decimals: number): bigint => {
  const [whole, frac = ""] = value.trim().split(".");
  const padded = (frac + "0".repeat(decimals)).slice(0, decimals);
  return BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(padded || "0");
};

export const fromBaseUnits = (value: bigint, decimals: number): string => {
  const s = value.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
};
