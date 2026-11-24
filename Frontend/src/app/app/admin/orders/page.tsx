"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus, Receipt } from "lucide-react";
import { api, ApiError, dateTime, money } from "@/lib/api";
import type { Order } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";
import Modal from "@/components/Modal";
import GrantAccess from "@/components/admin/GrantAccess";

type AdminOrder = Order & { user?: { id: string; name: string } };
type EnrollmentRow = { id: string; user?: { id: string; name: string }; scope: "course" | "module"; course: { id: string; title: string }; module: { id: string; title?: string } | null; source: "purchase" | "grant"; paidAmount: number; currency: string | null; status: "active" | "revoked"; createdAt: string };
type Pager = { page: number; pages: number; total: number };

const METHODS = ["cash", "bank_transfer", "instapay", "vodafone_cash", "other"];
const label = (m: string) => m.replace("_", " ");

function Pagination({ p, set }: { p: Pager; set: (n: number) => void }) {
  if (p.pages <= 1) return null;
  return (
    <div className="pager">
      <button type="button" className="btn btn-sm" disabled={p.page <= 1} onClick={() => set(p.page - 1)}><ChevronLeft size={14} /> Previous</button>
      <span className="hint">Page {p.page} of {p.pages} · {p.total} in total</span>
      <button type="button" className="btn btn-sm" disabled={p.page >= p.pages} onClick={() => set(p.page + 1)}>Next <ChevronRight size={14} /></button>
    </div>
  );
}

function OrderModal({ o, onClose, onChanged }: { o: AdminOrder; onClose: () => void; onChanged: () => void }) {
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };
  return (
    <Modal title={`Order ${o.number}`} onClose={onClose}>
      {error ? <Alert>{error}</Alert> : null}
      <p className="hint" style={{ marginBottom: "1rem" }}>{o.user?.name ?? "Student"} · placed {dateTime(o.createdAt)} · {o.status}{o.paymentMethod ? ` · ${label(o.paymentMethod)}` : ""}{o.paidAt ? ` · paid ${dateTime(o.paidAt)}` : ""}</p>
      <div className="quote-lines">
        {o.items.map((i, k) => (
          <div key={k} className="qline"><span>{i.title}<small>{i.type === "course" ? "Full course" : `Module of ${i.courseTitle}`}{i.discount ? ` · −${money(i.discount, o.currency)} discount` : ""}{i.credit ? ` · −${money(i.credit, o.currency)} credit` : ""}</small></span><b>{money(i.amount, o.currency)}</b></div>
        ))}
      </div>
      <div className="qtotal"><span>Total</span><b className="gold">{money(o.total, o.currency)}</b></div>
      {o.status === "pending" ? (
        <section className="stack" style={{ gap: "0.8rem", marginTop: "1.4rem" }}>
          <p className="eyebrow">Money received outside the website?</p>
          <div className="grid grid-2">
            <label className="field" style={{ marginBottom: 0 }}><span>How it was paid</span><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m} value={m}>{label(m)}</option>)}</select></label>
            <label className="field" style={{ marginBottom: 0 }}><span>Reference (optional)</span><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} /></label>
          </div>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => api.post(`/orders/${o.id}/pay`, { method, ...(reference.trim() ? { reference: reference.trim() } : {}) }))}>Mark as paid and open access</button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { if (confirm(`Cancel order ${o.number}?`)) void run(() => api.post(`/orders/${o.id}/cancel`)); }}>Cancel this order</button>
        </section>
      ) : null}
    </Modal>
  );
}

function Orders() {
  const [status, setStatus] = useState("");
  const [currency, setCurrency] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<AdminOrder | null>(null);
  const params = new URLSearchParams({ page: String(page), limit: "15" });
  if (status) params.set("status", status);
  if (currency) params.set("currency", currency);
  const { data, error, loading, reload } = useFetch<{ orders: AdminOrder[]; pagination: Pager }>(`/orders?${params}`);
  return (
    <div className="stack">
      <div className="row">
        <select className="input" style={{ width: "auto" }} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status"><option value="">All orders</option><option value="pending">Waiting for payment</option><option value="paid">Paid</option><option value="cancelled">Cancelled</option></select>
        <select className="input" style={{ width: "auto" }} value={currency} onChange={(e) => { setCurrency(e.target.value); setPage(1); }} aria-label="Filter by currency"><option value="">EGP and USD</option><option>EGP</option><option>USD</option></select>
      </div>
      {error ? <Alert>Could not load the orders.</Alert> : null}
      {loading ? <div className="center"><Spinner /></div> : !data?.orders.length ? (
        <div className="empty"><span className="ic"><Receipt size={28} /></span><h3>No orders</h3><p>Orders placed by students appear here.</p></div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Order</th><th>Student</th><th>Total</th><th>Status</th><th>Paid by</th><th>Placed</th></tr></thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.id} style={{ cursor: "pointer" }} onClick={() => setOpen(o)}>
                    <td><button type="button" className="btn btn-sm btn-ghost" onClick={() => setOpen(o)}>{o.number}</button></td>
                    <td>{o.user ? <Link href={`/app/academy/students/${o.user.id}`} style={{ textDecoration: "underline" }} onClick={(e) => e.stopPropagation()}>{o.user.name}</Link> : "—"}</td>
                    <td>{money(o.total, o.currency)}</td>
                    <td><span className="badge" style={o.status === "paid" ? { color: "var(--success)", borderColor: "var(--success)" } : undefined}>{o.status === "pending" ? "waiting" : o.status}</span></td>
                    <td>{o.paymentMethod ? label(o.paymentMethod) : "—"}</td>
                    <td>{dateTime(o.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination p={data.pagination} set={setPage} />
        </>
      )}
      {open ? <OrderModal o={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); }} /> : null}
    </div>
  );
}

