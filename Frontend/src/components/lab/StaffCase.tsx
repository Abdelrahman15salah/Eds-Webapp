"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Check, Eye, Truck, UserCheck, X } from "lucide-react";
import { api, ApiError, dateTime, money } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  ADMIN_FLOW, DELIVERY_LABEL, DESIGNER_FLOW, EVENT_LABEL, STAFF_FILE_STATUSES, STATUS_LABEL, toMajor, toMinor,
  type Catalog, type StaffCase,
} from "@/lib/lab";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "../ui";
import { StatusBadge, StatusTimeline } from "./Status";
import PrescriptionView from "./PrescriptionView";
import FileList from "./FileList";
import StaffFiles from "./StaffFiles";

type Mode = "designer" | "admin";
type Staff = { id: string; name: string; email: string; openCases: number };
type AdminPayment = {
  id: string; method: string; provider: string; amount: number; currency: string; status: string; reference: string;
  proof: { originalName: string } | null; rejectReason: string | null; attention: { code: string; note: string } | null; createdAt: string;
};

// Runs one staff action, then refreshes the case and shows any error from the server.
function useAct(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  async function run(fn: () => Promise<unknown>, okNote = "") {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await fn();
      setNote(okNote);
      reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, note, run };
}

const MOVE_LABEL = (from: string, to: string) => {
  if (to === "in_progress") return from === "assigned" ? "Start work" : from === "revision_requested" ? "Start the changes" : "Back to work";
  return { quality_check: "Quality check", design_ready: "Design ready: send for review", completed: "Complete the case", under_review: "Open the review" }[to] ?? to;
};

// What stops this move right now, mirroring the server's rules. The server still has the final say.
function blocker(c: StaffCase, to: string): string | null {
  if (to === "in_progress" && c.status === "assigned") {
    if (!c.pricing.priceApproved) return "The price has not been approved yet.";
    if (c.pricing.paymentTiming === "before_work" && (c.pricing.approvedTotal ?? 0) > 0 && !c.payment.paid) return "The customer has to pay before work starts.";
  }
  if (to === "design_ready" && !c.files.some((f) => f.ready && ["preview", "final"].includes(f.category))) return "Upload a preview or a final file first.";
  if (to === "completed") {
    if (c.requireDesignApproval && c.designApproval.status !== "approved") return "The customer has not approved the design yet.";
    if (!c.files.some((f) => f.ready && f.category === "final")) return "Upload the final files first.";
  }
  return null;
}

