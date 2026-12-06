"use client";

import { useRef, useState } from "react";
import { FileText, Image as ImageIcon, Plus, Video } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { addMaterial, addVideo, finishVideo, isVideo, MATERIAL_ACCEPT, type ManagedMaterial } from "@/lib/teaching";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "../ui";

const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function MaterialsTab({ moduleId }: { moduleId: string }) {
  const { data, loading, reload } = useFetch<{ materials: ManagedMaterial[] }>(`/modules/${moduleId}/materials`);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [allowDownload, setAllowDownload] = useState(false);
  const [publish, setPublish] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [percent, setPercent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const picker = useRef<HTMLInputElement>(null);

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
    if (!file) throw new Error("Choose a file first.");
    const meta = { title: title.trim() || file.name, description: description.trim(), publish, file };
    if (isVideo(file)) await addVideo(moduleId, { ...meta, allowDownload }, setPercent);
    else await addMaterial(moduleId, { ...meta, allowDownload }, setPercent);
    setAdding(false);
    setTitle("");
    setDescription("");
    setFile(null);
    setPercent(0);
  });

  const patch = (id: string, body: object) => run(() => api.patch(`/materials/${id}`, body));

  return (
    <div className="stack" style={{ gap: "1rem" }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <p className="hint">Students only see published materials that finished uploading. Every material is view-only by default. Students see a faint personal mark while viewing, and downloads you allow are stamped with it too (videos and Office files cannot be stamped).</p>
        {!adding ? <button type="button" className="btn btn-sm btn-primary" onClick={() => setAdding(true)}><Plus size={14} /> Add material</button> : null}
      </div>
      {problem ? <Alert>{problem}</Alert> : null}

      {adding ? (
        <section className="card card-gold">
          <p className="eyebrow">New material</p>
          <div style={{ marginTop: "1rem" }}>
            <input ref={picker} type="file" accept={MATERIAL_ACCEPT} hidden onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, "")); }} />
            <button type="button" className="btn" onClick={() => picker.current?.click()}>{file ? `${file.name} (${size(file.size)})` : "Choose a file"}</button>
            <p className="hint" style={{ marginTop: "0.5rem" }}>PDF, images, Office files and videos (MP4, MOV, WEBM, up to 500 MB). Videos upload in pieces and can take a few minutes to process.</p>
          </div>
          <label className="field" style={{ marginTop: "1rem" }}><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} /></label>
          <label className="field"><span>Description (optional)</span><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} /></label>
          <div className="field"><span>Student access</span>
            <div className="row" role="radiogroup" aria-label="Student access">
              <label className="check"><input type="radio" name="access" checked={!allowDownload} onChange={() => setAllowDownload(false)} /> View only (recommended)</label>
              <label className="check"><input type="radio" name="access" checked={allowDownload} onChange={() => setAllowDownload(true)} /> Allow download</label>
            </div>
          </div>
          <label className="check" style={{ marginBottom: "1rem" }}><input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Publish right away</label>
          {busy && percent > 0 ? <div className="bar" style={{ marginBottom: "1rem" }}><i style={{ width: `${percent}%` }} /></div> : null}
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy || !file} onClick={create}>{busy ? "Uploading…" : "Upload"}</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </section>
      ) : null}

      {loading ? <div className="center"><Spinner /></div> : !data?.materials.length ? (
        <div className="empty"><span className="ic"><FileText size={28} /></span><h3>No materials yet</h3><p>Add the first document or image for this module.</p></div>
      ) : (
        <div className="list">
          {data.materials.map((m) => {
            const Icon = m.kind === "video" ? Video : m.kind === "image" ? ImageIcon : FileText;
            const archived = m.status === "archived";
            return (
              <div key={m.id} className="mod" style={archived ? { opacity: 0.55 } : undefined}>
                <span className="file-ic"><Icon size={18} /></span>
                <div className="mod-main">
                  <b>{m.title}</b>
                  <small className="hint">
                    {m.file ? `${m.file.originalName} · ${size(m.file.size)}` : "Video"}
                    {m.view ? ` · ${m.view.status === "ready" ? `${m.view.pageCount} pages ready` : `pages ${m.view.status}`}` : ""}
                    {m.allowDownload ? " · downloadable" : ""}
                  </small>
                </div>
                <div className="mod-side">
                  {m.kind === "video" && m.uploadStatus !== "ready" ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => run(async () => { if (!(await finishVideo(m.id))) throw new Error("The video is still being processed. Try again in a minute."); })}>Check again</button> : null}
                  <span className="badge" style={m.status === "published" && m.uploadStatus === "ready" ? { color: "var(--success)", borderColor: "var(--success)" } : undefined}>{m.uploadStatus !== "ready" ? m.uploadStatus : m.status}</span>
                  {!archived && m.uploadStatus === "ready" ? (
                    <button type="button" className="btn btn-sm" disabled={busy} onClick={() => patch(m.id, { status: m.status === "published" ? "draft" : "published" })}>{m.status === "published" ? "Unpublish" : "Publish"}</button>
                  ) : null}
                  {!archived ? (
                    <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => patch(m.id, { allowDownload: !m.allowDownload })}>{m.allowDownload ? "Make view-only" : "Allow download"}</button>
                  ) : null}
                  <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => run(() => api.post(`/materials/${m.id}/${archived ? "restore" : "archive"}`))}>{archived ? "Restore" : "Remove"}</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
