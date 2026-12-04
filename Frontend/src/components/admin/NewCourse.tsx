"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { pricePayload, type PriceInput } from "@/lib/pricing";
import { Alert } from "../ui";
import Modal from "../Modal";
import InstructorPicker from "./InstructorPicker";
import PriceFields from "./PriceFields";

export default function NewCourse({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [f, setF] = useState({ title: "", category: "", description: "", status: "draft" });
  const [prices, setPrices] = useState<PriceInput>({ egp: "", usd: "" });
  const [teachers, setTeachers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const p = pricePayload(prices);
    if ("error" in p) return setError(p.error);
    setBusy(true);
    setError("");
    try {
      const d = await api.post<{ course: { id: string } }>("/courses", { title: f.title.trim(), ...p.body, status: f.status, instructors: teachers, ...(f.category.trim() ? { category: f.category.trim() } : {}), ...(f.description.trim() ? { description: f.description.trim() } : {}) });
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
        <PriceFields value={prices} onChange={setPrices} label="Full price" />
        <div className="grid grid-2">
          <label className="field"><span>Status</span><select className="input" value={f.status} onChange={(e) => set("status", e.target.value)}><option value="draft">Draft (hidden)</option><option value="published">Published</option></select></label>
        </div>
        <InstructorPicker value={teachers} onChange={setTeachers} />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || f.title.trim().length < 3}>{busy ? "Creating…" : "Create course"}</button>
      </form>
    </Modal>
  );
}

