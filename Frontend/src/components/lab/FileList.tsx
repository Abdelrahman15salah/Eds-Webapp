"use client";

import { useState } from "react";
import { Box, Download, FileText, Lock, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { FILE_LABEL, VIEWABLE, fileSize, type LabFile } from "@/lib/lab";
import { caseFileUrl } from "@/lib/upload";
import Modal from "../Modal";
import ModelViewer from "./ModelViewer";
import { Alert } from "../ui";

// The files of a case, each with "view in 3D" (for 3D scans and designs), "download", and optionally "remove".
export default function FileList({ caseId, files, canRemove, onChanged, emptyText }: { caseId: string; files: LabFile[]; canRemove?: (f: LabFile) => boolean; onChanged?: () => void; emptyText?: string }) {
  const [viewing, setViewing] = useState<{ url: string; ext: string; name: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function link(f: LabFile) {
    setBusy(f.id);
    setError("");
    try {
      return await caseFileUrl(caseId, f.id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not open the file.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function view(f: LabFile) {
    const l = await link(f);
    if (l) setViewing({ url: l.url, ext: f.ext, name: f.originalName });
  }
  async function download(f: LabFile) {
    const l = await link(f);
    if (!l) return;
    const a = document.createElement("a");
    a.href = l.url;
    a.download = f.originalName;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  async function remove(f: LabFile) {
    if (!confirm(`Remove ${f.originalName}?`)) return;
    try {
      await api.del(`/lab/cases/${caseId}/files/${f.id}`);
      onChanged?.();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not remove the file.");
    }
  }

  if (!files.length) return <p className="hint">{emptyText ?? "No files yet."}</p>;
  return (
    <>
      {error ? <Alert>{error}</Alert> : null}
      <div className="files">
        {files.map((f) => (
          <div key={f.id} className="file" data-pending={!f.ready}>
            <span className="file-ic">{VIEWABLE.includes(f.ext) ? <Box size={18} /> : <FileText size={18} />}</span>
            <div className="file-main">
              <b title={f.originalName}>{f.originalName}</b>
              <small>
                {FILE_LABEL[f.category]} · {f.ext.toUpperCase()} · {fileSize(f.size)}
                {!f.ready ? " · not confirmed" : ""}
              </small>
            </div>
            <div className="row" style={{ gap: "0.4rem", flexWrap: "nowrap" }}>
              {f.locked ? (
                <span className="badge" title="Pay for the case to unlock this file">
                  <Lock size={11} style={{ marginRight: 4 }} /> Locked
                </span>
              ) : (
                <>
                  {VIEWABLE.includes(f.ext) && f.ready ? (
                    <button type="button" className="btn btn-sm" disabled={busy === f.id} onClick={() => view(f)}>
                      <Box size={14} /> 3D
                    </button>
                  ) : null}
                  {f.ready ? (
                    <button type="button" className="btn btn-sm" disabled={busy === f.id} onClick={() => download(f)} aria-label={`Download ${f.originalName}`}>
                      <Download size={14} />
                    </button>
                  ) : null}
                </>
              )}
              {canRemove?.(f) ? (
                <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(f)} aria-label={`Remove ${f.originalName}`}>
                  <Trash2 size={14} />
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      {viewing ? (
        <Modal title={viewing.name} onClose={() => setViewing(null)} wide>
          <ModelViewer url={viewing.url} ext={viewing.ext} height={560} />
        </Modal>
      ) : null}
    </>
  );
}
