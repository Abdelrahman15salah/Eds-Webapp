"use client";

import { useState } from "react";
import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { dateTime } from "@/lib/api";
import type { WaitingSubmission } from "@/lib/teaching";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";

export default function GradingQueue() {
  const [status, setStatus] = useState<"submitted" | "graded">("submitted");
  const { data, loading, error } = useFetch<{ submissions: WaitingSubmission[] }>(`/submissions?status=${status}&limit=100`);
  const list = data?.submissions ?? [];
  return (
    <div className="stack">
      <PageHead eyebrow="Teaching" title="Grading">Dental case work handed in by students, oldest first. Quizzes are graded automatically.</PageHead>
      <div className="seg" role="group" aria-label="Which work">
        <button type="button" aria-pressed={status === "submitted"} onClick={() => setStatus("submitted")}>Waiting for grade</button>
        <button type="button" aria-pressed={status === "graded"} onClick={() => setStatus("graded")}>Already graded</button>
      </div>
      {error ? <Alert>Could not load the grading queue.</Alert> : null}
      {loading ? <div className="center"><Spinner /></div> : list.length === 0 ? (
        <div className="empty"><span className="ic"><ClipboardCheck size={28} /></span><h3>{status === "submitted" ? "Nothing to grade" : "Nothing graded yet"}</h3><p>{status === "submitted" ? "New hand-ins from your students appear here." : "Work you grade is listed here so you can change a grade later."}</p></div>
      ) : (
        <div className="list">
          {list.map((s) => (
            <Link key={s.id} href={`/app/academy/grading/${s.id}`} className="mod" style={{ color: "inherit" }}>
              <span className="file-ic"><ClipboardCheck size={18} /></span>
              <div className="mod-main">
                <b>{s.student.name} · {s.assignment.title}</b>
                <small className="hint">{s.module.title} · attempt {s.attemptNo} · {s.files.length} file{s.files.length === 1 ? "" : "s"}{s.submittedAt ? ` · handed in ${dateTime(s.submittedAt)}` : ""}{s.late ? " · late" : ""}</small>
              </div>
              <div className="mod-side">{s.status === "graded" ? <span className="badge">{s.score}/100</span> : <span className="btn btn-sm btn-primary">Grade</span>}</div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
