"use client";

import Link from "next/link";
import { ArrowRight, FilePlus2, FileStack, MapPin } from "lucide-react";
import { dateTime, money } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { nextStep, type LabCase } from "@/lib/lab";
import { useFetch } from "@/lib/useFetch";
import { PageHead, Spinner } from "@/components/ui";
import { StatusBadge } from "@/components/lab/Status";

export default function LabOverview() {
  const { user } = useAuth();
  const { data, loading } = useFetch<{ cases: LabCase[] }>("/lab/cases?limit=100");
  const cases = data?.cases ?? [];
  const needs = cases.filter((c) => nextStep(c) !== null);
  const working = cases.filter((c) => !["draft", "completed", "cancelled"].includes(c.status)).length;
  const done = cases.filter((c) => c.status === "completed").length;
  const recent = cases.slice(0, 4);

  return (
    <div className="stack">
      <PageHead eyebrow="Lab" title={`Welcome, ${user?.name.split(" ")[0] ?? ""}`}>
        Send cases for digital design and follow them to delivery.
      </PageHead>

      <div className="grid grid-3">
        <Link href="/app/lab/new" className="tile">
          <span className="ic"><FilePlus2 size={22} /></span>
          <h3>New case</h3>
          <p>Describe a case, attach scans and send it.</p>
        </Link>
        <Link href="/app/lab/cases" className="tile">
          <span className="ic"><FileStack size={22} /></span>
          <h3>My cases</h3>
          <p>{loading ? "Loading…" : `${working} in progress · ${done} completed`}</p>
        </Link>
        <Link href="/app/lab/address" className="tile">
          <span className="ic"><MapPin size={22} /></span>
          <h3>Delivery address</h3>
          <p>Where physical deliveries go.</p>
        </Link>
      </div>

      {loading ? (
        <div className="center" style={{ minHeight: 120 }}><Spinner /></div>
      ) : (
        <>
          {needs.length ? (
            <section>
              <p className="eyebrow" style={{ marginBottom: "0.8rem" }}>Needs you</p>
              <div className="list">
                {needs.map((c) => (
                  <Link key={c.id} href={c.status === "draft" ? `/app/lab/new?draft=${c.id}` : `/app/lab/cases/${c.id}`} className="note" data-unread="true">
                    <span className="pip" />
                    <div style={{ flex: 1 }}>
                      <b>{c.number} · {c.patient}</b>
                      <p>{nextStep(c)}</p>
                    </div>
                    <ArrowRight size={16} color="var(--gold)" />
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {recent.length ? (
            <section>
              <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.8rem" }}>
                <p className="eyebrow">Recent cases</p>
                <Link href="/app/lab/cases" className="muted" style={{ fontSize: "0.85rem" }}>See all →</Link>
              </div>
              <div className="cases">
                {recent.map((c) => (
                  <Link key={c.id} href={c.status === "draft" ? `/app/lab/new?draft=${c.id}` : `/app/lab/cases/${c.id}`} className="case">
                    <div className="row" style={{ justifyContent: "space-between" }}>
                      <small className="eyebrow">{c.number}</small>
                      <StatusBadge status={c.status} />
                    </div>
                    <h3>{c.patient}</h3>
                    <div className="row" style={{ justifyContent: "space-between", marginTop: "auto" }}>
                      <b className="gold">{money(c.pricing.approvedTotal ?? c.pricing.estimate, c.currency)}</b>
                      <small className="hint">{dateTime(c.updatedAt)}</small>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ) : (
            <div className="empty">
              <span className="ic"><FilePlus2 size={28} /></span>
              <h3>Send your first case</h3>
              <p>Choose the teeth, pick the restoration, attach your scans, and our designers take it from there.</p>
              <div style={{ marginTop: "1.4rem" }}>
                <Link href="/app/lab/new" className="btn btn-primary">Start a case</Link>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
