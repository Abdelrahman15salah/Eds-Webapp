"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Paperclip, Trash2, Upload } from "lucide-react";
import { api, ApiError, dateTime } from "@/lib/api";
import type { Assignment, Standing, Submission } from "@/lib/academy";
import { mimeFor, putToStorage } from "@/lib/upload";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "@/components/ui";

const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function AssignmentPage() {
  const { id } = useParams<{ id: string }>();
  const a = useFetch<{ assignment: Assignment }>(`/assignments/${id}`);
  const subs = useFetch<{ submissions: Submission[]; standing: Standing }>(`/assignments/${id}/my-submissions`);
  const [answers, setAnswers] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [draft, setDraft] = useState<Submission | null>(null);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const input = useRef<HTMLInputElement>(null);

  const back = (
    <Link href="/app/academy/assignments" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> Assignments</Link>
  );
  if (a.loading || subs.loading) return <div className="center"><Spinner /></div>;
  if (a.error || !a.data || !subs.data) {
    return <div className="stack">{back}<Alert>{a.error instanceof ApiError && a.error.status === 404 ? "This assignment is not available to you." : "Could not load this assignment."}</Alert></div>;
  }

  const asg = a.data.assignment;
  const st = subs.data.standing;
  const history = subs.data.submissions;
  const open = history.find((s) => s.status === "draft") ?? null;
  const current = draft && draft.id === open?.id ? draft : open;
  const handed = history.find((s) => s.status === "submitted");
  const done = st.passed || st.attemptsLeft === 0;
  const lastReview = [...history].reverse().find((s) => s.review);
  const questions = asg.questions ?? [];

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setProblem("");
    try {
      await fn();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  const refresh = () => { subs.reload(); a.reload(); };

  const sendQuiz = () => run(async () => {
    await api.post(`/assignments/${id}/attempts`, { answers: questions.map((_, i) => answers[i] ?? -1) });
    setAnswers([]);
    refresh();
  });

  const startFiles = () => run(async () => {
    const d = await api.post<{ submission: Submission }>(`/assignments/${id}/submissions`);
    setDraft(d.submission);
    refresh();
  });

  const addFiles = (list: FileList | null) => {
    if (!list || !current) return;
    const sub = current;
    void run(async () => {
      for (const f of Array.from(list)) {
        const made = await api.post<{ file: { id: string }; upload: { method: string; url: string; headers: Record<string, string> } }>(`/submissions/${sub.id}/files`, { fileName: f.name, mimeType: mimeFor(f), size: f.size });
        await putToStorage({ ...made.upload, headers: { ...made.upload.headers, "Content-Type": mimeFor(f) } }, f, (p) => setProgress((x) => ({ ...x, [made.file.id]: p })));
        const d = await api.post<{ submission: Submission }>(`/submissions/${sub.id}/files/${made.file.id}/complete`);
        setDraft(d.submission);
      }
      refresh();
    });
    if (input.current) input.current.value = "";
  };

  const removeFile = (fileId: string) => current && run(async () => {
    const d = await api.del<{ submission: Submission }>(`/submissions/${current.id}/files/${fileId}`);
    setDraft(d.submission);
    refresh();
  });
  const submit = () => current && run(async () => { await api.post(`/submissions/${current.id}/submit`); setDraft(null); refresh(); });
  const reopen = () => handed && run(async () => { const d = await api.post<{ submission: Submission }>(`/submissions/${handed.id}/reopen`); setDraft(d.submission); refresh(); });
  const openAttachment = (fileId: string) => run(async () => {
    const d = await api.get<{ url: string }>(`/assignments/${id}/attachments/${fileId}/access`);
    window.open(d.url, "_blank", "noopener");
  });

  return (
    <div className="stack">
      <Link href={`/app/academy/learning/${asg.courseId}/${asg.moduleId}`} className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> Module</Link>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <p className="eyebrow">{asg.type === "mcq" ? "Quiz" : "Dental case work"}{asg.isRequired ? " · Required" : ""}</p>
        <h2 style={{ marginTop: "0.5rem" }}>{asg.title}</h2>
        {asg.description ? <p style={{ whiteSpace: "pre-wrap" }}>{asg.description}</p> : null}
        <p className="hint">Pass mark {asg.passMark}/100 · {asg.maxAttempts === 0 ? "unlimited attempts" : `${st.attemptsUsed} of ${asg.maxAttempts} attempts used`}{asg.dueAt ? ` · due ${dateTime(asg.dueAt)}` : ""}</p>
      </div>
      {problem ? <Alert>{problem}</Alert> : null}

      {st.passed ? <Alert kind="ok"><CheckCircle2 size={16} style={{ display: "inline", verticalAlign: "-3px" }} /> You passed with {st.bestScore}/100.</Alert> : null}
      {!st.passed && st.attemptsLeft === 0 ? <Alert>No attempts left. Your best score was {st.bestScore ?? 0}/100.</Alert> : null}

      {asg.attachments.length ? (
        <section className="card">
          <p className="eyebrow">Case files from your instructor</p>
          <div className="list" style={{ marginTop: "0.8rem" }}>
            {asg.attachments.map((f) => (
              <button key={f.id} type="button" className="mod" style={{ textAlign: "left", cursor: "pointer", color: "inherit" }} onClick={() => openAttachment(f.id)}>
                <span className="file-ic"><Paperclip size={16} /></span>
                <div className="mod-main"><b>{f.originalName}</b><small className="hint">{size(f.size)}</small></div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {asg.type === "mcq" && !done ? (
        <section className="stack" style={{ gap: "1rem" }}>
          {questions.map((q, qi) => (
            <div key={q.id} className="q">
              <h3>{qi + 1}. {q.text}</h3>
              {q.options.map((o, oi) => (
                <label key={oi} className="opt">
                  <input type="radio" name={q.id} checked={answers[qi] === oi} onChange={() => setAnswers((x) => { const n = [...x]; n[qi] = oi; return n; })} />
                  <span>{o}</span>
                </label>
              ))}
            </div>
          ))}
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { if (answers.filter((v) => v !== undefined && v >= 0).length < questions.length && !confirm("Some questions are unanswered. Hand in anyway?")) return; void sendQuiz(); }}>{busy ? "Grading…" : "Hand in"}</button>
            <span className="hint">You get your score straight away.</span>
          </div>
        </section>
      ) : null}

      {asg.type === "file" && !done ? (
        <section className="card card-gold">
          <p className="eyebrow">Your work</p>
          {handed ? (
            <div className="stack" style={{ marginTop: "0.8rem", gap: "0.8rem" }}>
              <Alert kind="info">Handed in{handed.submittedAt ? ` on ${dateTime(handed.submittedAt)}` : ""}{handed.late ? " (late)" : ""}. Your instructor will grade it.</Alert>
              <div className="list">{handed.files.map((f) => <div key={f.id} className="note" style={{ cursor: "default" }}><div><b>{f.originalName}</b><small>{size(f.size)}</small></div></div>)}</div>
              <button type="button" className="btn btn-sm" style={{ justifySelf: "start" }} disabled={busy} onClick={reopen}>Take it back to change it</button>
            </div>
          ) : !current ? (
            <div style={{ marginTop: "0.8rem" }}>
              <p className="hint" style={{ marginBottom: "0.8rem" }}>Start an attempt, add your files, then hand it in.</p>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={startFiles}>Start attempt {st.attemptsUsed + 1}</button>
            </div>
          ) : (
            <div className="stack" style={{ marginTop: "0.8rem", gap: "0.9rem" }}>
              <div className="list">
                {current.files.map((f) => (
                  <div key={f.id} className="mod">
                    <span className="file-ic"><Paperclip size={16} /></span>
                    <div className="mod-main"><b>{f.originalName}</b><small className="hint">{size(f.size)}{f.ready ? "" : busy ? ` · uploading ${progress[f.id] ?? 0}%` : " · not uploaded, remove it and add it again"}</small></div>
                    <div className="mod-side"><button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => removeFile(f.id)} aria-label={`Remove ${f.originalName}`}><Trash2 size={14} /></button></div>
                  </div>
                ))}
              </div>
              <input ref={input} type="file" multiple hidden onChange={(e) => addFiles(e.target.files)} />
              <div className="row">
                <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}><Upload size={15} /> {busy ? "Working…" : "Add files"}</button>
                <button type="button" className="btn btn-primary" disabled={busy || current.files.length === 0 || current.files.some((f) => !f.ready)} onClick={submit}>Hand in</button>
              </div>
              <p className="hint">Accepted: STL, PLY, OBJ, DICOM, ZIP, PDF and images.</p>
            </div>
          )}
        </section>
      ) : null}

      {lastReview?.review ? (
        <section className="stack" style={{ gap: "0.8rem" }}>
          <p className="eyebrow">Review of your last attempt</p>
          {lastReview.review.map((r, i) => {
            const q = questions.find((x) => x.id === r.questionId);
            return (
              <div key={r.questionId} className="q">
                <h3>{i + 1}. {q?.text}</h3>
                {q?.options.map((o, oi) => <div key={oi} className={`opt ${oi === r.correctIndex ? "right" : oi === r.yourAnswer ? "wrong" : ""}`}><span>{o}{oi === r.correctIndex ? " ✓" : oi === r.yourAnswer ? " (your answer)" : ""}</span></div>)}
                {r.explanation ? <p className="hint">{r.explanation}</p> : null}
              </div>
            );
          })}
        </section>
      ) : null}

      {history.length ? (
        <section>
          <p className="eyebrow" style={{ marginBottom: "0.7rem" }}>Your attempts</p>
          <div className="list">
            {history.map((s) => (
              <div key={s.id} className="mod">
                <div className="mod-main">
                  <b>Attempt {s.attemptNo}</b>
                  <small className="hint">{s.status === "graded" ? `Score ${s.score}/100 · ${s.passed ? "passed" : "not passed"}` : s.status === "submitted" ? "Waiting for grading" : "Draft"}{s.late ? " · late" : ""}</small>
                  {s.feedback ? <p className="hint" style={{ whiteSpace: "pre-wrap" }}>Instructor: {s.feedback}</p> : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
