"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ClipboardList, Pencil, Plus } from "lucide-react";
import { api, ApiError, dateTime } from "@/lib/api";
import { mimeFor, putToStorage } from "@/lib/upload";
import type { ManagedAssignment } from "@/lib/teaching";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "../ui";
import AssignmentForm, { type FullAssignment } from "./AssignmentForm";

export default function AssignmentsTab({ moduleId }: { moduleId: string }) {
  const { data, loading, reload } = useFetch<{ assignments: ManagedAssignment[] }>(`/modules/${moduleId}/assignments`);
  const [form, setForm] = useState<"new" | FullAssignment | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const [attachTo, setAttachTo] = useState("");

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

  // The list only has summaries; the edit form needs the full assignment including the answer key.
  const edit = (id: string) => run(async () => {
    const d = await api.get<{ assignment: FullAssignment }>(`/assignments/${id}`);
    setForm(d.assignment);
  });

  return (
    <div className="stack" style={{ gap: "1rem" }}>
      <input ref={picker} type="file" hidden onChange={(e) => attach(e.target.files)} aria-label="Choose a case file to attach" />
      <div className="row" style={{ justifyContent: "space-between" }}>
        <p className="hint">Quizzes are graded instantly. Dental case work is graded by you from the <Link href="/app/academy/grading" style={{ textDecoration: "underline" }}>grading queue</Link>.</p>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => setForm("new")}><Plus size={14} /> New assignment</button>
      </div>
      {problem ? <Alert>{problem}</Alert> : null}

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
                {a.status !== "archived" ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => edit(a.id)}><Pencil size={13} /> Edit</button> : null}
                {a.type === "file" && a.status !== "archived" ? <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => { setAttachTo(a.id); picker.current?.click(); }}>Attach case file</button> : null}
                {a.status !== "archived" ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => run(() => api.patch(`/assignments/${a.id}`, { status: a.status === "published" ? "draft" : "published" }))}>{a.status === "published" ? "Unpublish" : "Publish"}</button> : null}
                <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => run(() => api.post(`/assignments/${a.id}/${a.status === "archived" ? "restore" : "archive"}`))}>{a.status === "archived" ? "Restore" : "Remove"}</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {form ? <AssignmentForm moduleId={moduleId} assignment={form === "new" ? undefined : form} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} /> : null}
    </div>
  );
}
