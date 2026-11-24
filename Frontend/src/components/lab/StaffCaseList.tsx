"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Inbox, Search } from "lucide-react";
import { dateTime, money } from "@/lib/api";
import { STATUS_LABEL, type StaffCase } from "@/lib/lab";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "../ui";
import { StatusBadge } from "./Status";

type ListData = { cases: StaffCase[]; counts?: Record<string, number>; pagination: { page: number; pages: number; total: number } };

// What a designer should do next with a case, in plain words. Null when nothing is needed from them.
const designerNext = (c: StaffCase): string | null => {
  if (c.status === "revision_requested") return "The customer asked for changes";
  if (c.status === "assigned") return c.pricing.paymentTiming === "before_work" && (c.pricing.approvedTotal ?? 0) > 0 && !c.payment.paid ? "Waiting for the customer to pay" : c.pricing.priceApproved ? "Start work" : "Waiting for the price";
  if (c.status === "in_progress") return "Continue the design";
  if (c.status === "quality_check") return "Finish the quality check";
  if (c.status === "design_ready") return c.requireDesignApproval && c.designApproval.status !== "approved" ? "Waiting for the customer to review" : "Complete the case";
  return null;
};

const ATTENTION = [
  ["", "All"],
  ["awaiting_price", "Needs a price"],
  ["unassigned", "Not assigned"],
  ["awaiting_payment", "Awaiting payment"],
  ["awaiting_design_approval", "Awaiting design approval"],
] as const;

