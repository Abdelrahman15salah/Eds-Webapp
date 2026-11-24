"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft, BellRing, PencilLine, Truck, XCircle } from "lucide-react";
import { api, ApiError, dateTime } from "@/lib/api";
import { DELIVERY_LABEL, labelFor, type Catalog, type LabCase } from "@/lib/lab";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "@/components/ui";
import { StatusBadge, StatusTimeline } from "@/components/lab/Status";
import DesignReview from "@/components/lab/DesignReview";
import PaymentPanel from "@/components/lab/PaymentPanel";
import FileList from "@/components/lab/FileList";
import CaseFiles from "@/components/lab/CaseFiles";

const CAN_ADD_FILES = ["submitted", "under_review", "assigned", "revision_requested"];
const CAN_CANCEL = ["submitted", "under_review", "assigned"];

function Detail() {
  const { id } = useParams<{ id: string }>();
  const sent = useSearchParams().get("sent") === "1";
  const { data, error, loading, reload } = useFetch<{ case: LabCase }>(`/lab/cases/${id}`);
  const catalog = useFetch<Catalog>("/public/lab/catalog").data;
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  if (loading) return <div className="center"><Spinner /></div>;
  if (error || !data) {
    return (
      <div className="stack">
        <Link href="/app/lab/cases" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> My cases</Link>
        <Alert>{error instanceof ApiError && error.status === 404 ? "We could not find this case." : "Could not load this case. Please try again."}</Alert>
      </div>
    );
  }

  const c = data.case;
  const customerFiles = c.files.filter((f) => ["scan", "photo", "xray"].includes(f.category));
  const finals = c.files.filter((f) => f.category === "final");
  const finalsLocked = finals.some((f) => f.locked);
  const needsReview = c.status === "design_ready" && c.designApproval.status === "pending";
  const mustPay = c.payment.payable;

  async function cancel() {
    const why = prompt("Cancel this case? You can tell us why (optional).");
    if (why === null) return;
    setBusy(true);
    setActionError("");
    try {
      await api.post(`/lab/cases/${c.id}/cancel`, { reason: why.trim() || undefined });
      reload();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "Could not cancel the case.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <Link href="/app/lab/cases" className="btn btn-sm btn-ghost"><ArrowLeft size={14} /> My cases</Link>
        <div className="row">
          {c.status === "draft" ? (
            <Link href={`/app/lab/new?draft=${c.id}`} className="btn btn-primary btn-sm"><PencilLine size={14} /> Continue editing</Link>
          ) : null}
          {c.status === "draft" || (CAN_CANCEL.includes(c.status) && !c.payment.paid) ? (
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={cancel}><XCircle size={14} /> Cancel case</button>
          ) : null}
        </div>
      </div>

      <div className="page-head" style={{ marginBottom: 0 }}>
        <p className="eyebrow">{c.number}</p>
        <div className="row" style={{ marginTop: "0.5rem", gap: "1rem" }}>
          <h2 style={{ marginTop: 0 }}>{c.patient}</h2>
          <StatusBadge status={c.status} />
        </div>
        <p>
          {[c.doctor, c.clinic].filter(Boolean).join(" · ")}
          {c.assignedTo?.name ? ` · Designer: ${c.assignedTo.name}` : ""}
          {c.submittedAt ? ` · Sent ${dateTime(c.submittedAt)}` : ""}
        </p>
      </div>

      {sent ? <Alert kind="ok">Your case was sent. EDS will review it and approve the price, and you will be notified.</Alert> : null}
      {actionError ? <Alert>{actionError}</Alert> : null}
      {needsReview ? <Alert kind="info"><BellRing size={15} style={{ display: "inline", verticalAlign: "-2px" }} /> Your design is ready for review. Look at it below, then approve it or ask for changes.</Alert> : null}
      {mustPay && !needsReview ? <Alert kind="info">The price is approved. {c.pricing.paymentTiming === "on_delivery" ? "You can pay whenever you like; final files unlock once paid." : "Please pay so work can start."}</Alert> : null}
      {c.status === "completed" && finalsLocked ? <Alert kind="info">Your case is complete. Pay below to unlock your final files.</Alert> : null}
      {c.status === "cancelled" ? <Alert>This case was cancelled{c.cancelReason ? `: ${c.cancelReason}` : ""}.</Alert> : null}

      <div className="card">
        <StatusTimeline status={c.status} />
      </div>

      <div className="detail">
        <div className="stack">
          <DesignReview c={c} reload={reload} />

          {finals.length && c.status === "completed" ? (
            <section className="card card-gold">
              <h3 style={{ marginBottom: "0.4rem" }}>Final files</h3>
              <p className="hint" style={{ marginBottom: "1rem" }}>{finalsLocked ? "Pay for the case to unlock these files." : "Your finished design files are ready to download."}</p>
              <FileList caseId={c.id} files={finals} />
            </section>
          ) : null}

          <section className="card">
            <h3 style={{ marginBottom: "1rem" }}>Prescription</h3>
            <dl className="summary">
              {c.groups.map((g, i) => (
                <div key={i} style={{ display: "contents" }}>
                  <dt>Restoration {i + 1}</dt>
                  <dd>
                    {g.restoration} · {g.material}
                    <small className="hint" style={{ display: "block" }}>
                      Teeth: {catalog ? labelFor(g.teeth, catalog.teeth, c.notation) : g.teeth.join(", ")}
                      {g.waxupPurpose ? ` · Wax-up: ${g.waxupPurpose}` : ""}
                    </small>
                    {g.bridge ? (
                      <small className="hint" style={{ display: "block" }}>
                        {g.bridge.connection}: {g.bridge.roles.map((r) => `${catalog ? labelFor([r.tooth], catalog.teeth, c.notation) : r.tooth} ${r.role}`).join(", ")}
                        {g.bridge.ponticDesign ? ` · Pontic: ${g.bridge.ponticDesign}` : ""}
                      </small>
                    ) : null}
                  </dd>
                </div>
              ))}
              {c.implantLibrary ? (<><dt>Implant library</dt><dd>{c.implantLibrary}{c.scanbody ? ` · ${c.scanbody}` : ""}</dd></>) : null}
              {c.occlusion || c.contacts ? (<><dt>Occlusion · contacts</dt><dd>{[c.occlusion, c.contacts].filter(Boolean).join(" · ")}</dd></>) : null}
              <dt>Options</dt>
              <dd>{[c.pinkPorcelain && "Pink porcelain", c.rush && "Rush", c.requireDesignApproval && "Design approval", c.physicalDelivery && "Physical delivery"].filter(Boolean).join(" · ") || "None"}</dd>
              {c.instructions ? (<><dt>Instructions</dt><dd style={{ whiteSpace: "pre-wrap" }}>{c.instructions}</dd></>) : null}
            </dl>
          </section>

          <section className="card">
            <h3 style={{ marginBottom: "1rem" }}>Your files</h3>
            {CAN_ADD_FILES.includes(c.status) && catalog ? (
              <CaseFiles caseId={c.id} files={c.files} catalog={catalog} onChanged={reload} />
            ) : (
              <FileList caseId={c.id} files={customerFiles} emptyText="No files were attached." />
            )}
          </section>
        </div>

        <div className="stack">
          <PaymentPanel c={c} reload={reload} />

          {c.physicalDelivery ? (
            <section className="card" aria-label="Delivery">
              <p className="eyebrow">Delivery</p>
              <div className="row" style={{ margin: "0.7rem 0" }}>
                <Truck size={20} color="var(--gold)" />
                <b>{DELIVERY_LABEL[c.delivery.status]}</b>
              </div>
              {c.delivery.tracking ? <p className="hint">Tracking: <b style={{ color: "var(--text)" }}>{c.delivery.tracking}</b></p> : null}
              {c.delivery.address ? (
                <p className="hint" style={{ marginTop: "0.6rem" }}>
                  {[c.delivery.address.recipient, c.delivery.address.phone, c.delivery.address.street, c.delivery.address.city, c.delivery.address.governorate].filter(Boolean).join(" · ")}
                </p>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function CasePage() {
  return (
    <Suspense fallback={<div className="center"><Spinner /></div>}>
      <Detail />
    </Suspense>
  );
}
