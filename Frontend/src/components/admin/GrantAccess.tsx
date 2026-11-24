"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { Alert } from "../ui";
import Modal from "../Modal";

type U = { id: string; name: string; email: string };
type C = { id: string; title: string };
type CourseDetail = { course: { modules: { id: string; title: string }[] } };

// Give a student a whole course or one module without an order (a gift, a correction, a partner arrangement).
export default function GrantAccess({ onClose, onGranted }: { onClose: () => void; onGranted: () => void }) {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [student, setStudent] = useState<U | null>(null);
  const [courseId, setCourseId] = useState("");
  const [moduleId, setModuleId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);

  const people = useFetch<{ users: U[] }>(search.length >= 2 && !student ? `/users?role=Student&isActive=true&limit=8&search=${encodeURIComponent(search)}` : null).data?.users ?? [];
  const courses = useFetch<{ courses: C[] }>("/courses?limit=100&sort=title").data?.courses ?? [];
  const detail = useFetch<CourseDetail>(courseId ? `/courses/${courseId}` : null).data?.course.modules ?? [];

  async function save() {
    if (!student || !courseId) return;
    setBusy(true);
    setError("");
    try {
      await api.post("/enrollments", { userId: student.id, ...(moduleId ? { moduleId } : { courseId }) });
      onGranted();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not grant access.");
      setBusy(false);
    }
  }

  return (
    <Modal title="Grant access" onClose={onClose}>
      {error ? <Alert>{error}</Alert> : null}
      <div className="field">
        <span>Student</span>
        {student ? (
          <div className="row"><b>{student.name}</b><small className="hint">{student.email}</small><button type="button" className="btn btn-sm btn-ghost" onClick={() => { setStudent(null); setQ(""); }}>Change</button></div>
        ) : (
          <>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or email" />
            {people.length ? (
              <div className="list" style={{ marginTop: "0.5rem" }}>
                {people.map((u) => <button key={u.id} type="button" className="mod" style={{ textAlign: "left", cursor: "pointer", color: "inherit" }} onClick={() => setStudent(u)}><div className="mod-main"><b>{u.name}</b><small className="hint">{u.email}</small></div></button>)}
              </div>
            ) : search.length >= 2 ? <small className="hint">No active students match.</small> : null}
          </>
        )}
      </div>
      <label className="field"><span>Course</span>
        <select className="input" value={courseId} onChange={(e) => { setCourseId(e.target.value); setModuleId(""); }}>
          <option value="">Choose a course</option>
          {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
      </label>
      {courseId ? (
        <label className="field"><span>What to open</span>
          <select className="input" value={moduleId} onChange={(e) => setModuleId(e.target.value)}>
            <option value="">The whole course</option>
            {detail.map((m) => <option key={m.id} value={m.id}>Only: {m.title}</option>)}
          </select>
        </label>
      ) : null}
      <button type="button" className="btn btn-primary btn-block" disabled={busy || !student || !courseId} onClick={save}>{busy ? "Granting…" : "Grant access"}</button>
    </Modal>
  );
}
