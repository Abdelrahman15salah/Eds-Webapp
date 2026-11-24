"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ClipboardList, Plus, Trash2 } from "lucide-react";
import { api, ApiError, dateTime } from "@/lib/api";
import { mimeFor, putToStorage } from "@/lib/upload";
import { localToIso, type ManagedAssignment } from "@/lib/teaching";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "../ui";

type Q = { text: string; options: string[]; correctIndex: number; explanation: string };
const blankQ = (): Q => ({ text: "", options: ["", ""], correctIndex: 0, explanation: "" });

export default function AssignmentsTab({ moduleId }: { moduleId: string }) {
  const { data, loading, reload } = useFetch<{ assignments: ManagedAssignment[] }>(`/modules/${moduleId}/assignments`);
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<"mcq" | "file">("mcq");
  const [f, setF] = useState({ title: "", description: "", passMark: "60", maxAttempts: "3", dueAt: "" });
  const [required, setRequired] = useState(true);
  const [publish, setPublish] = useState(true);
  const [qs, setQs] = useState<Q[]>([blankQ()]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const [attachTo, setAttachTo] = useState("");
  const attach = (list: FileList | null) => {
    const file = list?.[0];
    if (!file || !attachTo) return;
    const id = attachTo;
    void run(async () => {
      const made = await api.post<{ file: { id: string }; upload: { method: string; url: string; headers: Record<string, string> } }>(`/assignments/${id}/attachments`, { fileName: file.name, mimeType: mimeFor(file), size: file.size });
      await putToStorage({ ...made.upload, headers: { ...made.upload.headers, "Content-Type": mimeFor(file) } }, file);
      await api.post(`/assignments/${id}/attachments/${made.file.id}/complete`);
    });
    if (picker.current) picker.current.value = "";
  };
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const setQ = (i: number, p: Partial<Q>) => setQs((x) => x.map((q, k) => (k === i ? { ...q, ...p } : q)));

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setProblem("");
    try {
      await fn();
      reload();
    } catch (e) {
      setProblem(e instanceof ApiError || e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const create = () => run(async () => {
    const body: Record<string, unknown> = {
      title: f.title.trim(),
      type,
      passMark: Number(f.passMark),
      maxAttempts: Number(f.maxAttempts),
      isRequired: required,
      status: publish ? "published" : "draft",
      ...(f.description.trim() ? { description: f.description.trim() } : {}),
      ...(f.dueAt ? { dueAt: localToIso(f.dueAt) } : {}),
    };
    if (type === "mcq") {
      for (const [i, q] of qs.entries()) {
        if (!q.text.trim() || q.options.some((o) => !o.trim())) throw new Error(`Question ${i + 1} needs its text and every option filled in.`);
      }
      body.questions = qs.map((q) => ({ text: q.text.trim(), options: q.options.map((o) => o.trim()), correctIndex: q.correctIndex, ...(q.explanation.trim() ? { explanation: q.explanation.trim() } : {}) }));
    }
    await api.post(`/modules/${moduleId}/assignments`, body);
    setAdding(false);
    setF({ title: "", description: "", passMark: "60", maxAttempts: "3", dueAt: "" });
    setQs([blankQ()]);
  });

  return (
    <div className="stack" style={{ gap: "1rem" }}>
      <input ref={picker} type="file" hidden onChange={(e) => attach(e.target.files)} />
      <div className="row" style={{ justifyContent: "space-between" }}>
        <p className="hint">Quizzes are graded instantly. Dental case work is graded by you from the <Link href="/app/academy/grading" style={{ textDecoration: "underline" }}>grading queue</Link>.</p>
        {!adding ? <button type="button" className="btn btn-sm btn-primary" onClick={() => setAdding(true)}><Plus size={14} /> New assignment</button> : null}
      </div>
      {problem ? <Alert>{problem}</Alert> : null}

      {adding ? (
        <section className="card card-gold">
          <p className="eyebrow">New assignment</p>
          <div className="seg" role="group" aria-label="Assignment type" style={{ margin: "1rem 0" }}>
            <button type="button" aria-pressed={type === "mcq"} onClick={() => setType("mcq")}>Quiz</button>
            <button type="button" aria-pressed={type === "file"} onClick={() => setType("file")}>Dental case work</button>
          </div>
          <label className="field"><span>Title</span><input className="input" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={150} /></label>
          <label className="field"><span>Instructions (optional)</span><textarea className="input" value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} /></label>
          <div className="grid grid-3">
            <label className="field"><span>Pass mark /100</span><input className="input" inputMode="numeric" value={f.passMark} onChange={(e) => set("passMark", e.target.value)} /></label>
            <label className="field"><span>Attempts (1–10)</span><input className="input" inputMode="numeric" value={f.maxAttempts} onChange={(e) => set("maxAttempts", e.target.value)} /></label>
            <label className="field"><span>Due (optional)</span><input className="input" type="datetime-local" value={f.dueAt} onChange={(e) => set("dueAt", e.target.value)} /></label>
          </div>

          {type === "mcq" ? (
            <div className="stack" style={{ gap: "1rem", marginBottom: "1rem" }}>
              {qs.map((q, i) => (
                <div key={i} className="q">
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <h4>Question {i + 1}</h4>
                    {qs.length > 1 ? <button type="button" className="btn btn-sm btn-ghost" onClick={() => setQs((x) => x.filter((_, k) => k !== i))} aria-label={`Remove question ${i + 1}`}><Trash2 size={14} /></button> : null}
                  </div>
                  <input className="input" placeholder="Question text" value={q.text} onChange={(e) => setQ(i, { text: e.target.value })} />
                  {q.options.map((o, oi) => (
                    <div key={oi} className="row" style={{ flexWrap: "nowrap" }}>
                      <input type="radio" name={`correct-${i}`} checked={q.correctIndex === oi} onChange={() => setQ(i, { correctIndex: oi })} aria-label={`Option ${oi + 1} is correct`} style={{ accentColor: "var(--gold)" }} />
                      <input className="input" placeholder={`Option ${oi + 1}`} value={o} onChange={(e) => setQ(i, { options: q.options.map((x, k) => (k === oi ? e.target.value : x)) })} />
                      {q.options.length > 2 ? <button type="button" className="btn btn-sm btn-ghost" onClick={() => setQ(i, { options: q.options.filter((_, k) => k !== oi), correctIndex: q.correctIndex >= oi && q.correctIndex > 0 ? q.correctIndex - 1 : q.correctIndex })} aria-label="Remove option"><Trash2 size={14} /></button> : null}
                    </div>
                  ))}
                  <div className="row">
                    {q.options.length < 6 ? <button type="button" className="btn btn-sm" onClick={() => setQ(i, { options: [...q.options, ""] })}>Add option</button> : null}
                    <span className="hint">Select the circle of the correct answer.</span>
                  </div>
                  <input className="input" placeholder="Explanation shown after the quiz (optional)" value={q.explanation} onChange={(e) => setQ(i, { explanation: e.target.value })} />
                </div>
              ))}
              {qs.length < 100 ? <button type="button" className="btn btn-sm" style={{ justifySelf: "start" }} onClick={() => setQs((x) => [...x, blankQ()])}><Plus size={14} /> Add question</button> : null}
            </div>
          ) : (
            <p className="hint" style={{ marginBottom: "1rem" }}>Students upload STL, PLY, OBJ, DICOM, ZIP, PDF or image files. After creating it, use Attach case file to give students the scan or model to work from.</p>
          )}

          <label className="check" style={{ marginBottom: "0.6rem" }}><input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Required to complete the module</label>
          <label className="check" style={{ marginBottom: "1rem" }}><input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Publish right away (students are notified)</label>
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={create}>{busy ? "Saving…" : "Create"}</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </section>
      ) : null}

      {loading ? <div className="center"><Spinner /></div> : !data?.assignments.length ? (
        <div className="empty"><span className="ic"><ClipboardList size={28} /></span><h3>No assignments</h3><p>Create a quiz or a dental case task for this module.</p></div>
      ) : (
        <div className="list">
          {data.assignments.map((a) => (
            <div key={a.id} className="mod" style={a.status === "archived" ? { opacity: 0.55 } : undefined}>
              <span className="file-ic"><ClipboardList size={18} /></span>
              <div className="mod-main">
                <b>{a.title}{a.isRequired ? <span className="badge badge-purple" style={{ marginLeft: 8 }}>Required</span> : null}</b>
                <small className="hint">{a.type === "mcq" ? `Quiz · ${a.questionCount ?? 0} questions` : "Dental case work"} · pass mark {a.passMark} · {a.maxAttempts} attempts{a.dueAt ? ` · due ${dateTime(a.dueAt)}` : ""}</small>
              </div>
              <div className="mod-side">
                <span className="badge">{a.status}</span>
                {a.type === "file" && a.status !== "archived" ? <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => { setAttachTo(a.id); picker.current?.click(); }}>Attach case file</button> : null}
                {a.status !== "archived" ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => run(() => api.patch(`/assignments/${a.id}`, { status: a.status === "published" ? "draft" : "published" }))}>{a.status === "published" ? "Unpublish" : "Publish"}</button> : null}
                <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => run(() => api.post(`/assignments/${a.id}/${a.status === "archived" ? "restore" : "archive"}`))}>{a.status === "archived" ? "Restore" : "Remove"}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
