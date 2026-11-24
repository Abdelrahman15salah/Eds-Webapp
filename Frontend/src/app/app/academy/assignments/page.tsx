"use client";

import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { dateTime } from "@/lib/api";
import { useOwned, ownsModule, type Assignment, type CourseDetail } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";

const standingText = (a: Assignment) => {
  const m = a.mine;
  if (!m) return "Not started";
  if (m.passed) return `Passed · ${m.bestScore}/100`;
  if (m.latest?.status === "submitted") return "Waiting for grading";
  if (m.latest?.status === "draft") return "In progress";
  if (m.attemptsLeft === 0) return `Not passed · best ${m.bestScore ?? 0}/100`;
  return m.attemptsUsed ? `Not passed yet · ${m.attemptsLeft} left` : "Not started";
};

function ModuleBlock({ title, moduleId, courseTitle }: { title: string; moduleId: string; courseTitle: string }) {
  const { data } = useFetch<{ assignments: Assignment[] }>(`/modules/${moduleId}/assignments`);
  if (!data?.assignments.length) return null;
  return (
    <section className="stack" style={{ gap: "0.7rem" }}>
      <p className="eyebrow">{courseTitle} · {title}</p>
      <div className="list">
        {data.assignments.map((a) => (
          <Link key={a.id} href={`/app/academy/assignments/${a.id}`} className="mod" style={{ color: "inherit" }}>
            <span className="file-ic"><ClipboardList size={18} /></span>
            <div className="mod-main">
              <b>{a.title}{a.isRequired ? <span className="badge badge-purple" style={{ marginLeft: 8 }}>Required</span> : null}</b>
              <small className="hint">{a.type === "mcq" ? "Quiz" : "Dental case work"} · pass mark {a.passMark}{a.dueAt ? ` · due ${dateTime(a.dueAt)}` : ""}</small>
            </div>
            <div className="mod-side"><span className="badge" style={a.mine?.passed ? { color: "var(--success)", borderColor: "var(--success)" } : undefined}>{standingText(a)}</span></div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function CourseBlock({ id }: { id: string }) {
  const { owned } = useOwned();
  const { data } = useFetch<{ course: CourseDetail }>(`/courses/${id}`);
  if (!data) return null;
  const c = data.course;
  return <>{c.modules.filter((m) => ownsModule(owned, c.id, m.id)).map((m) => <ModuleBlock key={m.id} moduleId={m.id} title={m.title} courseTitle={c.title} />)}</>;
}

export default function AssignmentsHub() {
  const { owned, loading, error } = useOwned();
  const ids = [...owned.courseIds];
  return (
    <div className="stack">
      <PageHead eyebrow="Academy" title="Assignments">Quizzes and dental case work from the modules you own. Passing the required ones completes a module.</PageHead>
      {error ? <Alert>Could not load your assignments.</Alert> : null}
      {loading ? <div className="center"><Spinner /></div> : ids.length === 0 ? (
        <div className="empty"><span className="ic"><ClipboardList size={28} /></span><h3>No assignments yet</h3><p>Buy a course or a module and its assignments will appear here.</p><div style={{ marginTop: "1.4rem" }}><Link href="/app/academy/courses" className="btn btn-primary">Browse courses</Link></div></div>
      ) : ids.map((id) => <CourseBlock key={id} id={id} />)}
    </div>
  );
}
