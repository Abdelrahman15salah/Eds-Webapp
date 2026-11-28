"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, CreditCard, Eye, X } from "lucide-react";
import { api, ApiError, dateTime, money } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";

type Pay = {
  id: string; orderId: string | null; labCaseId: string | null; method: string; provider: string; amount: number; currency: string; status: string; reference: string;
  user?: { id: string; name: string; email: string }; proof: { originalName: string } | null; rejectReason: string | null;
  attention: { code: string; note: string } | null; createdAt: string; paidAt: string | null;
};
type ListData = { payments: Pay[]; counts: Record<string, number>; pagination: { page: number; pages: number; total: number } };

const TABS = [["review", "Transfers to review"], ["attention", "Needs a decision"], ["all", "All payments"]] as const;
const label = (s: string) => s.replace(/_/g, " ");

function PaymentsPage() {
  const first = useSearchParams().get("tab");
  const [tab, setTab] = useState<(typeof TABS)[number][0]>(TABS.some(([t]) => t === first) ? (first as "review" | "attention" | "all") : "review");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const q = new URLSearchParams({ page: String(page), limit: "15" });
  if (tab === "review") q.set("status", "under_review");
  if (tab === "attention") q.set("attention", "true");
  const { data, error, loading, reload } = useFetch<ListData>(`/payments?${q}`);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      setMessage({ kind: "ok", text: ok });
      reload();
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof ApiError ? e.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  }

  async function proof(p: Pay) {
    try {
      const d = await api.get<{ url: string }>(`/payments/${p.id}/proof`);
      window.open(d.url, "_blank", "noopener");
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof ApiError ? e.message : "Could not open the proof." });
    }
  }

  const reviewCount = data?.counts.under_review ?? 0;

  return (
    <div className="stack">
      <PageHead eyebrow="Admin · Money" title="Payments">
        Check the transfer screenshots customers upload, and look at money that arrived but could not be used.
      </PageHead>

      <div className="seg" role="group" aria-label="Which payments">
        {TABS.map(([id, text]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => { setTab(id); setPage(1); setMessage(null); }}>
            {text}{id === "review" && reviewCount ? ` (${reviewCount})` : ""}
          </button>
        ))}
      </div>

      {message ? <Alert kind={message.kind}>{message.text}</Alert> : null}
      {error ? <Alert>Could not load payments.</Alert> : null}
      {loading ? (
        <div className="center"><Spinner /></div>
      ) : !data || data.payments.length === 0 ? (
        <div className="empty">
          <span className="ic"><CreditCard size={28} /></span>
          <h3>{tab === "review" ? "No transfers waiting" : tab === "attention" ? "Nothing needs a decision" : "No payments yet"}</h3>
          <p>{tab === "review" ? "When a customer uploads proof of a transfer it appears here, and you are notified." : tab === "attention" ? "Money that arrives for a cancelled or already-paid order or case shows up here." : "Payments appear when customers start paying."}</p>
        </div>
      ) : (
        <>
          <div className="list">
            {data.payments.map((p) => (
              <div key={p.id} className="card" style={{ padding: "1.1rem 1.3rem" }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                  <div>
                    <b style={{ fontSize: "1.05rem" }}>{money(p.amount, p.currency)}</b> <span className="muted">· {label(p.method)}</span>
                    <div className="hint" style={{ marginTop: "0.2rem" }}>
                      {p.user ? `${p.user.name} (${p.user.email})` : ""} · Ref {p.reference} · {dateTime(p.createdAt)}
                    </div>
                    <div className="hint">
                      For{" "}
                      {p.labCaseId ? <Link href={`/app/admin/lab-cases/${p.labCaseId}`} style={{ color: "var(--gold-ink-2)", textDecoration: "underline" }}>a lab case</Link> : "a course order"}
                    </div>
                  </div>
                  <span className="badge" style={p.status === "succeeded" ? { color: "var(--success)", borderColor: "var(--success)" } : undefined}>{label(p.status)}</span>
                </div>
                {p.rejectReason ? <p className="hint" style={{ marginTop: "0.6rem" }}>Rejected: {p.rejectReason}</p> : null}
                {p.attention ? <div style={{ marginTop: "0.8rem" }}><Alert kind="info">{p.attention.note}</Alert></div> : null}
                {p.status === "under_review" ? (
                  <div className="row" style={{ marginTop: "0.9rem" }}>
                    <button type="button" className="btn btn-sm" onClick={() => proof(p)}><Eye size={13} /> View proof{p.proof ? ` (${p.proof.originalName})` : ""}</button>
                    <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => confirm(`Approve ${money(p.amount, p.currency)} from ${p.user?.name}? Only do this after checking your bank or wallet statement.`) && act(() => api.post(`/payments/${p.id}/approve`), "Transfer approved. What was bought is now paid.")}><Check size={13} /> Approve</button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      disabled={busy}
                      onClick={() => {
                        const reason = prompt("Why is this transfer rejected? The customer will read it.");
                        if (reason && reason.trim().length >= 3) act(() => api.post(`/payments/${p.id}/reject`, { reason: reason.trim() }), "Transfer rejected and the customer was told.");
                      }}
                    >
                      <X size={13} /> Reject
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          {data.pagination.pages > 1 ? (
            <div className="pager">
              <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={14} /> Previous</button>
              <span className="muted">Page {data.pagination.page} of {data.pagination.pages}</span>
              <button type="button" className="btn btn-sm" disabled={page >= data.pagination.pages} onClick={() => setPage(page + 1)}>Next <ChevronRight size={14} /></button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

export default function PaymentsAdminPage() {
  return (
    <Suspense fallback={<div className="center"><Spinner /></div>}>
      <PaymentsPage />
    </Suspense>
  );
}