function StatusCard({ c, mode, reload }: { c: StaffCase; mode: Mode; reload: () => void }) {
  const { busy, error, run } = useAct(reload);
  const moves = (mode === "admin" ? ADMIN_FLOW : DESIGNER_FLOW)[c.status] ?? [];
  return (
    <section className="card card-gold">
      <p className="eyebrow">Move the case</p>
      {error ? <div style={{ marginTop: "0.8rem" }}><Alert>{error}</Alert></div> : null}
      {moves.length === 0 ? (
        <p className="hint" style={{ marginTop: "0.8rem" }}>
          {c.status === "completed" ? "This case is complete." : c.status === "cancelled" ? "This case was cancelled." : c.status === "submitted" || c.status === "under_review" ? "Waiting to be assigned to a designer." : "Nothing to do right now."}
        </p>
      ) : (
        <div className="stack" style={{ gap: "0.6rem", marginTop: "0.8rem" }}>
          {moves.map((to, i) => {
            const why = blocker(c, to);
            return (
              <div key={to}>
                <button type="button" className={`btn btn-block ${i === 0 ? "btn-primary" : ""}`} disabled={busy || Boolean(why)} onClick={() => run(() => api.post(`/lab/cases/${c.id}/status`, { status: to }))}>
                  {MOVE_LABEL(c.status, to)}
                </button>
                {why ? <small className="hint" style={{ display: "block", marginTop: "0.3rem" }}>{why}</small> : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function PriceCard({ c, reload }: { c: StaffCase; reload: () => void }) {
  const { busy, error, note, run } = useAct(reload);
  const [amount, setAmount] = useState(toMajor(c.pricing.approvedTotal ?? c.pricing.estimate));
  const open = ["submitted", "under_review", "assigned"].includes(c.status) && !c.payment.paid;
  const parsed = toMinor(amount);
  const valid = amount.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;
  return (
    <section className="card">
      <p className="eyebrow">Price</p>
      <dl className="kv">
        <dt>Estimate</dt>
        <dd>{c.pricing.estimate === null ? "No published price" : money(c.pricing.estimate, c.currency)}</dd>
        <dt>Approved</dt>
        <dd>{c.pricing.priceApproved ? <b className="gold">{money(c.pricing.approvedTotal, c.currency)}</b> : "Not yet"}</dd>
        <dt>Payment</dt>
        <dd>{c.payment.paid ? `Paid${c.payment.method ? ` (${c.payment.method.replace("_", " ")})` : ""}` : "Not paid"}</dd>
      </dl>
      {c.pricing.unpriced.length ? <Alert kind="info">No published price for: {c.pricing.unpriced.join(", ")}. Type the amount yourself.</Alert> : null}
      {error ? <Alert>{error}</Alert> : null}
      {note ? <Alert kind="ok">{note}</Alert> : null}
      {open ? (
        <>
          <label className="field" style={{ marginBottom: "0.8rem" }}>
            <span>Approved price ({c.currency})</span>
            <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <small className="hint">Changing the price cancels any payment the customer already started. Use 0 for no charge.</small>
          </label>
          <button type="button" className="btn btn-primary btn-block" disabled={busy || !valid} onClick={() => run(() => api.post(`/lab/cases/${c.id}/price`, { amount: parsed }), "Price saved and the customer was told.")}>
            {c.pricing.priceApproved ? "Update the price" : "Approve the price"}
          </button>
        </>
      ) : c.payment.paid ? (
        <p className="hint">The price is fixed because the case is paid.</p>
      ) : null}
    </section>
  );
}

function AssignCard({ c, reload }: { c: StaffCase; reload: () => void }) {
  const staff = useFetch<{ staff: Staff[] }>("/lab/staff");
  const { busy, error, note, run } = useAct(reload);
  const [pick, setPick] = useState("");
  const closed = ["completed", "cancelled"].includes(c.status);
  const list = staff.data?.staff ?? [];
  const chosen = pick || list.find((s) => s.id === c.assignedTo?.id)?.id || "";
  return (
    <section className="card">
      <p className="eyebrow">Designer</p>
      <p style={{ margin: "0.7rem 0" }}>
        <UserCheck size={16} style={{ display: "inline", verticalAlign: "-3px", marginRight: 6 }} color="var(--gold-ink)" />
        {c.assignedTo?.name ? <b>{c.assignedTo.name}</b> : <span className="muted">Not assigned yet</span>}
      </p>
      {error ? <Alert>{error}</Alert> : null}
      {note ? <Alert kind="ok">{note}</Alert> : null}
      {!closed ? (
        <>
          <label className="field" style={{ marginBottom: "0.8rem" }}>
            <span>{c.assignedTo ? "Reassign to" : "Assign to"}</span>
            <select className="input" value={chosen} onChange={(e) => setPick(e.target.value)} disabled={staff.loading}>
              <option value="">Choose a designer…</option>
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.openCases} open
                </option>
              ))}
            </select>
            {!staff.loading && list.length === 0 ? <small className="hint">No one has the lab staff role yet. Give it to someone in Users.</small> : null}
          </label>
          <button type="button" className="btn btn-block" disabled={busy || !chosen || chosen === c.assignedTo?.id} onClick={() => run(() => api.post(`/lab/cases/${c.id}/assign`, { userId: chosen }), "Assigned. The designer was told.")}>
            {c.assignedTo ? "Reassign" : "Assign"}
          </button>
        </>
      ) : null}
    </section>
  );
}

function PaymentCard({ c, reload }: { c: StaffCase; reload: () => void }) {
  const payments = useFetch<{ payments: AdminPayment[] }>(c.pricing.priceApproved ? `/lab/cases/${c.id}/payments` : null);
  const { busy, error, note, run } = useAct(() => {
    payments.reload();
    reload();
  });
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const rows = payments.data?.payments ?? [];

  async function proof(p: AdminPayment) {
    try {
      const d = await api.get<{ url: string }>(`/payments/${p.id}/proof`);
      window.open(d.url, "_blank", "noopener");
    } catch (e) {
      alert(e instanceof ApiError ? e.message : "Could not open the proof.");
    }
  }

  if (!c.pricing.priceApproved) return null;
  return (
    <section className="card">
      <p className="eyebrow">Payments</p>
      {error ? <div style={{ marginTop: "0.8rem" }}><Alert>{error}</Alert></div> : null}
      {note ? <div style={{ marginTop: "0.8rem" }}><Alert kind="ok">{note}</Alert></div> : null}
      {rows.length ? (
        <div className="list" style={{ margin: "0.8rem 0" }}>
          {rows.map((p) => (
            <div key={p.id} className="note" style={{ cursor: "default", flexDirection: "column", gap: "0.5rem" }}>
              <div className="row" style={{ justifyContent: "space-between", width: "100%" }}>
                <b>{p.method.replace("_", " ")} · {money(p.amount, p.currency)}</b>
                <span className="badge">{p.status.replace("_", " ")}</span>
              </div>
              <small>Ref {p.reference} · {dateTime(p.createdAt)}{p.rejectReason ? ` · Rejected: ${p.rejectReason}` : ""}</small>
              {p.attention ? <Alert kind="info">Needs attention: {p.attention.note}</Alert> : null}
              {p.status === "under_review" ? (
                <div className="row">
                  <button type="button" className="btn btn-sm" onClick={() => proof(p)}><Eye size={13} /> View proof</button>
                  <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => run(() => api.post(`/payments/${p.id}/approve`), "Transfer approved. The case is paid.")}><Check size={13} /> Approve</button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={busy}
                    onClick={() => {
                      const reason = prompt("Why is this transfer rejected? The customer will see it.");
                      if (reason && reason.trim().length >= 3) run(() => api.post(`/payments/${p.id}/reject`, { reason: reason.trim() }), "Transfer rejected.");
                    }}
                  >
                    <X size={13} /> Reject
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {!c.payment.paid && c.payment.payable ? (
        <div style={{ marginTop: "0.8rem" }}>
          <p className="hint" style={{ marginBottom: "0.6rem" }}>Received the money another way?</p>
          <div className="grid grid-2" style={{ gap: "0 0.8rem" }}>
            <label className="field">
              <span>Method</span>
              <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
                {["cash", "bank_transfer", "instapay", "vodafone_cash", "other"].map((m) => (
                  <option key={m} value={m}>{m.replace("_", " ")}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Reference (optional)</span>
              <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} />
            </label>
          </div>
          <button
            type="button"
            className="btn btn-block"
            disabled={busy}
            onClick={() => confirm(`Record ${money(c.pricing.approvedTotal, c.currency)} as received (${method.replace("_", " ")})?`) && run(() => api.post(`/lab/cases/${c.id}/mark-paid`, { method, ...(reference.trim() ? { reference: reference.trim() } : {}) }), "Recorded as paid.")}
          >
            Record as paid
          </button>
        </div>
      ) : null}
    </section>
  );
}

function DeliveryCard({ c, reload }: { c: StaffCase; reload: () => void }) {
  const { busy, error, run } = useAct(reload);
  const order = ["ready_for_delivery", "out_for_delivery", "delivered"];
  const forward = order.filter((s) => order.indexOf(s) >= order.indexOf(c.delivery.status));
  const [to, setTo] = useState(forward[0] ?? "ready_for_delivery");
  const [tracking, setTracking] = useState(c.delivery.tracking);
  const a = c.delivery.address;
  return (
    <section className="card">
      <p className="eyebrow">Delivery</p>
      <div className="row" style={{ margin: "0.7rem 0" }}>
        <Truck size={18} color="var(--gold-ink)" />
        <b>{DELIVERY_LABEL[c.delivery.status]}</b>
        {c.delivery.tracking ? <span className="muted">· {c.delivery.tracking}</span> : null}
      </div>
      {a ? <p className="hint" style={{ marginBottom: "0.8rem" }}>{[a.organization, a.recipient, a.phone, a.street, a.unit, a.city, a.governorate].filter(Boolean).join(" · ")}{a.instructions ? ` · ${a.instructions}` : ""}</p> : null}
      {error ? <Alert>{error}</Alert> : null}
      {c.status === "completed" && c.delivery.status !== "delivered" ? (
        <>
          <div className="grid grid-2" style={{ gap: "0 0.8rem" }}>
            <label className="field">
              <span>Set to</span>
              <select className="input" value={to} onChange={(e) => setTo(e.target.value)}>
                {forward.map((s) => (
                  <option key={s} value={s}>{DELIVERY_LABEL[s]}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Tracking reference</span>
              <input className="input" value={tracking} onChange={(e) => setTracking(e.target.value)} />
            </label>
          </div>
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => run(() => api.post(`/lab/cases/${c.id}/delivery`, { status: to, tracking: tracking.trim() }))}>
            Update delivery
          </button>
        </>
      ) : c.status !== "completed" ? (
        <p className="hint">Delivery starts once the case is completed.</p>
      ) : null}
    </section>
  );
}

function CancelCard({ c, reload }: { c: StaffCase; reload: () => void }) {
  const { busy, error, note, run } = useAct(reload);
  if (["completed", "cancelled", "draft"].includes(c.status)) return null;
  return (
    <section className="card">
      {error ? <Alert>{error}</Alert> : null}
      {note ? <Alert kind="info">{note}</Alert> : null}
      <button
        type="button"
        className="btn btn-danger btn-block"
        disabled={busy}
        onClick={() => {
          const reason = prompt(`Cancel ${c.number}?${c.payment.paid ? " It is PAID, so the money must be refunded by hand." : ""} Tell the customer why (optional).`);
          if (reason === null) return;
          run(async () => {
            const d = await api.post<{ refundNeeded: boolean }>(`/lab/cases/${c.id}/cancel`, { reason: reason.trim() || undefined });
            if (d.refundNeeded) alert("Cancelled. This case was paid: refund the customer outside the system.");
          });
        }}
      >
        Cancel this case
      </button>
    </section>
  );
}

// One case, seen by the designer it is assigned to or by SuperAdmin.
export default function StaffCaseView({ mode }: { mode: Mode }) {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { data, error, loading, reload } = useFetch<{ case: StaffCase }>(`/lab/cases/${id}`);
  const catalog = useFetch<Catalog>("/public/lab/catalog").data;
  const back = mode === "admin" ? "/app/admin/lab-cases" : "/app/lab/assigned";

  if (loading) return <div className="center"><Spinner /></div>;
  if (error || !data) {
    return (
      <div className="stack">
        <Link href={back} className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> Back</Link>
        <Alert>{error instanceof ApiError && error.status === 404 ? "This case does not exist, or it is not assigned to you." : "Could not load this case."}</Alert>
      </div>
    );
  }

  const c = data.case;
  const admin = mode === "admin";
  const mine = admin || c.assignedTo?.id === user?.id;
  const customerFiles = c.files.filter((f) => ["scan", "photo", "xray"].includes(f.category));
  const open = c.revisions.filter((r) => !r.resolved);
  const needsPrice = admin && !c.pricing.priceApproved && ["submitted", "under_review", "assigned"].includes(c.status);
  const needsDesigner = admin && !c.assignedTo && ["submitted", "under_review"].includes(c.status);

  return (
    <div className="stack">
      <Link href={back} className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> {admin ? "All lab cases" : "Assigned cases"}</Link>

      <div className="page-head" style={{ marginBottom: 0 }}>
        <p className="eyebrow">{c.number}</p>
        <div className="row" style={{ marginTop: "0.5rem", gap: "1rem" }}>
          <h2 style={{ marginTop: 0 }}>{c.patient}</h2>
          <StatusBadge status={c.status} />
          {c.rush ? <span className="badge">Rush</span> : null}
        </div>
        <p>
          {c.customer ? `${c.customer.name} · ${c.customer.email}` : ""}
          {[c.doctor, c.clinic].filter(Boolean).length ? ` · ${[c.doctor, c.clinic].filter(Boolean).join(", ")}` : ""}
          {c.submittedAt ? ` · Sent ${dateTime(c.submittedAt)}` : ""}
        </p>
      </div>

      {open.length ? (
        <div className="callout">
          <b>The customer asked for changes</b>
          {open.map((r, i) => (
            <p key={i}>“{r.note}” <small className="hint">({dateTime(r.at)})</small></p>
          ))}
        </div>
      ) : null}
      {needsPrice ? <Alert kind="info">This case is waiting for you to approve the price.</Alert> : null}
      {needsDesigner ? <Alert kind="info">This case has no designer yet.</Alert> : null}
      {c.status === "assigned" && c.pricing.paymentTiming === "before_work" && c.pricing.priceApproved && !c.payment.paid ? <Alert kind="info">Waiting for the customer to pay before work can start.</Alert> : null}
      {c.status === "design_ready" && c.requireDesignApproval ? <Alert kind="info">{c.designApproval.status === "approved" ? "The customer approved the design." : "Waiting for the customer to approve the design."}</Alert> : null}
      {c.status === "cancelled" ? <Alert>Cancelled{c.cancelReason ? `: ${c.cancelReason}` : ""}.</Alert> : null}

      <div className="card"><StatusTimeline status={c.status} /></div>

      <div className="detail">
        <div className="stack">
          <PrescriptionView c={c} catalog={catalog} />

          <section className="card">
            <h3 style={{ marginBottom: "1rem" }}>Customer files</h3>
            <FileList caseId={c.id} files={customerFiles} emptyText="The customer has not attached any files." />
          </section>

          {catalog && STAFF_FILE_STATUSES.includes(c.status) && mine ? (
            <StaffFiles caseId={c.id} files={c.files} catalog={catalog} onChanged={reload} canUpload />
          ) : null}

          {c.events?.length ? (
            <section className="card">
              <h3 style={{ marginBottom: "1rem" }}>History</h3>
              <ol className="events">
                {[...c.events].reverse().map((e, i) => (
                  <li key={i}>
                    <span>{EVENT_LABEL[e.kind] ?? e.kind}{e.note && !e.kind.startsWith("file.") && e.kind !== "price_approved" ? `: ${e.note}` : ""}</span>
                    <small>{dateTime(e.at)}</small>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </div>

        <div className="stack">
          <StatusCard c={c} mode={mode} reload={reload} />
          {admin ? (
            <>
              <PriceCard key={`${c.pricing.approvedTotal}-${c.pricing.estimate}-${c.payment.paid}`} c={c} reload={reload} />
              <AssignCard c={c} reload={reload} />
              <PaymentCard c={c} reload={reload} />
              {c.physicalDelivery ? <DeliveryCard key={c.delivery.status} c={c} reload={reload} /> : null}
              <CancelCard c={c} reload={reload} />
            </>
          ) : (
            <section className="card">
              <p className="eyebrow">Payment</p>
              <p style={{ margin: "0.6rem 0" }}>{c.payment.paid ? "Paid" : c.pricing.priceApproved ? "Not paid yet" : "Price not approved yet"}</p>
              <p className="hint">Status: {STATUS_LABEL[c.status]}</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
