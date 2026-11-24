"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Megaphone, Users } from "lucide-react";
import { api, ApiError, dateTime } from "@/lib/api";
import type { StudentRow } from "@/lib/teaching";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "../ui";

type Announcement = { id: string; title: string; body: string; moduleId: string | null; author: { name?: string }; createdAt: string };

// Students of the module (with a way to confirm completion by hand) and announcements to them.
export default function PeopleTab({ moduleId, courseId }: { moduleId: string; courseId: string }) {
  const students = useFetch<{ students: StudentRow[] }>(`/modules/${moduleId}/students`);
  const news = useFetch<{ announcements: Announcement[] }>(`/courses/${courseId}/announcements`);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [onlyThis, setOnlyThis] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const run = async (fn: () => Promise<unknown>, after: () => void) => {
    setBusy(true);
    setProblem("");
    try {
      await fn();
      after();
    } catch (e) {
      setProblem(e instanceof ApiError || e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const post = () => run(() => api.post(`/courses/${courseId}/announcements`, { title: title.trim(), body: body.trim(), ...(onlyThis ? { moduleId } : {}) }), () => { setTitle(""); setBody(""); news.reload(); });
  const mark = (id: string, done: boolean) => run(() => (done ? api.del(`/modules/${moduleId}/completions/${id}`) : api.post(`/modules/${moduleId}/completions`, { userId: id })), students.reload);

  return (
    <div className="stack">
      {problem ? <Alert>{problem}</Alert> : null}

      <section className="stack" style={{ gap: "0.8rem" }}>
        <p className="eyebrow"><Users size={12} style={{ display: "inline", marginRight: 6 }} />Students</p>
        {students.loading ? <div className="center"><Spinner /></div> : !students.data?.students.length ? (
          <p className="hint">Nobody owns this module yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Student</th><th>Required passed</th><th>Status</th><th /></tr></thead>
              <tbody>
                {students.data.students.map((s) => (
                  <tr key={s.student.id}>
                    <td><Link href={`/app/academy/students/${s.student.id}`} style={{ textDecoration: "underline" }}><b>{s.student.name}</b></Link><br /><small className="hint">{s.student.email}</small></td>
                    <td>{s.required ? `${s.passed} of ${s.required}` : "No required work"}</td>
                    <td>{s.completed ? <span className="badge" style={{ color: "var(--success)", borderColor: "var(--success)" }}><CheckCircle2 size={12} style={{ marginRight: 4 }} />{s.markedComplete ? "Marked complete" : "Completed"}</span> : <span className="badge">In progress</span>}</td>
                    <td style={{ textAlign: "right" }}>
                      {s.markedComplete ? <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => mark(s.student.id, true)}>Undo</button> : !s.completed ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => mark(s.student.id, false)}>Mark complete</button> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <p className="eyebrow"><Megaphone size={12} style={{ display: "inline", marginRight: 6 }} />Announcement</p>
        <label className="field" style={{ marginTop: "1rem" }}><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} /></label>
        <label className="field"><span>Message</span><textarea className="input" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} /></label>
        <label className="check" style={{ marginBottom: "1rem" }}><input type="checkbox" checked={onlyThis} onChange={(e) => setOnlyThis(e.target.checked)} /> Only students of this module (otherwise the whole course)</label>
        <button type="button" className="btn btn-primary" disabled={busy || title.trim().length < 3 || !body.trim()} onClick={post}>Send announcement</button>
        {news.data?.announcements.length ? (
          <div className="list" style={{ marginTop: "1.4rem" }}>
            {news.data.announcements.slice(0, 5).map((a) => (
              <div key={a.id} className="note" style={{ cursor: "default" }}><span className="pip" /><div><b>{a.title}</b><p style={{ whiteSpace: "pre-wrap" }}>{a.body}</p><small>{a.author.name ? `${a.author.name} · ` : ""}{dateTime(a.createdAt)}{a.moduleId ? " · this module" : " · whole course"}</small></div></div>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
