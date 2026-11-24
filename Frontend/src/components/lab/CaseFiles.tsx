"use client";

import { useRef, useState } from "react";
import { UploadCloud } from "lucide-react";
import { addCaseFile, extOf } from "@/lib/upload";
import { fileSize, type Catalog, type LabFile } from "@/lib/lab";
import { ApiError } from "@/lib/api";
import FileList from "./FileList";
import { Alert } from "../ui";

const KINDS: { id: "scan" | "photo" | "xray"; title: string; help: string; required?: boolean }[] = [
  { id: "scan", title: "Scans", help: "Intraoral or lab scans, CBCT. Required.", required: true },
  { id: "photo", title: "Patient photos", help: "Optional. Shade, smile, retracted views." },
  { id: "xray", title: "X-rays", help: "Optional. Panoramic, periapical, CBCT slices." },
];

type Upload = { key: string; name: string; percent: number; error?: string };

// Dropzones for a case's scans, photos and X-rays, with upload progress and the list of what is already attached.
export default function CaseFiles({ caseId, files, catalog, onChanged, locked }: { caseId: string; files: LabFile[]; catalog: Catalog; onChanged: () => void; locked?: boolean }) {
  const [uploads, setUploads] = useState<Record<string, Upload[]>>({});
  const [error, setError] = useState("");
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const seq = useRef(0);
  const mine = files.filter((f) => ["scan", "photo", "xray"].includes(f.category));

  async function send(kind: string, list: FileList | File[]) {
    setError("");
    const rule = catalog.fileRules[kind];
    for (const file of Array.from(list)) {
      seq.current += 1;
      const key = `${file.name}-${seq.current}`;
      const bad = !rule.extensions.includes(extOf(file.name)) ? `${file.name}: this kind of file cannot be .${extOf(file.name) || "?"}. Allowed: ${rule.extensions.join(", ")}.` : file.size > rule.maxBytes ? `${file.name} is larger than ${fileSize(rule.maxBytes)}.` : "";
      if (bad) {
        setError(bad);
        continue;
      }
      const set = (patch: Partial<Upload>) => setUploads((u) => ({ ...u, [kind]: (u[kind] ?? []).map((x) => (x.key === key ? { ...x, ...patch } : x)) }));
      setUploads((u) => ({ ...u, [kind]: [...(u[kind] ?? []), { key, name: file.name, percent: 0 }] }));
      try {
        await addCaseFile(caseId, kind, file, (percent) => set({ percent }));
        setUploads((u) => ({ ...u, [kind]: (u[kind] ?? []).filter((x) => x.key !== key) }));
        onChanged();
      } catch (e) {
        set({ error: e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Upload failed." });
      }
    }
  }

  return (
    <div className="stack">
      {error ? <Alert>{error}</Alert> : null}
      {KINDS.map((k) => {
        const rule = catalog.fileRules[k.id];
        const here = mine.filter((f) => f.category === k.id);
        return (
          <section key={k.id} className="card">
            <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.9rem" }}>
              <h3>
                {k.title} {k.required ? <span className="badge badge-purple">Required</span> : null}
              </h3>
              <small className="hint">{rule.extensions.join(", ").toUpperCase()} · up to {fileSize(rule.maxBytes)} each</small>
            </div>
            {!locked ? (
              <div
                className="drop"
                role="button"
                tabIndex={0}
                onClick={() => inputs.current[k.id]?.click()}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputs.current[k.id]?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  send(k.id, e.dataTransfer.files);
                }}
              >
                <UploadCloud size={26} />
                <b>Drop files here or click to choose</b>
                <small>{k.help}</small>
                <input
                  ref={(el) => {
                    inputs.current[k.id] = el;
                  }}
                  type="file"
                  multiple
                  hidden
                  accept={rule.extensions.map((x) => `.${x}`).join(",")}
                  onChange={(e) => {
                    if (e.target.files) send(k.id, e.target.files);
                    e.target.value = "";
                  }}
                />
              </div>
            ) : null}
            {(uploads[k.id] ?? []).map((u) => (
              <div key={u.key} className="upload">
                <span>{u.name}</span>
                {u.error ? (
                  <small style={{ color: "var(--danger)" }}>{u.error}</small>
                ) : (
                  <div className="bar" aria-label={`${u.percent}%`}>
                    <i style={{ width: `${u.percent}%` }} />
                  </div>
                )}
              </div>
            ))}
            <div style={{ marginTop: here.length || uploads[k.id]?.length ? "1rem" : 0 }}>
              {here.length ? <FileList caseId={caseId} files={here} onChanged={onChanged} canRemove={() => !locked} /> : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}
