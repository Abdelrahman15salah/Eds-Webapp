"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { toMinor } from "@/lib/lab";
import { Alert } from "../ui";
import Modal from "../Modal";
import InstructorPicker from "./InstructorPicker";

export default function NewCourse({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [f, setF] = useState({ title: "", category: "", description: "", currency: "EGP", price: "", status: "draft" });
  const [teachers, setTeachers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const price = toMinor(f.price || "0");
    if (!Number.isFinite(price) || price < 0) return setError("Enter the price as a number, for example 6000.");
    setBusy(true);
    setError("");
    try {
      const d = await api.post<{ course: { id: string } }>("/courses", { title: f.title.trim(), currency: f.currency, price, status: f.status, instructors: teachers, ...(f.category.trim() ? { category: f.category.trim() } : {}), ...(f.description.trim() ? { description: f.description.trim() } : {}) });
      onCreated(d.course.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the course.");
      setBusy(false);
    }
  }

  return (
    <Modal title="New course" onClose={onClose}>
      <form onSubmit={save} noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <label className="field"><span>Title</span><input className="input" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={120} autoFocus /></label>
        <label className="field"><span>Category</span><input className="input" value={f.category} onChange={(e) => set("category", e.target.value)} maxLength={60} placeholder="e.g. Prosthodontics" /></label>
        <label className="field"><span>Description</span><textarea className="input" value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={5000} /></label>
        <div className="grid grid-3">
          <label className="field"><span>Currency</span><select className="input" value={f.currency} onChange={(e) => set("currency", e.target.value)}><option>EGP</option><option>USD</option></select></label>
          <label className="field"><span>Full price</span><input className="input" inputMode="decimal" value={f.price} onChange={(e) => set("price", e.target.value)} placeholder="6000" /></label>
          <label className="field"><span>Status</span><select className="input" value={f.status} onChange={(e) => set("status", e.target.value)}><option value="draft">Draft (hidden)</option><option value="published">Published</option></select></label>
        </div>
        <InstructorPicker value={teachers} onChange={setTeachers} />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || f.title.trim().length < 3}>{busy ? "Creating…" : "Create course"}</button>
      </form>
    </Modal>
  );
}

