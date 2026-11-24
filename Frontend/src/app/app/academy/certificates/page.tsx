"use client";

import Link from "next/link";
import { Award, Download, ExternalLink } from "lucide-react";
import { dateTime } from "@/lib/api";
import { TIER_LABEL, useOwned, type Certificate, type CourseDetail } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";

type Standing = { courseId: string; modulesCompleted: number; modulesTotal: number; tier: string | null; next: { tier: string; modulesNeeded: number } | null; certificate: Certificate | null };

function CourseStanding({ id }: { id: string }) {
  const course = useFetch<{ course: CourseDetail }>(`/courses/${id}`).data?.course;
  const s = useFetch<Standing>(`/courses/${id}/certificate`).data;
  if (!course || !s) return null;
  const pct = s.modulesTotal ? (s.modulesCompleted / s.modulesTotal) * 100 : 0;
  return (
    <div className="card" style={{ padding: "1.1rem 1.3rem" }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <Link href={`/app/academy/learning/${id}`}><b>{course.title}</b></Link>
        <span className="badge">{s.tier ? `${TIER_LABEL[s.tier]} so far` : "No module completed yet"}</span>
      </div>
      <div className="bar" style={{ margin: "0.8rem 0 0.5rem" }}><i style={{ width: `${pct}%` }} /></div>
      <p className="hint">
        {s.modulesCompleted} of {s.modulesTotal} modules completed
        {s.next ? ` · ${s.next.modulesNeeded} more for ${TIER_LABEL[s.next.tier]}` : s.tier === "platinum" ? " · top tier reached" : ""}
      </p>
    </div>
  );
}

export default function CertificatesPage() {
  const { owned } = useOwned();
  const { data, loading, error } = useFetch<{ certificates: Certificate[] }>("/certificates/me");
  const list = data?.certificates ?? [];
  return (
    <div className="stack">
      <PageHead eyebrow="Academy" title="Certificates">Each completed module raises your certificate for that course: Bronze, Silver, Gold, then Platinum when you finish them all.</PageHead>
      {error ? <Alert>Could not load your certificates.</Alert> : null}
      {loading ? <div className="center"><Spinner /></div> : list.length === 0 ? (
        <div className="empty"><span className="ic"><Award size={28} /></span><h3>No certificates yet</h3><p>Complete a module by passing its required assignments and your certificate starts here.</p></div>
      ) : (
        <div className="list">
          {list.map((c) => (
            <div key={c.id} className="cert">
              <span className="file-ic"><Award size={22} /></span>
              <div className="cert-main">
                <b>{c.courseTitle}</b>
                <small className="hint">{TIER_LABEL[c.tier]} · {c.modulesCompleted} of {c.modulesTotal} modules · {c.code}</small>
                {c.status === "pending" ? <small className="hint">Waiting for approval by the Academy.</small> : null}
                {c.status === "revoked" ? <small className="hint" style={{ color: "var(--danger)" }}>Revoked</small> : null}
                {c.status === "issued" && c.issuedAt ? <small className="hint">Issued {dateTime(c.issuedAt)}</small> : null}
              </div>
              {c.status === "issued" ? (
                <div className="row">
                  <a className="btn btn-sm btn-primary" href={`/certificates/${c.id}/pdf`}><Download size={14} /> PDF</a>
                  <a className="btn btn-sm" href={`/verify/${c.code}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Verify</a>
                </div>
              ) : <span className="badge">{c.status}</span>}
            </div>
          ))}
        </div>
      )}
      {owned.courseIds.size ? (
        <section className="stack" style={{ gap: "0.8rem" }}>
          <p className="eyebrow">Your progress</p>
          {[...owned.courseIds].map((id) => <CourseStanding key={id} id={id} />)}
        </section>
      ) : null}
    </div>
  );
}
