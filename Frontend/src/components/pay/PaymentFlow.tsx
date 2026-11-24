"use client";

import { useRef, useState } from "react";
import { CreditCard, Landmark, Upload } from "lucide-react";
import { api, ApiError, money } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { extOf, mimeFor, putToStorage } from "@/lib/upload";
import { Alert, Spinner } from "../ui";

type Method = { method: string; label: string; kind: "online" | "manual" };
type Payment = {
  id: string;
  method: string;
  provider: string;
  amount: number;
  currency: string;
  status: string;
  reference: string;
  redirectUrl: string | null;
  instructions: { account?: string; note?: string; billReference?: string } | null;
  proof: { originalName: string } | null;
  rejectReason: string | null;
};

const OPEN = ["created", "awaiting_proof", "under_review"];

// How a customer pays for one thing (a course order or a lab case): choose a method, then do what that method needs.
// checkoutPath starts a payment; listPath lists the attempts. Everything else is the same for every kind of purchase.
export default function PaymentFlow({ currency, checkoutPath, listPath, onChanged }: { currency: string; checkoutPath: string; listPath: string; onChanged: () => void }) {
  const methods = useFetch<{ methods: Method[] }>(`/payments/methods?currency=${currency}`);
  const payments = useFetch<{ payments: Payment[] }>(listPath);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const open = payments.data?.payments.find((p) => OPEN.includes(p.status));
  const last = payments.data?.payments[0];

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      payments.reload();
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const choose = (method: string) => run(() => api.post(checkoutPath, { method }));
  const cancel = (p: Payment) => run(() => api.post(`/payments/${p.id}/cancel`));
  const simulate = (p: Payment, outcome: "paid" | "failed") => run(() => api.post(`/payments/${p.id}/simulate`, { outcome }));
  const capture = (p: Payment) => run(() => api.post(`/payments/${p.id}/capture`));
  const proof = (p: Payment, f: File) =>
    run(async () => {
      const made = await api.post<{ upload: { method: string; url: string; headers: Record<string, string> } }>(`/payments/${p.id}/proof`, { fileName: f.name, mimeType: mimeFor(f), size: f.size });
      await putToStorage({ ...made.upload, headers: { ...made.upload.headers, "Content-Type": mimeFor(f) } }, f);
      await api.post(`/payments/${p.id}/proof/complete`);
    });

  if (payments.loading || methods.loading) return <div className="center" style={{ minHeight: 80 }}><Spinner /></div>;

  return (
    <div>
      {error ? <Alert>{error}</Alert> : null}
      {open ? (
        <OpenPayment p={open} busy={busy} onCancel={() => cancel(open)} onSimulate={(o) => simulate(open, o)} onCapture={() => capture(open)} onProof={(f) => proof(open, f)} file={file} />
      ) : (
        <>
          {last?.status === "rejected" ? <Alert>Your last payment was not accepted{last.rejectReason ? `: ${last.rejectReason}` : ""}. You can try again.</Alert> : null}
          {last?.status === "failed" ? <Alert>Your last payment did not go through. You can try again.</Alert> : null}
          <p className="eyebrow" style={{ marginBottom: "0.7rem" }}>Choose how to pay</p>
          <div className="methods">
            {(methods.data?.methods ?? []).map((m) => (
              <button key={m.method} type="button" className="method" disabled={busy} onClick={() => choose(m.method)}>
                {m.kind === "online" ? <CreditCard size={18} /> : <Landmark size={18} />}
                <span>
                  <b>{m.label}</b>
                  <small>{m.kind === "online" ? "Pay online" : "Transfer and upload a screenshot"}</small>
                </span>
              </button>
            ))}
            {methods.data && methods.data.methods.length === 0 ? <p className="hint">No payment method is available for {currency} yet. Please contact EDS.</p> : null}
          </div>
        </>
      )}
    </div>
  );
}

function OpenPayment({ p, busy, onCancel, onSimulate, onCapture, onProof, file }: { p: Payment; busy: boolean; onCancel: () => void; onSimulate: (o: "paid" | "failed") => void; onCapture: () => void; onProof: (f: File) => void; file: React.RefObject<HTMLInputElement | null> }) {
  const testMode = p.redirectUrl?.includes("/pay/fake/");
  return (
    <div className="open-pay">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b>{p.method.replace("_", " ").toUpperCase()}</b>
        <span className="badge">Ref {p.reference}</span>
      </div>

      {p.status === "created" ? (
        <>
          {testMode ? (
            <>
              <Alert kind="info">Test mode: no real money moves. Use these buttons to pretend the payment provider answered.</Alert>
              <div className="row">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onSimulate("paid")}>Simulate: paid</button>
                <button type="button" className="btn" disabled={busy} onClick={() => onSimulate("failed")}>Simulate: declined</button>
              </div>
            </>
          ) : p.instructions?.billReference ? (
            <Alert kind="info">Pay this Fawry bill number at any Fawry outlet or in the Fawry app: <b>{p.instructions.billReference}</b></Alert>
          ) : p.redirectUrl ? (
            <>
              <a className="btn btn-primary btn-block" href={p.redirectUrl}>Continue to payment</a>
              {p.provider === "paypal" ? (
                <button type="button" className="btn btn-block" style={{ marginTop: "0.6rem" }} disabled={busy} onClick={onCapture}>I approved it in PayPal</button>
              ) : null}
            </>
          ) : null}
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onCancel}>Choose another method</button>
        </>
      ) : null}

      {p.status === "awaiting_proof" ? (
        <>
          <dl className="summary">
            <dt>Send exactly</dt><dd><b className="gold">{money(p.amount, p.currency)}</b></dd>
            <dt>To</dt><dd>{p.instructions?.account || "—"}</dd>
            {p.instructions?.note ? (<><dt>Note</dt><dd>{p.instructions.note}</dd></>) : null}
            <dt>Write this reference</dt><dd><b>{p.reference}</b></dd>
          </dl>
          <p className="hint">Then upload a screenshot or PDF of the transfer so EDS can confirm it.</p>
          <input
            ref={file}
            type="file"
            hidden
            accept=".png,.jpg,.jpeg,.webp,.pdf"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f && extOf(f.name)) onProof(f);
              e.target.value = "";
            }}
          />
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => file.current?.click()}>
            <Upload size={15} /> {busy ? "Uploading…" : "Upload proof of transfer"}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onCancel}>Choose another method</button>
        </>
      ) : null}

      {p.status === "under_review" ? (
        <Alert kind="info">Your transfer proof{p.proof ? ` (${p.proof.originalName})` : ""} is being checked by EDS. You will be notified when it is confirmed.</Alert>
      ) : null}
    </div>
  );
}
