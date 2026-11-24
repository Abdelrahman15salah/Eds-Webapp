"use client";

import { useState } from "react";
import { Check, MessageSquareWarning } from "lucide-react";
import { api, ApiError, dateTime } from "@/lib/api";
import { FILE_LABEL, VIEWABLE, type LabCase } from "@/lib/lab";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "../ui";
import ModelViewer from "./ModelViewer";
import FileList from "./FileList";

// Where the customer looks at the design in 3D, then approves it or asks for changes.
export default function DesignReview({ c, reload }: { c: LabCase; reload: () => void }) {
  const designs = c.files.filter((f) => ["preview", "final"].includes(f.category) && f.ready);
  const viewable = designs.filter((f) => VIEWABLE.includes(f.ext) && !f.locked);
  const [picked, setPicked] = useState<string | null>(null);
  const current = viewable.find((f) => f.id === picked) ?? viewable[0];
  const link = useFetch<{ url: string }>(current ? `/lab/cases/${c.id}/files/${current.id}/access` : null);
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const waiting = c.status === "design_ready";
  const needsApproval = waiting && c.designApproval.status === "pending";

  async function act(path: string, body?: unknown) {
    setBusy(true);
    setError("");
    try {
      await api.post(path, body);
      setAsking(false);
      setNote("");
      reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!designs.length && !c.revisions.length) return null;

  return (
    <section className="card" aria-label="Design">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: "1rem" }}>
        <h3>{needsApproval ? "Review your design" : "Design"}</h3>
        {c.designApproval.status === "approved" ? <span className="badge"><Check size={12} style={{ marginRight: 4 }} /> You approved this design</span> : null}
      </div>

      {needsApproval ? <Alert kind="info">Your design is ready. Look at it from every side, then approve it or ask for changes.</Alert> : null}
      {c.status === "revision_requested" ? <Alert kind="info">You asked for changes. The designer is working on them and will send a new version.</Alert> : null}
      {error ? <Alert>{error}</Alert> : null}

      {current ? (
        <div className="stack" style={{ gap: "0.8rem" }}>
          {viewable.length > 1 ? (
            <div className="seg" role="group" aria-label="Design files">
              {viewable.map((f) => (
                <button key={f.id} type="button" aria-pressed={f.id === current.id} onClick={() => setPicked(f.id)}>
                  {FILE_LABEL[f.category]} · {f.originalName}
                </button>
              ))}
            </div>
          ) : null}
          {link.loading ? (
            <div className="viewer" style={{ height: 460 }}><div className="viewer-overlay"><Spinner /></div></div>
          ) : link.data ? (
            <ModelViewer key={current.id + link.data.url} url={link.data.url} ext={current.ext} height={460} />
          ) : (
            <Alert>Could not open this file.</Alert>
          )}
        </div>
      ) : designs.length ? (
        <p className="hint" style={{ marginBottom: "0.8rem" }}>These files cannot be shown in 3D here. Download them to open them.</p>
      ) : null}

      {designs.length ? (
        <div style={{ marginTop: "1rem" }}>
          <FileList caseId={c.id} files={designs.filter((f) => f.category === "preview")} emptyText="" />
        </div>
      ) : null}

      {waiting ? (
        <div style={{ marginTop: "1.2rem" }}>
          {asking ? (
            <div className="stack" style={{ gap: "0.8rem" }}>
              <label className="field" style={{ marginBottom: 0 }}>
                <span>What should change?</span>
                <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. More contact on the mesial side of 36" maxLength={2000} />
              </label>
              <div className="row">
                <button type="button" className="btn btn-primary" disabled={busy || note.trim().length < 3} onClick={() => act(`/lab/cases/${c.id}/design/revision`, { note: note.trim() })}>
                  Send to the designer
                </button>
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
              </div>
            </div>
          ) : (
            <div className="row">
              {needsApproval ? (
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act(`/lab/cases/${c.id}/design/approve`)}>
                  <Check size={15} /> Approve the design
                </button>
              ) : null}
              <button type="button" className="btn" disabled={busy} onClick={() => setAsking(true)}>
                <MessageSquareWarning size={15} /> Ask for changes
              </button>
            </div>
          )}
        </div>
      ) : null}

      {c.revisions.length ? (
        <div style={{ marginTop: "1.4rem" }}>
          <p className="eyebrow" style={{ marginBottom: "0.6rem" }}>Your change requests</p>
          <div className="list">
            {c.revisions.map((r, i) => (
              <div key={i} className="note" style={{ cursor: "default" }}>
                <span className="pip" />
                <div>
                  <b>{r.note}</b>
                  <small>{dateTime(r.at)} · {r.resolved ? "Done" : "Waiting for the designer"}</small>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
