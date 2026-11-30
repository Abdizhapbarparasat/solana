import { useCallback, useEffect, useState } from "react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { EXPLORER, createAtaIdempotentIx, findAta } from "./lib/tipjar";
import {
  InvoiceData,
  cancelInvoiceIx,
  createInvoiceIx,
  decodeInvoice,
  findInvoicePda,
  fromBaseUnits,
  mintDecimals,
  payInvoiceIx,
  toBaseUnits,
} from "./lib/invoice";

type Msg = { kind: "info" | "error"; text: string; sig?: string } | null;

// A stablecoin mint to use by default (for tests: create your own with the week 7 script)
const DEFAULT_MINT: string = import.meta.env.VITE_STABLE_MINT ?? "";

export default function Invoices() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();

  // --- create ---
  const [mint, setMint] = useState(DEFAULT_MINT);
  const [price, setPrice] = useState("25");
  const [createdLink, setCreatedLink] = useState<string | null>(null);

  // --- pay ---
  const initial = new URLSearchParams(window.location.search).get("invoice") ?? "";
  const [invoiceAddr, setInvoiceAddr] = useState(initial);
  const [invoice, setInvoice] = useState<InvoiceData | null>(null);
  const [decimals, setDecimals] = useState(6);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const loadInvoice = useCallback(async () => {
    setInvoice(null);
    if (!invoiceAddr.trim()) return;
    try {
      const addr = new PublicKey(invoiceAddr.trim());
      const info = await connection.getAccountInfo(addr);
      if (!info) throw new Error("Invoice not found on this network");
      const inv = decodeInvoice(info.data as Buffer);
      const mintInfo = await connection.getAccountInfo(inv.mint);
      if (mintInfo) setDecimals(mintDecimals(mintInfo.data as Buffer));
      setInvoice(inv);
      setMsg(null);
    } catch (e) {
      setMsg({ kind: "error", text: (e as Error).message });
    }
  }, [connection, invoiceAddr]);

  useEffect(() => {
    loadInvoice();
  }, [loadInvoice]);

  const run = async (label: string, build: () => Promise<Transaction>) => {
    if (!publicKey) return;
    setBusy(true);
    setMsg({ kind: "info", text: `${label}: confirm in your wallet...` });
    try {
      const sig = await sendTransaction(await build(), connection);
      const latest = await connection.getLatestBlockhash();
      await connection.confirmTransaction({ signature: sig, ...latest }, "confirmed");
      setMsg({ kind: "info", text: `${label}: done.`, sig });
      await loadInvoice();
    } catch (e) {
      setMsg({ kind: "error", text: `${label} failed: ${(e as Error).message}` });
    } finally {
      setBusy(false);
    }
  };

  const onCreate = async () => {
    if (!publicKey) return;
    const mintKey = new PublicKey(mint.trim());
    const mintInfo = await connection.getAccountInfo(mintKey);
    if (!mintInfo) {
      setMsg({ kind: "error", text: "Mint not found on this network" });
      return;
    }
    const dec = mintDecimals(mintInfo.data as Buffer);
    const id = BigInt(Date.now()); // unique per merchant
    const pda = findInvoicePda(publicKey, id);
    await run("Create invoice", async () =>
      new Transaction().add(await createInvoiceIx(publicKey, mintKey, id, toBaseUnits(price, dec)))
    );
    const link = `${window.location.origin}${window.location.pathname}?invoice=${pda.toBase58()}`;
    setCreatedLink(link);
    setInvoiceAddr(pda.toBase58());
  };

  const onPay = () =>
    run("Pay invoice", async () => {
      const inv = invoice!;
      const addr = new PublicKey(invoiceAddr.trim());
      const merchantToken = findAta(inv.merchant, inv.mint);
      const payerToken = findAta(publicKey!, inv.mint);
      return new Transaction().add(
        // make sure the merchant can receive (payer covers the small rent if needed)
        createAtaIdempotentIx(publicKey!, inv.merchant, inv.mint),
        await payInvoiceIx(addr, inv.mint, payerToken, merchantToken, publicKey!)
      );
    });

  const onCancel = () =>
    run("Cancel invoice", async () =>
      new Transaction().add(
        await cancelInvoiceIx(new PublicKey(invoiceAddr.trim()), publicKey!)
      )
    );

  const isMerchant = invoice && publicKey && invoice.merchant.equals(publicKey);

  return (
    <div className="card">
      <h2>Stablecoin invoices</h2>

      {publicKey && (
        <>
          <p className="muted">Merchant: create an invoice and send the link to your customer.</p>
          <div className="row">
            <input
              placeholder="Stablecoin mint address"
              value={mint}
              onChange={(e) => setMint(e.target.value)}
            />
            <input value={price} onChange={(e) => setPrice(e.target.value)} style={{ maxWidth: 100 }} />
            <button className="primary" disabled={busy || !mint} onClick={onCreate}>
              Create invoice
            </button>
          </div>
          {createdLink && (
            <p className="muted" style={{ wordBreak: "break-all" }}>
              Share this link: <code>{createdLink}</code>
            </p>
          )}
        </>
      )}

      <p className="muted" style={{ marginTop: 16 }}>Customer: open an invoice by address or link.</p>
      <div className="row">
        <input
          placeholder="Invoice address"
          value={invoiceAddr}
          onChange={(e) => setInvoiceAddr(e.target.value)}
        />
      </div>

      {invoice && (
        <div style={{ marginTop: 12 }}>
          <div className="stat">
            <span><b>{fromBaseUnits(invoice.amount, decimals)}</b>amount (tokens)</span>
            <span>
              <b className={invoice.paid ? "ok" : ""}>{invoice.paid ? "PAID" : "UNPAID"}</b>status
            </span>
          </div>
          <p className="muted" style={{ wordBreak: "break-all" }}>
            Merchant: {invoice.merchant.toBase58()}
            {invoice.paid && (
              <>
                <br />Paid by: {invoice.payer.toBase58()} at {new Date(invoice.paidAt * 1000).toLocaleString()}
              </>
            )}
          </p>
          {publicKey && !invoice.paid && (
            <div className="row">
              <button className="primary" disabled={busy} onClick={onPay}>
                Pay {fromBaseUnits(invoice.amount, decimals)}
              </button>
              {isMerchant && (
                <button className="primary" disabled={busy} onClick={onCancel}>
                  Cancel invoice
                </button>
              )}
            </div>
          )}
          {!publicKey && <p className="muted">Connect a wallet to pay.</p>}
        </div>
      )}

      {msg && (
        <div className={`status ${msg.kind === "error" ? "error" : ""}`}>
          {msg.text}{" "}
          {msg.sig && (
            <a href={EXPLORER("tx", msg.sig)} target="_blank" rel="noreferrer">
              View on Explorer
            </a>
          )}
        </div>
      )}
    </div>
  );
}