function Enrollments() {
  const [status, setStatus] = useState("active");
  const [source, setSource] = useState("");
  const [page, setPage] = useState(1);
  const [granting, setGranting] = useState(false);
  const [problem, setProblem] = useState("");
  const params = new URLSearchParams({ page: String(page), limit: "15" });
  if (status) params.set("status", status);
  if (source) params.set("source", source);
  const { data, error, loading, reload } = useFetch<{ enrollments: EnrollmentRow[]; pagination: Pager }>(`/enrollments?${params}`);

  const revoke = async (e: EnrollmentRow) => {
    if (!confirm(`Take away ${e.user?.name ?? "this student"}'s access to ${e.module?.title ?? e.course.title}?`)) return;
    setProblem("");
    try {
      await api.post(`/enrollments/${e.id}/revoke`);
      reload();
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : "Could not revoke access.");
    }
  };

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <select className="input" style={{ width: "auto" }} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status"><option value="">Active and revoked</option><option value="active">Active</option><option value="revoked">Revoked</option></select>
          <select className="input" style={{ width: "auto" }} value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }} aria-label="Filter by source"><option value="">Bought and granted</option><option value="purchase">Bought</option><option value="grant">Granted by us</option></select>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setGranting(true)}><Plus size={15} /> Grant access</button>
      </div>
      {problem ? <Alert>{problem}</Alert> : null}
      {error ? <Alert>Could not load enrollments.</Alert> : null}
      {loading ? <div className="center"><Spinner /></div> : !data?.enrollments.length ? (
        <div className="empty"><h3>No enrollments</h3><p>Access appears here when a student pays or you grant it.</p></div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Student</th><th>Access to</th><th>How</th><th>Paid</th><th>Since</th><th /></tr></thead>
              <tbody>
                {data.enrollments.map((e) => (
                  <tr key={e.id} style={e.status === "revoked" ? { opacity: 0.55 } : undefined}>
                    <td>{e.user ? <Link href={`/app/academy/students/${e.user.id}`} style={{ textDecoration: "underline" }}>{e.user.name}</Link> : "—"}</td>
                    <td><b>{e.module?.title ?? "Whole course"}</b><br /><small className="hint">{e.course.title}</small></td>
                    <td>{e.source === "grant" ? "Granted" : "Bought"}</td>
                    <td>{e.source === "purchase" && e.currency ? money(e.paidAmount, e.currency) : "—"}</td>
                    <td>{dateTime(e.createdAt)}</td>
                    <td style={{ textAlign: "right" }}>{e.status === "active" ? <button type="button" className="btn btn-sm btn-ghost" onClick={() => revoke(e)}>Revoke</button> : <span className="badge">revoked</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination p={data.pagination} set={setPage} />
        </>
      )}
      {granting ? <GrantAccess onClose={() => setGranting(false)} onGranted={() => { setGranting(false); reload(); }} /> : null}
    </div>
  );
}

export default function AdminOrdersPage() {
  const [tab, setTab] = useState<"orders" | "enrollments">("orders");
  return (
    <div className="stack">
      <PageHead eyebrow="Admin" title="Orders & enrollments">Purchases, and who currently has access to what.</PageHead>
      <div className="seg" role="group" aria-label="Section">
        <button type="button" aria-pressed={tab === "orders"} onClick={() => setTab("orders")}>Orders</button>
        <button type="button" aria-pressed={tab === "enrollments"} onClick={() => setTab("enrollments")}>Enrollments</button>
      </div>
      {tab === "orders" ? <Orders /> : <Enrollments />}
    </div>
  );
}
