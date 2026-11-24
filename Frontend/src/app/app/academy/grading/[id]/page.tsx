"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Download, Paperclip } from "lucide-react";
import { api, ApiError, dateTime } from "@/lib/api";
import type { Assignment, Submission } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "@/components/ui";

type Detail = Submission & { student?: { id: string; name: string; email: string } };
const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function GradeSubmissionPage() {
  const { id } = useParams<{ id: string }>();
  const sub = useFetch<{ submission: Detail }>(`/submissions/${id}`);
  const s = sub.data?.submission;
  const asg = useFetch<{ assignment: Assignment }>(s ? `/assignments/${s.assignmentId}` : null).data?.assignment;
  const [score, setScore] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [saved, setSaved] = useState(false);

  const back = <Link href="/app/academy/grading" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> Grading</Link>;
  if (sub.loading) return <div className="center"><Spinner /></div>;
  if (sub.error || !s) return <div className="stack">{back}<Alert>{sub.error instanceof ApiError && sub.error.status === 404 ? "We could not find this submission." : "Could not load this submission."}</Alert></div>;

  const scoreVal = score ?? (s.score !== null ? String(s.score) : "");
  const feedbackVal = feedback ?? s.feedback ?? "";
  const num = Number(scoreVal);
  const valid = scoreVal.trim() !== "" && Number.isFinite(num) && num >= 0 && num <= 100 && Math.round(num * 2) === num * 2;

  const open = async (fileId: string) => {
    try {
      const d = await api.get<{ url: string }>(`/submissions/${s.id}/files/${fileId}/access`);
      window.open(d.url, "_blank", "noopener");
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "Could not open the file.");
    }
  };

  const grade = async () => {
    setBusy(true);
    setProblem("");
    setSaved(false);
    try {
      await api.post(`/submissions/${s.id}/grade`, { score: num, ...(feedbackVal.trim() ? { feedback: feedbackVal.trim() } : {}) });
      setSaved(true);
      setScore(null);
      setFeedback(null);
      sub.reload();
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "Could not save the grade.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      {back}
      <div className="page-head" style={{ marginBottom: 0 }}>
        <p className="eyebrow">Attempt {s.attemptNo}</p>
        <h2 style={{ marginTop: "0.5rem" }}>{asg?.title ?? "Submission"}</h2>
        <p>{s.student ? <><Link href={`/app/academy/students/${s.student.id}`} style={{ textDecoration: "underline" }}>{s.student.name}</Link> ({s.student.email})</> : null}{s.submittedAt ? ` · handed in ${dateTime(s.submittedAt)}` : ""}{s.late ? " · late" : ""}</p>
      </div>
      {problem ? <Alert>{problem}</Alert> : null}
      {saved ? <Alert kind="ok"><CheckCircle2 size={16} style={{ display: "inline", verticalAlign: "-3px" }} /> Grade saved and the student was told.</Alert> : null}

      <div className="detail">
        <section className="card">
          <p className="eyebrow">Student&apos;s files</p>
          {asg?.description ? <p className="hint" style={{ margin: "0.7rem 0", whiteSpace: "pre-wrap" }}>Task: {asg.description}</p> : null}
          <div className="list" style={{ marginTop: "0.9rem" }}>
            {s.files.length === 0 ? <p className="hint">No files.</p> : s.files.map((f) => (
              <button key={f.id} type="button" className="mod" style={{ textAlign: "left", cursor: "pointer", color: "inherit" }} onClick={() => open(f.id)}>
                <span className="file-ic"><Paperclip size={16} /></span>
                <div className="mod-main"><b>{f.originalName}</b><small className="hint">{size(f.size)}</small></div>
                <div className="mod-side"><Download size={15} /></div>
              </button>
            ))}
          </div>
        </section>

        <section className="card card-gold">
          <p className="eyebrow">{s.status === "graded" ? "Grade (you can change it)" : "Grade"}</p>
          <label className="field" style={{ marginTop: "1rem" }}>
            <span>Score out of 100{asg ? ` · pass mark ${asg.passMark}` : ""}</span>
            <input className="input" inputMode="decimal" value={scoreVal} onChange={(e) => setScore(e.target.value)} aria-invalid={scoreVal !== "" && !valid ? true : undefined} />
            <small className="hint">Steps of 0.5.</small>
          </label>
          <label className="field"><span>Feedback (optional)</span><textarea className="input" value={feedbackVal} onChange={(e) => setFeedback(e.target.value)} maxLength={3000} /></label>
          <button type="button" className="btn btn-primary btn-block" disabled={busy || !valid || s.status === "draft"} onClick={grade}>{busy ? "Saving…" : s.status === "graded" ? "Update grade" : "Save grade"}</button>
          {s.status === "graded" ? <p className="hint" style={{ marginTop: "0.8rem" }}>Currently {s.score}/100 · {s.passed ? "passed" : "not passed"}.</p> : null}
        </section>
      </div>
    </div>
  );
}
