"use client";

import { useState } from "react";
import { Award, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { api, ApiError, dateTime } from "@/lib/api";
import { TIER_LABEL, type Certificate } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";
import Modal from "@/components/Modal";

type Data = { certificates: (Certificate & { revokedReason?: string | null })[]; counts: { pending: number; issued: number; revoked: number }; pagination: { page: number; pages: number; total: number } };

function Revoke({ c, onClose, onDone }: { c: Certificate; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post(`/certificates/${c.id}/revoke`, { reason: reason.trim() });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not revoke.");
      setBusy(false);
    }
  }
  return (
    <Modal title="Revoke certificate" onClose={onClose}>
      <form onSubmit={save} noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <p className="hint" style={{ marginBottom: "1rem" }}>{c.studentName} · {c.courseTitle} · {c.code}. The verify page will show it as revoked.</p>
        <label className="field"><span>Reason (kept in the audit log)</span><textarea className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} autoFocus /></label>
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || reason.trim().length < 3}>{busy ? "Revoking…" : "Revoke certificate"}</button>
      </form>
    </Modal>
  );
}

export default function AdminCertificates() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [revoking, setRevoking] = useState<Certificate | null>(null);
  const [problem, setProblem] = useState("");
  const params = new URLSearchParams({ page: String(page), limit: "15" });
  if (status) params.set("status", status);
  const { data, error, loading, reload } = useFetch<Data>(`/certificates?${params}`);

  const act = async (c: Certificate, what: "approve" | "reinstate") => {
    setProblem("");
    try {
      await api.post(`/certificates/${c.id}/${what}`);
      reload();
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "Could not do that.");
    }
  };

  const counts = data?.counts;
  return (
    <div className="stack">
      <PageHead eyebrow="Admin" title="Certificates">Approve certificates when issuing is set to approval, or revoke one that should not stand. Change the mode in Platform Settings.</PageHead>
      <div className="seg" role="group" aria-label="Status">
        {([["", "All"], ["pending", `Waiting${counts ? ` (${counts.pending})` : ""}`], ["issued", `Issued${counts ? ` (${counts.issued})` : ""}`], ["revoked", `Revoked${counts ? ` (${counts.revoked})` : ""}`]] as const).map(([v, l]) => (
          <button key={v} type="button" aria-pressed={status === v} onClick={() => { setStatus(v); setPage(1); }}>{l}</button>
        ))}
      </div>
      {problem ? <Alert>{problem}</Alert> : null}
      {error ? <Alert>Could not load certificates.</Alert> : null}
      {loading ? <div className="center"><Spinner /></div> : !data?.certificates.length ? (
        <div className="empty"><span className="ic"><Award size={28} /></span><h3>No certificates here</h3><p>Certificates appear as students complete modules.</p></div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Student</th><th>Course</th><th>Tier</th><th>Status</th><th>Code</th><th /></tr></thead>
              <tbody>
                {data.certificates.map((c) => (
                  <tr key={c.id}>
                    <td><b>{c.studentName}</b></td>
                    <td>{c.courseTitle}<br /><small className="hint">{c.modulesCompleted} of {c.modulesTotal} modules{c.issuedAt ? ` · issued ${dateTime(c.issuedAt)}` : ""}</small></td>
                    <td>{TIER_LABEL[c.tier]}</td>
                    <td><span className="badge" style={c.status === "issued" ? { color: "var(--success)", borderColor: "var(--success)" } : c.status === "revoked" ? { color: "var(--danger)", borderColor: "var(--danger)" } : undefined}>{c.status}</span>{c.revokedReason ? <><br /><small className="hint">{c.revokedReason}</small></> : null}</td>
                    <td><small>{c.code}</small></td>
                    <td style={{ textAlign: "right" }}>
                      <div className="row" style={{ justifyContent: "flex-end" }}>
                        {c.status === "pending" ? <button type="button" className="btn btn-sm btn-primary" onClick={() => act(c, "approve")}>Approve</button> : null}
                        {c.status === "revoked" ? <button type="button" className="btn btn-sm" onClick={() => act(c, "reinstate")}>Reinstate</button> : null}
                        {c.status !== "revoked" ? <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRevoking(c)}>Revoke</button> : null}
                        <a className="btn btn-sm btn-ghost" href={`/certificates/${c.id}/pdf`} aria-label={`PDF for ${c.studentName}`}><Download size={14} /></a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.pagination.pages > 1 ? (
            <div className="pager">
              <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={14} /> Previous</button>
              <span className="hint">Page {page} of {data.pagination.pages}</span>
              <button type="button" className="btn btn-sm" disabled={page >= data.pagination.pages} onClick={() => setPage(page + 1)}>Next <ChevronRight size={14} /></button>
            </div>
          ) : null}
        </>
      )}
      {revoking ? <Revoke c={revoking} onClose={() => setRevoking(null)} onDone={() => { setRevoking(null); reload(); }} /> : null}
    </div>
  );
}
