"use client";

import { useRef, useState } from "react";
import { CheckCircle2, CreditCard, Landmark, Upload } from "lucide-react";
import { api, ApiError, dateTime, money } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { putToStorage, mimeFor, extOf } from "@/lib/upload";
import type { LabCase } from "@/lib/lab";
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
  expiresAt: string | null;
  proof: { originalName: string } | null;
  rejectReason: string | null;
};

const OPEN = ["created", "awaiting_proof", "under_review"];

// Everything about paying for one case: the price, the choice of method, then what to do for that method.
export default function PaymentPanel({ c, reload }: { c: LabCase; reload: () => void }) {
  const canPay = c.payment.payable;
  const methods = useFetch<{ methods: Method[] }>(canPay ? `/payments/methods?currency=${c.currency}` : null);
  const payments = useFetch<{ payments: Payment[] }>(c.pricing.priceApproved && c.status !== "draft" ? `/lab/cases/${c.id}/payments` : null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const total = c.pricing.approvedTotal;
  const open = payments.data?.payments.find((p) => OPEN.includes(p.status));
  const last = payments.data?.payments[0];

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      payments.reload();
      reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const choose = (method: string) => run(() => api.post(`/lab/cases/${c.id}/checkout`, { method }));
  const cancel = (p: Payment) => run(() => api.post(`/payments/${p.id}/cancel`));
  const simulate = (p: Payment, outcome: "paid" | "failed") => run(() => api.post(`/payments/${p.id}/simulate`, { outcome }));
  const capture = (p: Payment) => run(() => api.post(`/payments/${p.id}/capture`));
  const proof = (p: Payment, f: File) =>
    run(async () => {
      const made = await api.post<{ upload: { method: string; url: string; headers: Record<string, string> } }>(`/payments/${p.id}/proof`, { fileName: f.name, mimeType: mimeFor(f), size: f.size });
      await putToStorage({ ...made.upload, headers: { ...made.upload.headers, "Content-Type": mimeFor(f) } }, f);
      await api.post(`/payments/${p.id}/proof/complete`);
    });

  return (
    <section className="card card-gold" aria-label="Price and payment">
      <p className="eyebrow">Price and payment</p>

      <div className="price-big">
        {c.pricing.priceApproved ? (
          <>
            <b className="gold">{money(total, c.currency)}</b>
            <small>Approved by EDS</small>
          </>
        ) : (
          <>
            <b>{c.pricing.estimate === null ? "To be confirmed" : money(c.pricing.estimate, c.currency)}</b>
            <small>Estimate. EDS will confirm the price.</small>
          </>
        )}
      </div>

      {c.pricing.lines.length ? (
        <div className="quote-lines">
          {c.pricing.lines.map((l, i) => (
            <div key={i} className="qline">
              <span>
                {l.service}
                <small>
                  {l.units} × {money(l.unitPrice, c.currency)}
                </small>
              </span>
              <b>{money(l.amount, c.currency)}</b>
            </div>
          ))}
          {c.pricing.rushAmount ? (
            <div className="qline">
              <span>
                Rush case<small>+{c.pricing.rushPercent}%</small>
              </span>
              <b>{money(c.pricing.rushAmount, c.currency)}</b>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? <Alert>{error}</Alert> : null}

      {c.payment.paid ? (
        <Alert kind="ok">
          <CheckCircle2 size={16} style={{ display: "inline", verticalAlign: "-3px" }} /> Paid{c.payment.method && c.payment.method !== "free" ? ` by ${c.payment.method.replace("_", " ")}` : ""}
          {c.payment.paidAt ? ` on ${dateTime(c.payment.paidAt)}` : ""}.
        </Alert>
      ) : c.status === "draft" ? (
        <p className="hint">Send the case to get the price confirmed.</p>
      ) : c.status === "cancelled" ? (
        <p className="hint">This case was cancelled.</p>
      ) : !c.pricing.priceApproved ? (
        <p className="hint">EDS is checking your case. You will be notified when the price is approved, and you can pay then.</p>
      ) : (
        <>
          <p className="hint" style={{ margin: "1rem 0" }}>
            {c.pricing.paymentTiming === "on_delivery"
              ? "You can pay now or when the design is delivered. Your final files unlock once the case is paid."
              : "Pay now so work can start. Your final files unlock once the case is paid."}
          </p>

          {payments.loading || methods.loading ? (
            <div className="center" style={{ minHeight: 80 }}><Spinner /></div>
          ) : open ? (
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
                {methods.data && methods.data.methods.length === 0 ? <p className="hint">No payment method is available for {c.currency} yet. Please contact EDS.</p> : null}
              </div>
            </>
          )}
        </>
      )}
    </section>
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
