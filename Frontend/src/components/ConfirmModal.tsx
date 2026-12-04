"use client";

import { useState } from "react";
import Modal from "@/components/Modal";
import { Alert } from "@/components/ui";

// A "are you sure?" window for actions that are hard to undo. onConfirm throws to show the reason inside the window.
export default function ConfirmModal({ title, message, confirmLabel, danger, onConfirm, onClose }: { title: string; message: React.ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function go() {
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <div className="stack" style={{ gap: "1rem" }}>
        {error ? <Alert>{error}</Alert> : null}
        <p className="muted" style={{ margin: 0 }}>{message}</p>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn btn-sm" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={`btn btn-sm ${danger ? "btn-danger" : "btn-primary"}`} onClick={go} disabled={busy}>{busy ? "Working…" : confirmLabel}</button>
        </div>
      </div>
    </Modal>
  );
}
