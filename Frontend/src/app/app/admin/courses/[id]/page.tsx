"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, ImagePlus, Plus } from "lucide-react";
import { api, ApiError, money } from "@/lib/api";
import { toMajor, toMinor } from "@/lib/lab";
import { mimeFor, putToStorage } from "@/lib/upload";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "@/components/ui";
import Modal from "@/components/Modal";
import InstructorPicker from "@/components/admin/InstructorPicker";

type Mod = { id: string; title: string; description: string; price: number; currency: "EGP" | "USD"; order: number; isRequired: boolean; status: "draft" | "published"; instructors: { id: string; name: string }[] };
type Course = { id: string; title: string; description: string; category: string | null; price: number; currency: "EGP" | "USD"; status: "draft" | "published" | "archived"; thumbnailUrl: string | null; instructors: { id: string; name: string }[]; modules: Mod[] };

function ModuleForm({ courseId, mod, currency, onClose, onSaved }: { courseId: string; mod: Mod | null; currency: string; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ title: mod?.title ?? "", description: mod?.description ?? "", price: mod ? toMajor(mod.price) : "", status: mod?.status ?? "draft" });
  const [required, setRequired] = useState(mod?.isRequired ?? true);
  const [teachers, setTeachers] = useState<string[]>(mod?.instructors.map((i) => i.id) ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const price = toMinor(f.price || "0");
    if (!Number.isFinite(price) || price < 0) return setError("Enter the price as a number, for example 2500.");
    setBusy(true);
    setError("");
    try {
      const body = { title: f.title.trim(), description: f.description.trim(), price, status: f.status, isRequired: required };
      if (mod) {
        await api.patch(`/modules/${mod.id}`, body);
        await api.put(`/modules/${mod.id}/instructors`, { instructors: teachers });
      } else {
        await api.post(`/courses/${courseId}/modules`, { ...body, instructors: teachers });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the module.");
      setBusy(false);
    }
  }

  return (
    <Modal title={mod ? "Edit module" : "New module"} onClose={onClose}>
      <form onSubmit={save} noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <label className="field"><span>Title</span><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={120} autoFocus /></label>
        <label className="field"><span>Description</span><textarea className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={5000} /></label>
        <div className="grid grid-2">
          <label className="field"><span>Price ({currency})</span><input className="input" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
          <label className="field"><span>Status</span><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Mod["status"] })}><option value="draft">Draft (hidden)</option><option value="published">Published</option></select></label>
        </div>
        <label className="check" style={{ marginBottom: "1.1rem" }}><input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Counts toward the course certificate</label>
        <InstructorPicker value={teachers} onChange={setTeachers} />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || f.title.trim().length < 3}>{busy ? "Saving…" : "Save module"}</button>
      </form>
    </Modal>
  );
}

function CourseForm({ c, onClose, onSaved }: { c: Course; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ title: c.title, category: c.category ?? "", description: c.description, price: toMajor(c.price), currency: c.currency, status: c.status });
  const [teachers, setTeachers] = useState<string[]>(c.instructors.map((i) => i.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const price = toMinor(f.price || "0");
    if (!Number.isFinite(price) || price < 0) return setError("Enter the price as a number, for example 6000.");
    setBusy(true);
    setError("");
    try {
      await api.patch(`/courses/${c.id}`, { title: f.title.trim(), category: f.category.trim() || null, description: f.description.trim(), price, currency: f.currency, status: f.status });
      await api.put(`/courses/${c.id}/instructors`, { instructors: teachers });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the course.");
      setBusy(false);
    }
  }

  return (
    <Modal title="Edit course" onClose={onClose}>
      <form onSubmit={save} noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <label className="field"><span>Title</span><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={120} /></label>
        <label className="field"><span>Category</span><input className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} maxLength={60} /></label>
        <label className="field"><span>Description</span><textarea className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={5000} /></label>
        <div className="grid grid-3">
          <label className="field"><span>Currency</span><select className="input" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value as "EGP" | "USD" })}><option>EGP</option><option>USD</option></select></label>
          <label className="field"><span>Full price</span><input className="input" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
          <label className="field"><span>Status</span><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Course["status"] })}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label>
        </div>
        <InstructorPicker value={teachers} onChange={setTeachers} />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || f.title.trim().length < 3}>{busy ? "Saving…" : "Save course"}</button>
      </form>
    </Modal>
  );
}

