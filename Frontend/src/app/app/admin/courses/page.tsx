"use client";

import { useState } from "react";
import Link from "next/link";
import { LibraryBig, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { pricesLabel, type Prices } from "@/lib/pricing";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";
import NewCourse from "@/components/admin/NewCourse";

type Row = { id: string; title: string; category: string | null; price: number; currency: "EGP" | "USD"; prices: Prices; status: "draft" | "published" | "archived"; instructors: { id: string; name: string }[] };

export default function AdminCourses() {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [adding, setAdding] = useState(false);
  const { data, loading, error } = useFetch<{ courses: Row[] }>(`/courses?limit=100&sort=title${status ? `&status=${status}` : ""}`);
  const list = data?.courses ?? [];
  return (
    <div className="stack">
      <PageHead eyebrow="Admin" title="Courses & modules">The catalog students buy from. Open a course to edit it and manage its modules.</PageHead>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <select className="input" style={{ width: "auto" }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          <option value="">All courses</option><option value="published">Published</option><option value="draft">Draft</option><option value="archived">Archived</option>
        </select>
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={15} /> New course</button>
      </div>
      {error ? <Alert>Could not load the courses.</Alert> : null}
      {loading ? <div className="center"><Spinner /></div> : list.length === 0 ? (
        <div className="empty"><span className="ic"><LibraryBig size={28} /></span><h3>No courses</h3><p>Create the first course to start selling.</p></div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Course</th><th>Instructors</th><th>Price</th><th>Status</th></tr></thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id}>
                  <td><Link href={`/app/admin/courses/${c.id}`}><b>{c.title}</b></Link>{c.category ? <><br /><small className="hint">{c.category}</small></> : null}</td>
                  <td>{c.instructors.map((i) => i.name).join(", ") || <span className="hint">None yet</span>}</td>
                  <td>{pricesLabel(c.prices, c)}</td>
                  <td><span className="badge" style={c.status === "published" ? { color: "var(--success)", borderColor: "var(--success)" } : undefined}>{c.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding ? <NewCourse onClose={() => setAdding(false)} onCreated={(id) => router.push(`/app/admin/courses/${id}`)} /> : null}
    </div>
  );
}
