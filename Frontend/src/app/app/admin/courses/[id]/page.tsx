"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Archive, ArchiveRestore, ArrowDown, ArrowLeft, ArrowUp, ImagePlus, Plus, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { pricePayload, priceInputs, pricesLabel, type PriceInput, type Prices } from "@/lib/pricing";
import { mimeFor, putToStorage } from "@/lib/upload";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "@/components/ui";
import Modal from "@/components/Modal";
import ConfirmModal from "@/components/ConfirmModal";
import InstructorPicker from "@/components/admin/InstructorPicker";
import PriceFields from "@/components/admin/PriceFields";

type Mod = { id: string; title: string; description: string; price: number; currency: "EGP" | "USD"; prices: Prices; order: number; isRequired: boolean; status: "draft" | "published" | "archived"; instructors: { id: string; name: string }[] };
type Course = { id: string; title: string; description: string; category: string | null; price: number; currency: "EGP" | "USD"; prices: Prices; status: "draft" | "published" | "archived"; thumbnailUrl: string | null; instructors: { id: string; name: string }[]; modules: Mod[] };

function ModuleForm({ courseId, mod, currency, onClose, onSaved }: { courseId: string; mod: Mod | null; currency: string; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ title: mod?.title ?? "", description: mod?.description ?? "", status: mod?.status ?? "draft" });
  const [prices, setPrices] = useState<PriceInput>(priceInputs(mod?.prices));
  const [required, setRequired] = useState(mod?.isRequired ?? true);
  const [teachers, setTeachers] = useState<string[]>(mod?.instructors.map((i) => i.id) ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const p = pricePayload(prices, currency as "EGP" | "USD");
    if ("error" in p) return setError(p.error);
    setBusy(true);
    setError("");
    try {
      const body = { title: f.title.trim(), description: f.description.trim(), price: p.body.price, altPrice: p.body.altPrice, status: f.status, isRequired: required };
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
        <PriceFields value={prices} onChange={setPrices} primary={currency as "EGP" | "USD"} />
        <div className="grid grid-2">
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
  const [f, setF] = useState({ title: c.title, category: c.category ?? "", description: c.description, status: c.status });
  const [prices, setPrices] = useState<PriceInput>(priceInputs(c.prices));
  const [teachers, setTeachers] = useState<string[]>(c.instructors.map((i) => i.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const p = pricePayload(prices, c.currency);
    if ("error" in p) return setError(p.error);
    setBusy(true);
    setError("");
    try {
      await api.patch(`/courses/${c.id}`, { title: f.title.trim(), category: f.category.trim() || null, description: f.description.trim(), price: p.body.price, altPrice: p.body.altPrice, status: f.status });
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
        <PriceFields value={prices} onChange={setPrices} primary={c.currency} label="Full price" />
        <div className="grid grid-2">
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
  const [confirm, setConfirm] = useState<{ kind: "archive" | "delete"; target: "course" | Mod } | null>(null);
  const router = useRouter();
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
          <p>Full price {pricesLabel(c.prices, c)} · {c.instructors.map((i) => i.name).join(", ") || "no instructors yet"}</p>
        </div>
        <div className="row">
          <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => uploadThumb(e.target.files)} />
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => picker.current?.click()}><ImagePlus size={14} /> {c.thumbnailUrl ? "Change picture" : "Add picture"}</button>
          {c.status === "archived" ? (
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void run(() => api.post(`/courses/${c.id}/restore`))}><ArchiveRestore size={14} /> Restore</button>
          ) : (
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setConfirm({ kind: "archive", target: "course" })}><Archive size={14} /> Archive</button>
          )}
          <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => setConfirm({ kind: "delete", target: "course" })}><Trash2 size={14} /> Delete</button>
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
          <div className="list list-one">
            {c.modules.map((m, i) => (
              <div key={m.id} className="mod" style={m.status === "archived" ? { opacity: 0.6 } : undefined}>
                <span className="mod-n">{m.order}</span>
                <div className="mod-main">
                  <b>{m.title}</b>
                  <small className="hint">{pricesLabel(m.prices, m)} · {m.instructors.map((x) => x.name).join(", ") || "no instructor"}{m.isRequired ? "" : " · not counted for certificates"}</small>
                </div>
                <div className="mod-side">
                  <span className="badge" style={m.status === "published" ? { color: "var(--success)", borderColor: "var(--success)" } : undefined}>{m.status}</span>
                  <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp size={14} /></button>
                  <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={busy || i === c.modules.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown size={14} /></button>
                  <Link href={`/app/academy/teaching/${m.id}`} className="btn btn-sm">Content</Link>
                  <button type="button" className="btn btn-sm" onClick={() => setEditMod(m)}>Edit</button>
                  {m.status === "archived" ? (
                    <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={busy} onClick={() => void run(() => api.post(`/modules/${m.id}/restore`))} aria-label={`Restore ${m.title}`} title="Restore"><ArchiveRestore size={14} /></button>
                  ) : (
                    <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={busy} onClick={() => setConfirm({ kind: "archive", target: m })} aria-label={`Archive ${m.title}`} title="Archive"><Archive size={14} /></button>
                  )}
                  <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={busy} onClick={() => setConfirm({ kind: "delete", target: m })} aria-label={`Delete ${m.title}`} title="Delete"><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {confirm ? (
        <ConfirmModal
          title={`${confirm.kind === "delete" ? "Delete" : "Archive"} ${confirm.target === "course" ? "course" : "module"}?`}
          danger={confirm.kind === "delete"}
          confirmLabel={confirm.kind === "delete" ? "Delete for good" : "Archive"}
          message={
            confirm.kind === "archive"
              ? `${confirm.target === "course" ? c.title : confirm.target.title} will be hidden from the catalog. Students who already bought it keep their access, and you can restore it later.`
              : `${confirm.target === "course" ? `${c.title} and all its modules, files, videos, sessions and assignments` : `${confirm.target.title} with its files, videos, sessions and assignments`} will be deleted for good. This cannot be undone. If anyone has bought it or worked on it, deleting is refused and you should archive it instead.`
          }
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            const t = confirm.target;
            if (confirm.kind === "archive") await api.post(t === "course" ? `/courses/${c.id}/archive` : `/modules/${t.id}/archive`);
            else await api.del(t === "course" ? `/courses/${c.id}` : `/modules/${t.id}`);
            setConfirm(null);
            if (confirm.kind === "delete" && t === "course") router.push("/app/admin/courses");
            else reload();
          }}
        />
      ) : null}
      {editCourse ? <CourseForm c={c} onClose={() => setEditCourse(false)} onSaved={() => { setEditCourse(false); reload(); }} /> : null}
      {editMod ? <ModuleForm courseId={c.id} mod={editMod === "new" ? null : editMod} currency={c.currency} onClose={() => setEditMod(null)} onSaved={() => { setEditMod(null); reload(); }} /> : null}
    </div>
  );
}
