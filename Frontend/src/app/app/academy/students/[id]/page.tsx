"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { ApiError, dateTime, money } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { TIER_LABEL, type Certificate } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "@/components/ui";

type Item = { assignmentId: string; title: string; type: "mcq" | "file"; isRequired: boolean; attemptsUsed: number; maxAttempts: number; bestScore: number | null; passed: boolean; status: string };
type Data = {
  student: { id: string; name: string; email: string; phoneNumber: string | null; isActive: boolean; createdAt: string };
  roles?: string[];
  modules: { module: { id: string; title: string; order: number }; course: { id: string; title: string }; access: string; progress: { required: number; passed: number; markedComplete: boolean; completed: boolean; items: Item[] } }[];
  submissions: { id: string; assignment: { title: string }; attemptNo: number; status: string; score: number | null; passed: boolean | null; late: boolean; submittedAt: string | null }[];
  certificates: Certificate[];
  orders?: { id: string; number: string; total: number; currency: string; status: string; paymentMethod: string | null; createdAt: string }[];
  labCases?: { id: string; number: string; status: string; currency: string; createdAt: string }[];
};

const STATUS: Record<string, string> = { passed: "Passed", failed: "Not passed", submitted: "Waiting for grade", draft: "In progress", not_started: "Not started" };

// Everything about one student in one place. Instructors see their own modules only; the SuperAdmin sees it all.
export default function StudentPage() {
  const { id } = useParams<{ id: string }>();
  const { has } = useAuth();
  const admin = has("SuperAdmin");
  const { data, loading, error } = useFetch<Data>(`/students/${id}`);

  const back = <Link href={admin ? "/app/admin/users" : "/app/academy/teaching"} className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> Back</Link>;
  if (loading) return <div className="center"><Spinner /></div>;
  if (error || !data) return <div className="stack">{back}<Alert>{error instanceof ApiError && error.status === 404 ? "We could not find this student, or they are not in one of your modules." : "Could not load this student."}</Alert></div>;
  const s = data.student;

  return (
    <div className="stack">
      {back}
      <div className="page-head" style={{ marginBottom: 0 }}>
        <p className="eyebrow">Student{s.isActive ? "" : " · access off"}</p>
        <h2 style={{ marginTop: "0.5rem" }}>{s.name}</h2>
        <p>{s.email}{s.phoneNumber ? ` · ${s.phoneNumber}` : ""} · joined {dateTime(s.createdAt)}{data.roles ? ` · ${data.roles.join(", ")}` : ""}</p>
      </div>

      <section className="stack" style={{ gap: "0.8rem" }}>
        <p className="eyebrow">Progress by module</p>
        {data.modules.length === 0 ? <p className="hint">No modules.</p> : data.modules.map((m) => (
          <div key={m.module.id} className="card" style={{ padding: "1.1rem 1.3rem" }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <div>
                <b>{m.module.title}</b>
                <br /><small className="hint">{m.course.title} · access to {m.access}</small>
              </div>
              {m.progress.completed ? <span className="badge" style={{ color: "var(--success)", borderColor: "var(--success)" }}><CheckCircle2 size={12} style={{ marginRight: 4 }} />{m.progress.markedComplete ? "Marked complete" : "Completed"}</span> : <span className="badge">In progress</span>}
            </div>
            {m.progress.required > 0 ? <div className="bar" style={{ margin: "0.8rem 0 0.4rem" }}><i style={{ width: `${(m.progress.passed / m.progress.required) * 100}%` }} /></div> : null}
            {m.progress.items.length ? (
              <div className="table-wrap" style={{ marginTop: "0.8rem" }}>
                <table className="table">
                  <caption className="sr-only">Assignments of {m.module.title}</caption>
                  <thead><tr><th scope="col">Assignment</th><th scope="col">Attempts</th><th scope="col">Best</th><th scope="col">Status</th></tr></thead>
                  <tbody>
                    {m.progress.items.map((i) => (
                      <tr key={i.assignmentId}>
                        <td>{i.title}{i.isRequired ? <span className="badge badge-purple" style={{ marginLeft: 8 }}>Required</span> : null}</td>
                        <td>{i.attemptsUsed} of {i.maxAttempts}</td>
                        <td>{i.bestScore !== null ? `${i.bestScore}/100` : "—"}</td>
                        <td>{STATUS[i.status] ?? i.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ))}
      </section>

      {data.submissions.length ? (
        <section className="stack" style={{ gap: "0.8rem" }}>
          <p className="eyebrow">Dental case work handed in</p>
          <div className="list">
            {data.submissions.map((x) => (
              <Link key={x.id} href={`/app/academy/grading/${x.id}`} className="mod" style={{ color: "inherit" }}>
                <div className="mod-main"><b>{x.assignment.title}</b><small className="hint">Attempt {x.attemptNo}{x.submittedAt ? ` · ${dateTime(x.submittedAt)}` : ""}{x.late ? " · late" : ""}</small></div>
                <div className="mod-side"><span className="badge">{x.status === "graded" ? `${x.score}/100` : "Waiting"}</span></div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {data.certificates.length ? (
        <section className="stack" style={{ gap: "0.8rem" }}>
          <p className="eyebrow">Certificates</p>
          <div className="list">
            {data.certificates.map((c) => (
              <div key={c.id} className="mod"><div className="mod-main"><b>{c.courseTitle}</b><small className="hint">{TIER_LABEL[c.tier]} · {c.modulesCompleted} of {c.modulesTotal} modules · {c.code}</small></div><div className="mod-side"><span className="badge">{c.status}</span></div></div>
            ))}
          </div>
        </section>
      ) : null}

      {admin && data.orders ? (
        <section className="stack" style={{ gap: "0.8rem" }}>
          <p className="eyebrow">Orders</p>
          {data.orders.length === 0 ? <p className="hint">No orders.</p> : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">Orders</caption>
                <thead><tr><th scope="col">Order</th><th scope="col">Total</th><th scope="col">Status</th><th scope="col">Paid by</th><th scope="col">Placed</th></tr></thead>
                <tbody>{data.orders.map((o) => <tr key={o.id}><td>{o.number}</td><td>{money(o.total, o.currency)}</td><td>{o.status}</td><td>{o.paymentMethod?.replace("_", " ") ?? "—"}</td><td>{dateTime(o.createdAt)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {admin && data.labCases ? (
        <section className="stack" style={{ gap: "0.8rem" }}>
          <div className="row" style={{ justifyContent: "space-between" }}><p className="eyebrow">Lab cases</p><Link href={`/app/admin/lab-cases?customer=${s.id}`} className="btn btn-sm btn-ghost">See all in the Lab list</Link></div>
          {data.labCases.length === 0 ? <p className="hint">No Lab cases.</p> : (
            <div className="list">
              {data.labCases.map((c) => <Link key={c.id} href={`/app/admin/lab-cases/${c.id}`} className="mod" style={{ color: "inherit" }}><div className="mod-main"><b>{c.number}</b><small className="hint">{dateTime(c.createdAt)}</small></div><div className="mod-side"><span className="badge">{c.status.replace(/_/g, " ")}</span></div></Link>)}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