export default function AdminCoursePage() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, reload } = useFetch<{ course: Course }>(`/courses/${id}`);
  const [editCourse, setEditCourse] = useState(false);
  const [editMod, setEditMod] = useState<Mod | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  const back = <Link href="/app/admin/courses" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> Courses</Link>;
  if (loading) return <div className="center"><Spinner /></div>;
  if (error || !data) return <div className="stack">{back}<Alert>{error instanceof ApiError && error.status === 404 ? "We could not find this course." : "Could not load this course."}</Alert></div>;
  const c = data.course;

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

  const move = (i: number, dir: -1 | 1) => {
    const ids = c.modules.map((m) => m.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    void run(() => api.put(`/courses/${c.id}/modules/order`, { moduleIds: ids }));
  };

  const uploadThumb = (list: FileList | null) => {
    const file = list?.[0];
    if (!file) return;
    void run(async () => {
      const d = await api.post<{ upload: { method: string; url: string; headers: Record<string, string> } }>(`/courses/${c.id}/thumbnail`, { fileName: file.name, mimeType: mimeFor(file), size: file.size });
      await putToStorage({ ...d.upload, headers: { ...d.upload.headers, "Content-Type": mimeFor(file) } }, file);
      await api.post(`/courses/${c.id}/thumbnail/complete`);
    });
    if (picker.current) picker.current.value = "";
  };

  return (
    <div className="stack">
      {back}
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div className="page-head" style={{ marginBottom: 0 }}>
          <p className="eyebrow">{c.category ?? "Course"} · {c.status}</p>
          <h2 style={{ marginTop: "0.5rem" }}>{c.title}</h2>
          <p>Full price {money(c.price, c.currency)} · {c.instructors.map((i) => i.name).join(", ") || "no instructors yet"}</p>
        </div>
        <div className="row">
          <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => uploadThumb(e.target.files)} />
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => picker.current?.click()}><ImagePlus size={14} /> {c.thumbnailUrl ? "Change picture" : "Add picture"}</button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditCourse(true)}>Edit course</button>
        </div>
      </div>
      {problem ? <Alert>{problem}</Alert> : null}
      {c.description ? <p className="muted" style={{ whiteSpace: "pre-wrap" }}>{c.description}</p> : null}

      <section className="stack" style={{ gap: "0.8rem" }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <p className="eyebrow">Modules ({c.modules.length})</p>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditMod("new")}><Plus size={14} /> New module</button>
        </div>
        {c.modules.length === 0 ? <p className="hint">No modules yet. Students can buy a module on its own or the whole course.</p> : (
          <div className="list">
            {c.modules.map((m, i) => (
              <div key={m.id} className="mod">
                <span className="mod-n">{m.order}</span>
                <div className="mod-main">
                  <b>{m.title}</b>
                  <small className="hint">{money(m.price, m.currency)} · {m.instructors.map((x) => x.name).join(", ") || "no instructor"}{m.isRequired ? "" : " · not counted for certificates"}</small>
                </div>
                <div className="mod-side">
                  <span className="badge" style={m.status === "published" ? { color: "var(--success)", borderColor: "var(--success)" } : undefined}>{m.status}</span>
                  <button type="button" className="btn btn-sm btn-ghost" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp size={14} /></button>
                  <button type="button" className="btn btn-sm btn-ghost" disabled={busy || i === c.modules.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown size={14} /></button>
                  <Link href={`/app/academy/teaching/${m.id}`} className="btn btn-sm">Content</Link>
                  <button type="button" className="btn btn-sm" onClick={() => setEditMod(m)}>Edit</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {editCourse ? <CourseForm c={c} onClose={() => setEditCourse(false)} onSaved={() => { setEditCourse(false); reload(); }} /> : null}
      {editMod ? <ModuleForm courseId={c.id} mod={editMod === "new" ? null : editMod} currency={c.currency} onClose={() => setEditMod(null)} onSaved={() => { setEditMod(null); reload(); }} /> : null}
    </div>
  );
}
