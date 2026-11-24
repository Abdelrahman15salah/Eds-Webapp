"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { FilePlus2, FileStack, Search } from "lucide-react";
import { dateTime, money } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { nextStep, type LabCase } from "@/lib/lab";
import { Alert, PageHead, Spinner } from "@/components/ui";
import { StatusBadge } from "@/components/lab/Status";

const FILTERS = [
  ["all", "All"],
  ["action", "Needs you"],
  ["open", "In progress"],
  ["done", "Completed"],
  ["draft", "Drafts"],
] as const;

export default function CasesPage() {
  const { data, error, loading } = useFetch<{ cases: LabCase[] }>("/lab/cases?limit=100");
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [q, setQ] = useState("");

  const cases = useMemo(() => {
    const all = data?.cases ?? [];
    const text = q.trim().toLowerCase();
    return all.filter((c) => {
      if (text && ![c.number, c.patient, c.clinic, c.doctor].some((v) => v.toLowerCase().includes(text))) return false;
      if (filter === "action") return nextStep(c) !== null;
      if (filter === "open") return !["draft", "completed", "cancelled"].includes(c.status);
      if (filter === "done") return c.status === "completed";
      if (filter === "draft") return c.status === "draft";
      return true;
    });
  }, [data, filter, q]);

  return (
    <div className="stack">
      <PageHead eyebrow="Lab" title="My cases">
        Every case you started, from draft to delivery.
      </PageHead>

      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="seg" role="group" aria-label="Filter cases">
          {FILTERS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="row">
          <label className="search">
            <Search size={15} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient or case number" aria-label="Search cases" />
          </label>
          <Link href="/app/lab/new" className="btn btn-primary btn-sm"><FilePlus2 size={14} /> New case</Link>
        </div>
      </div>

      {error ? <Alert>Could not load your cases. Please refresh.</Alert> : null}
      {loading ? (
        <div className="center"><Spinner /></div>
      ) : !data || data.cases.length === 0 ? (
        <div className="empty">
          <span className="ic"><FileStack size={28} /></span>
          <h3>No cases yet</h3>
          <p>Send your first case to the EDS design team. You will see its progress here.</p>
          <div style={{ marginTop: "1.4rem" }}>
            <Link href="/app/lab/new" className="btn btn-primary">Start a case</Link>
          </div>
        </div>
      ) : cases.length === 0 ? (
        <p className="muted">No cases match.</p>
      ) : (
        <div className="cases">
          {cases.map((c) => {
            const step = nextStep(c);
            const href = c.status === "draft" ? `/app/lab/new?draft=${c.id}` : `/app/lab/cases/${c.id}`;
            return (
              <Link key={c.id} href={href} className="case" data-action={step !== null}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <small className="eyebrow">{c.number}</small>
                  <StatusBadge status={c.status} />
                </div>
                <h3>{c.patient}</h3>
                <p className="hint">
                  {c.groups.length} restoration{c.groups.length === 1 ? "" : "s"} · {c.groups.reduce((n, g) => n + g.teeth.length, 0)} teeth
                  {c.clinic ? ` · ${c.clinic}` : ""}
                </p>
                <div className="row" style={{ justifyContent: "space-between", marginTop: "auto" }}>
                  <b className="gold">{money(c.pricing.approvedTotal ?? c.pricing.estimate, c.currency)}</b>
                  <small className="hint">{dateTime(c.updatedAt)}</small>
                </div>
                {step ? <span className="case-action">{step} →</span> : null}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
