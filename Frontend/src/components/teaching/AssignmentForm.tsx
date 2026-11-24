"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { localToIso } from "@/lib/teaching";
import { Alert } from "../ui";
import Modal from "../Modal";

type Q = { text: string; options: string[]; correctIndex: number; explanation: string };
export type FullAssignment = {
  id: string;
  title: string;
  description: string;
  type: "mcq" | "file";
  passMark: number;
  maxAttempts: number;
  isRequired: boolean;
  dueAt: string | null;
  questions?: { text: string; options: string[]; correctIndex: number; explanation?: string }[];
};

const blankQ = (): Q => ({ text: "", options: ["", ""], correctIndex: 0, explanation: "" });
// "2026-12-01T18:30" in the viewer's own time, which is what a datetime-local box wants
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

// One form for creating and for editing an assignment (a modal). Questions can only change before the first student submits;
// the server enforces that and says so if it is too late.
export default function AssignmentForm({ moduleId, assignment, onClose, onSaved }: { moduleId: string; assignment?: FullAssignment; onClose: () => void; onSaved: () => void }) {
  const editing = Boolean(assignment);
  const [type, setType] = useState<"mcq" | "file">(assignment?.type ?? "mcq");
  const [f, setF] = useState({ title: assignment?.title ?? "", description: assignment?.description ?? "", passMark: String(assignment?.passMark ?? 60), maxAttempts: String(assignment?.maxAttempts ?? 3), dueAt: toLocalInput(assignment?.dueAt ?? null) });
  const [required, setRequired] = useState(assignment?.isRequired ?? true);
  const [publish, setPublish] = useState(true);
  const original: Q[] = (assignment?.questions ?? []).map((q) => ({ text: q.text, options: [...q.options], correctIndex: q.correctIndex, explanation: q.explanation ?? "" }));
  const [qs, setQs] = useState<Q[]>(original.length ? original : [blankQ()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const setQ = (i: number, p: Partial<Q>) => setQs((x) => x.map((q, k) => (k === i ? { ...q, ...p } : q)));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const body: Record<string, unknown> = {
      title: f.title.trim(),
      description: f.description.trim(),
      passMark: Number(f.passMark),
      maxAttempts: Number(f.maxAttempts),
      isRequired: required,
    };
    if (type === "mcq") {
      for (const [i, q] of qs.entries()) {
        if (!q.text.trim() || q.options.some((o) => !o.trim())) return setError(`Question ${i + 1} needs its text and every option filled in.`);
      }
    }
    const cleaned = qs.map((q) => ({ text: q.text.trim(), options: q.options.map((o) => o.trim()), correctIndex: q.correctIndex, ...(q.explanation.trim() ? { explanation: q.explanation.trim() } : {}) }));
    setBusy(true);
    try {
      if (editing && assignment) {
        body.dueAt = f.dueAt ? localToIso(f.dueAt) : null;
        if (type === "mcq" && JSON.stringify(qs) !== JSON.stringify(original)) body.questions = cleaned;
        await api.patch(`/assignments/${assignment.id}`, body);
      } else {
        await api.post(`/modules/${moduleId}/assignments`, {
          ...body,
          type,
          status: publish ? "published" : "draft",
          ...(!f.description.trim() ? { description: undefined } : {}),
          ...(f.dueAt ? { dueAt: localToIso(f.dueAt) } : {}),
          ...(type === "mcq" ? { questions: cleaned } : {}),
        });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the assignment.");
      setBusy(false);
    }
  }

  return (
    <Modal title={editing ? "Edit assignment" : "New assignment"} onClose={onClose} wide>
      <form onSubmit={save} noValidate>
        {error ? <Alert>{error}</Alert> : null}
        {!editing ? (
          <div className="seg" role="group" aria-label="Assignment type" style={{ marginBottom: "1rem" }}>
            <button type="button" aria-pressed={type === "mcq"} onClick={() => setType("mcq")}>Quiz</button>
            <button type="button" aria-pressed={type === "file"} onClick={() => setType("file")}>Dental case work</button>
          </div>
        ) : null}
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
                  <h3>Question {i + 1}</h3>
                  {qs.length > 1 ? <button type="button" className="btn btn-sm btn-ghost" onClick={() => setQs((x) => x.filter((_, k) => k !== i))} aria-label={`Remove question ${i + 1}`}><Trash2 size={14} /></button> : null}
                </div>
                <input className="input" placeholder="Question text" aria-label={`Question ${i + 1} text`} value={q.text} onChange={(e) => setQ(i, { text: e.target.value })} />
                {q.options.map((o, oi) => (
                  <div key={oi} className="row" style={{ flexWrap: "nowrap" }}>
                    <input type="radio" name={`correct-${i}`} checked={q.correctIndex === oi} onChange={() => setQ(i, { correctIndex: oi })} aria-label={`Option ${oi + 1} of question ${i + 1} is correct`} style={{ accentColor: "var(--gold)" }} />
                    <input className="input" placeholder={`Option ${oi + 1}`} aria-label={`Question ${i + 1} option ${oi + 1}`} value={o} onChange={(e) => setQ(i, { options: q.options.map((x, k) => (k === oi ? e.target.value : x)) })} />
                    {q.options.length > 2 ? <button type="button" className="btn btn-sm btn-ghost" onClick={() => setQ(i, { options: q.options.filter((_, k) => k !== oi), correctIndex: q.correctIndex === oi ? 0 : q.correctIndex > oi ? q.correctIndex - 1 : q.correctIndex })} aria-label={`Remove option ${oi + 1} of question ${i + 1}`}><Trash2 size={14} /></button> : null}
                  </div>
                ))}
                <div className="row">
                  {q.options.length < 6 ? <button type="button" className="btn btn-sm" onClick={() => setQ(i, { options: [...q.options, ""] })}>Add option</button> : null}
                  <span className="hint">Select the circle of the correct answer.</span>
                </div>
                <input className="input" placeholder="Explanation shown after the quiz (optional)" aria-label={`Question ${i + 1} explanation`} value={q.explanation} onChange={(e) => setQ(i, { explanation: e.target.value })} />
              </div>
            ))}
            {qs.length < 100 ? <button type="button" className="btn btn-sm" style={{ justifySelf: "start" }} onClick={() => setQs((x) => [...x, blankQ()])}><Plus size={14} /> Add question</button> : null}
            {editing ? <p className="hint">Questions can only be changed before any student has handed in an attempt.</p> : null}
          </div>
        ) : !editing ? (
          <p className="hint" style={{ marginBottom: "1rem" }}>Students upload STL, PLY, OBJ, DICOM, ZIP, PDF or image files. After creating it, use Attach case file to give students the scan or model to work from.</p>
        ) : null}

        <label className="check" style={{ marginBottom: "0.6rem" }}><input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Required to complete the module</label>
        {!editing ? <label className="check" style={{ marginBottom: "1rem" }}><input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Publish right away (students are notified)</label> : <div style={{ height: "1rem" }} />}
        <button type="submit" className="btn btn-primary" disabled={busy || f.title.trim().length < 3}>{busy ? "Saving…" : editing ? "Save changes" : "Create"}</button>
      </form>
    </Modal>
  );
}
