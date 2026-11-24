"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { BadgeCheck, ShieldX } from "lucide-react";
import { dateTime } from "@/lib/api";
import { TIER_LABEL } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Spinner } from "@/components/ui";

type Verification = { valid: boolean; status: string; code: string; studentName: string; courseTitle: string; tier: string; modulesCompleted: number; modulesTotal: number; issuedAt: string | null };

// Public page: anyone with a certificate code can check it is real. It shows only what is printed on the certificate.
export default function VerifyPage() {
  const { code } = useParams<{ code: string }>();
  const { data, loading, error } = useFetch<{ certificate: Verification }>(`/certificates/verify/${encodeURIComponent(code)}`);
  const c = data?.certificate;
  return (
    <div className="fullscreen">
      <div className="card card-gold" style={{ width: "min(520px, 92%)", textAlign: "center" }}>
        {loading ? <Spinner /> : error || !c ? (
          <>
            <ShieldX size={40} color="var(--danger)" style={{ margin: "0 auto" }} />
            <h3 style={{ marginTop: "0.8rem" }}>No certificate matches this code</h3>
            <p className="muted" style={{ margin: "0.6rem 0 1.4rem" }}>Check the code printed on the certificate and try again.</p>
          </>
        ) : (
          <>
            {c.valid ? <BadgeCheck size={44} color="var(--success)" style={{ margin: "0 auto" }} /> : <ShieldX size={44} color="var(--danger)" style={{ margin: "0 auto" }} />}
            <h3 style={{ marginTop: "0.8rem" }}>{c.valid ? "This certificate is genuine" : "This certificate was revoked"}</h3>
            <p style={{ fontSize: "1.3rem", marginTop: "1.2rem" }}><b>{c.studentName}</b></p>
            <p className="muted">{c.courseTitle}</p>
            <p className="gold" style={{ margin: "0.6rem 0" }}>{TIER_LABEL[c.tier]} · {c.modulesCompleted} of {c.modulesTotal} modules</p>
            {c.issuedAt ? <p className="hint">Issued {dateTime(c.issuedAt)} · {c.code}</p> : null}
          </>
        )}
        <div style={{ marginTop: "1.4rem" }}><Link href="/" className="btn btn-sm">Exotic Dental Solutions</Link></div>
      </div>
    </div>
  );
}
