"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ScrollText } from "lucide-react";
import { dateTime } from "@/lib/api";
import { ENTITY_LABEL, ENTITY_TYPES, humanAction } from "@/lib/admin";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";

type Log = {
  id: string; action: string; entityType: string; entityId: string;
  actor: { id: string; name: string | null; roles: string[] };
  changes: { field: string; from: unknown; to: unknown }[]; meta: Record<string, unknown> | null; createdAt: string;
};
type ListData = { logs: Log[]; pagination: { page: number; pages: number; total: number } };

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

export default function AuditPage() {
  const [entity, setEntity] = useState("");
  const [q, setQ] = useState("");
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => {
      setAction(q.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [q]);

  const params = new URLSearchParams({ page: String(page), limit: "20" });
  if (entity) params.set("entityType", entity);
  if (action) params.set("action", action);
  const { data, error, loading } = useFetch<ListData>(`/audit-logs?${params}`);

  return (
    <div className="stack">
      <PageHead eyebrow="Admin · System" title="Audit log">
        Who changed what, and when. Nothing here can be edited or deleted.
      </PageHead>

      <div className="row" style={{ justifyContent: "space-between" }}>
        <select className="input" style={{ width: "auto" }} value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }} aria-label="Filter by kind of record">
          <option value="">All kinds of records</option>
          {ENTITY_TYPES.map((t) => <option key={t} value={t}>{ENTITY_LABEL[t]}</option>)}
        </select>
        <label className="search">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Action, e.g. order.pay" aria-label="Filter by action" />
        </label>
      </div>

      {error ? <Alert>Could not load the audit log. Check the action filter and try again.</Alert> : null}
      {loading ? (
        <div className="center"><Spinner /></div>
      ) : !data || data.logs.length === 0 ? (
        <div className="empty">
          <span className="ic"><ScrollText size={28} /></span>
          <h3>Nothing recorded</h3>
          <p>Changes made by staff appear here as they happen.</p>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>When</th><th>What happened</th><th>Who</th><th>Record</th></tr></thead>
              <tbody>
                {data.logs.map((l) => (
                  <tr key={l.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{dateTime(l.createdAt)}</td>
                    <td>
                      <details className="row-detail">
                        <summary>
                          <b>{humanAction(l.action)}</b>
                          <small>{l.action}{l.changes.length || l.meta ? " · details" : ""}</small>
                        </summary>
                        {l.changes.length ? (
                          <div className="diff" style={{ marginTop: "0.6rem" }}>
                            {l.changes.map((c, i) => (
                              <span key={i}><b>{c.field}</b>: <code>{show(c.from)}</code> → <code>{show(c.to)}</code></span>
                            ))}
                          </div>
                        ) : null}
                        {l.meta ? <pre className="json">{JSON.stringify(l.meta, null, 2)}</pre> : null}
                      </details>
                    </td>
                    <td>{l.actor.name ?? "Unknown"}<small>{l.actor.roles.join(", ")}</small></td>
                    <td>{ENTITY_LABEL[l.entityType] ?? l.entityType}<small>{l.entityId.slice(-6)}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={14} /> Newer</button>
            <span className="muted">Page {data.pagination.page} of {data.pagination.pages} · {data.pagination.total} entries</span>
            <button type="button" className="btn btn-sm" disabled={page >= data.pagination.pages} onClick={() => setPage(page + 1)}>Older <ChevronRight size={14} /></button>
          </div>
        </>
      )}
    </div>
  );
}