export default function StaffCaseList({ mode }: { mode: "designer" | "admin" }) {
  const router = useRouter();
  const admin = mode === "admin";
  const base = admin ? "/app/admin/lab-cases" : "/app/lab/assigned";

  const sp = useSearchParams();
  const initial = sp.get("attention") ?? "";
  const customer = sp.get("customer") ?? "";
  const [designer, setDesigner] = useState("");
  const staff = useFetch<{ staff: { id: string; name: string; openCases: number }[] }>(admin ? "/lab/staff" : null).data?.staff ?? [];
  const [attention, setAttention] = useState(ATTENTION.some(([id]) => id === initial) ? initial : "");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<"active" | "needs" | "done" | "all">("active");

  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const params = new URLSearchParams({ scope: "all", limit: admin ? "15" : "100", page: String(admin ? page : 1) });
  if (admin && attention) params.set("attention", attention);
  if (admin && status) params.set("status", status);
  if (admin && designer) params.set("assignedTo", designer);
  if (admin && customer) params.set("customer", customer);
  if (search) params.set("search", search);
  const { data, error, loading } = useFetch<ListData>(`/lab/cases?${params}`);

  const rows = useMemo(() => {
    const all = data?.cases ?? [];
    if (admin) return all;
    return all.filter((c) => (filter === "active" ? !["completed", "cancelled"].includes(c.status) : filter === "needs" ? designerNext(c) !== null && !/^Waiting/.test(designerNext(c) ?? "") : filter === "done" ? ["completed", "cancelled"].includes(c.status) : true));
  }, [data, admin, filter]);

  const counts = data?.counts ?? {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <div className="stack">
      <PageHead eyebrow={admin ? "Admin · Lab" : "Designer"} title={admin ? "Lab cases" : "Assigned cases"}>
        {admin ? "Approve prices, assign designers, follow every case and handle delivery." : "Cases assigned to you. Open one to see the scans, upload designs and move it forward."}
      </PageHead>

      {admin ? (
        <>
          <div className="seg" role="group" aria-label="What needs attention">
            {ATTENTION.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={attention === id} onClick={() => { setAttention(id); setPage(1); }}>
                {label}
              </button>
            ))}
          </div>
          {customer ? (
            <div className="row"><span className="badge">One customer&apos;s cases</span><Link href="/app/admin/lab-cases" className="btn btn-sm btn-ghost">Show all cases</Link></div>
          ) : null}
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div className="row">
            <label className="field" style={{ margin: 0, minWidth: 190 }}>
              <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status">
                <option value="">All statuses ({total})</option>
                {Object.entries(counts).map(([s, n]) => (
                  <option key={s} value={s}>{STATUS_LABEL[s] ?? s} ({n})</option>
                ))}
              </select>
            </label>
            {staff.length ? (
              <label className="field" style={{ margin: 0, minWidth: 190 }}>
                <select className="input" value={designer} onChange={(e) => { setDesigner(e.target.value); setPage(1); }} aria-label="Filter by designer">
                  <option value="">All designers</option>
                  {staff.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.openCases} open)</option>)}
                </select>
              </label>
            ) : null}
            </div>
            <label className="search">
              <Search size={15} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient, clinic or case number" aria-label="Search cases" />
            </label>
          </div>
        </>
      ) : (
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="seg" role="group" aria-label="Filter cases">
            {([["active", "Active"], ["needs", "Needs you"], ["done", "Finished"], ["all", "All"]] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
            ))}
          </div>
          <label className="search">
            <Search size={15} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient or case number" aria-label="Search cases" />
          </label>
        </div>
      )}

      {error ? <Alert>Could not load the cases. Please refresh.</Alert> : null}
      {loading ? (
        <div className="center"><Spinner /></div>
      ) : rows.length === 0 ? (
        <div className="empty">
          <span className="ic"><Inbox size={28} /></span>
          <h3>{admin ? "No cases match" : "Nothing here"}</h3>
          <p>{admin ? "Try another filter, or wait for customers to send cases." : "Cases appear here once SuperAdmin assigns them to you."}</p>
        </div>
      ) : admin ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Case</th><th>Patient · customer</th><th>Status</th><th>Designer</th><th>Price</th><th>Paid</th><th>Sent</th></tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} tabIndex={0} onClick={() => router.push(`${base}/${c.id}`)} onKeyDown={(e) => e.key === "Enter" && router.push(`${base}/${c.id}`)}>
                    <td><Link href={`${base}/${c.id}`} onClick={(e) => e.stopPropagation()}><b>{c.number}</b></Link></td>
                    <td>{c.patient}<small>{c.customer?.name}</small></td>
                    <td><StatusBadge status={c.status} /></td>
                    <td>{c.assignedTo?.name ?? <span className="muted">—</span>}</td>
                    <td>{c.pricing.priceApproved ? money(c.pricing.approvedTotal, c.currency) : <span className="muted">{c.pricing.estimate === null ? "To quote" : `~ ${money(c.pricing.estimate, c.currency)}`}</span>}</td>
                    <td>{c.payment.paid ? "Yes" : c.pricing.priceApproved ? "No" : "—"}</td>
                    <td>{c.submittedAt ? dateTime(c.submittedAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data && data.pagination.pages > 1 ? (
            <div className="row" style={{ justifyContent: "center" }}>
              <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={14} /> Previous</button>
              <span className="muted">Page {data.pagination.page} of {data.pagination.pages} · {data.pagination.total} cases</span>
              <button type="button" className="btn btn-sm" disabled={page >= data.pagination.pages} onClick={() => setPage(page + 1)}>Next <ChevronRight size={14} /></button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="cases">
          {rows.map((c) => {
            const next = designerNext(c);
            return (
              <Link key={c.id} href={`${base}/${c.id}`} className="case" data-action={next !== null && !/^Waiting/.test(next)}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <small className="eyebrow">{c.number}</small>
                  <StatusBadge status={c.status} />
                </div>
                <h3>{c.patient}</h3>
                <p className="hint">
                  {c.groups.length} restoration{c.groups.length === 1 ? "" : "s"} · {c.groups.reduce((n, g) => n + g.teeth.length, 0)} teeth{c.rush ? " · RUSH" : ""}
                  {c.customer ? ` · ${c.customer.name}` : ""}
                </p>
                <small className="hint" style={{ marginTop: "auto" }}>{c.submittedAt ? `Sent ${dateTime(c.submittedAt)}` : ""}</small>
                {next ? <span className="case-action">{next} →</span> : null}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
