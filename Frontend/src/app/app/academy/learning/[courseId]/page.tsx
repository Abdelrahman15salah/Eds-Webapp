"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Lock, Megaphone } from "lucide-react";
import { ApiError, dateTime, money } from "@/lib/api";
import { useOwned, ownsModule, type Access, type CourseDetail } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "@/components/ui";

type Announcement = { id: string; title: string; body: string; moduleId: string | null; author: { name?: string }; createdAt: string };
type CourseProgress = { modulesCompleted: number; modules: { title: string; moduleId: string; completed: boolean; required: number; passed: number }[] };

export default function LearningCoursePage() {
  const { courseId } = useParams<{ courseId: string }>();
  const course = useFetch<{ course: CourseDetail; access?: Access }>(`/courses/${courseId}`);
  const progress = useFetch<CourseProgress>(`/courses/${courseId}/progress`);
  const news = useFetch<{ announcements: Announcement[] }>(`/courses/${courseId}/announcements`);
  const { owned } = useOwned();

  if (course.loading) return <div className="center"><Spinner /></div>;
  if (course.error || !course.data) {
    return (
      <div className="stack">
        <Link href="/app/academy/learning" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> My learning</Link>
        <Alert>{course.error instanceof ApiError && course.error.status === 404 ? "We could not find this course." : "Could not load this course."}</Alert>
      </div>
    );
  }

  const c = course.data.course;
  const done = new Map((progress.data?.modules ?? []).map((m) => [m.moduleId, m]));
  const mine = c.modules.filter((m) => ownsModule(owned, c.id, m.id));

  return (
    <div className="stack">
      <Link href="/app/academy/learning" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> My learning</Link>
      <div className="page-head" style={{ marginBottom: 0 }}>
        {c.category ? <p className="eyebrow">{c.category}</p> : null}
        <h2 style={{ marginTop: "0.5rem" }}>{c.title}</h2>
        <p>{mine.length} of {c.modules.length} modules open{progress.data ? ` · ${progress.data.modulesCompleted} completed` : ""}</p>
      </div>

      {news.data?.announcements.length ? (
        <section className="card card-gold">
          <p className="eyebrow"><Megaphone size={12} style={{ display: "inline", marginRight: 6 }} />Announcements</p>
          <div className="list" style={{ marginTop: "0.9rem" }}>
            {news.data.announcements.slice(0, 3).map((a) => (
              <div key={a.id} className="note" style={{ cursor: "default" }}>
                <span className="pip" />
                <div><b>{a.title}</b><p style={{ whiteSpace: "pre-wrap" }}>{a.body}</p><small>{a.author.name ? `${a.author.name} · ` : ""}{dateTime(a.createdAt)}</small></div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div className="list">
        {c.modules.map((m, i) => {
          const open = ownsModule(owned, c.id, m.id);
          const p = done.get(m.id);
          const body = (
            <>
              <span className="mod-n">{i + 1}</span>
              <div className="mod-main">
                <b>{m.title}{p?.completed ? <CheckCircle2 size={14} color="var(--success)" style={{ marginLeft: 8, display: "inline", verticalAlign: "-2px" }} /> : null}</b>
                {m.description ? <p className="hint">{m.description}</p> : null}
                {open && p && p.required > 0 ? <small className="hint">{p.passed} of {p.required} required assignments passed</small> : null}
              </div>
              <div className="mod-side">
                {open ? <span className="btn btn-sm btn-primary">Open</span> : <><Lock size={14} color="var(--muted-dark)" /><b>{money(m.price, m.currency)}</b></>}
              </div>
            </>
          );
          return open ? (
            <Link key={m.id} href={`/app/academy/learning/${c.id}/${m.id}`} className="mod" style={{ color: "inherit" }}>{body}</Link>
          ) : (
            <div key={m.id} className="mod" style={{ opacity: 0.75 }}>{body}</div>
          );
        })}
      </div>
      {mine.length < c.modules.length ? (
        <p className="hint">Locked modules can be added from the <Link href={`/app/academy/courses/${c.id}`} style={{ color: "var(--gold-light)", textDecoration: "underline" }}>course page</Link>.</p>
      ) : null}
    </div>
  );
}
