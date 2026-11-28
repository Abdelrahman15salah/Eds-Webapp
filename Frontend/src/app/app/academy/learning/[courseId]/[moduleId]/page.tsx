"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CalendarClock, CheckCircle2, ClipboardList, Download, FileText, Image as ImageIcon, PlayCircle, Video } from "lucide-react";
import { ApiError, dateTime } from "@/lib/api";
import { until, type Assignment, type Material, type ModuleLite, type ModuleProgress, type Session } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "@/components/ui";
import MaterialViewer from "@/components/academy/MaterialViewer";

const TABS = [["materials", "Materials"], ["sessions", "Live sessions"], ["assignments", "Assignments"]] as const;

const standingText = (a: Assignment) => {
  const m = a.mine;
  if (!m) return "Not started";
  if (m.passed) return `Passed · ${m.bestScore}/100`;
  if (m.latest?.status === "submitted") return "Waiting for grading";
  if (m.latest?.status === "draft") return "In progress";
  if (m.attemptsLeft === 0) return `Not passed · best ${m.bestScore ?? 0}/100`;
  return m.attemptsUsed ? `Not passed yet · ${m.attemptsLeft} attempt${m.attemptsLeft === 1 ? "" : "s"} left` : "Not started";
};

export default function ModuleLearningPage() {
  const { courseId, moduleId } = useParams<{ courseId: string; moduleId: string }>();
  const mod = useFetch<{ module: ModuleLite }>(`/modules/${moduleId}`);
  const materials = useFetch<{ materials: Material[] }>(`/modules/${moduleId}/materials`);
  const sessions = useFetch<{ sessions: Session[] }>(`/modules/${moduleId}/sessions`);
  const assignments = useFetch<{ assignments: Assignment[] }>(`/modules/${moduleId}/assignments`);
  const progress = useFetch<{ progress: ModuleProgress }>(`/modules/${moduleId}/progress`);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("materials");
  const [viewing, setViewing] = useState<Material | null>(null);
  const [now] = useState(() => Date.now());

  if (mod.loading) return <div className="center"><Spinner /></div>;
  if (mod.error || !mod.data) {
    return (
      <div className="stack">
        <Link href={`/app/academy/learning/${courseId}`} className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> Back</Link>
        <Alert>{mod.error instanceof ApiError && mod.error.status === 404 ? "This module is not available to you. Buy it from the course page to open it." : "Could not load this module."}</Alert>
      </div>
    );
  }

  const m = mod.data.module;
  const p = progress.data?.progress;
  const upcoming = (sessions.data?.sessions ?? []).filter((s) => s.status === "scheduled" && new Date(s.endsAt).getTime() > now);
  const past = (sessions.data?.sessions ?? []).filter((s) => !upcoming.includes(s));

  return (
    <div className="stack">
      <Link href={`/app/academy/learning/${courseId}`} className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> Course</Link>

      <div className="page-head" style={{ marginBottom: 0 }}>
        <p className="eyebrow">Module {m.order}</p>
        <div className="row" style={{ marginTop: "0.5rem", gap: "1rem" }}>
          <h2 style={{ marginTop: 0 }}>{m.title}</h2>
          {p?.completed ? <span className="badge" style={{ color: "var(--success)", borderColor: "var(--success)" }}><CheckCircle2 size={12} style={{ marginRight: 4 }} /> Completed</span> : null}
        </div>
        {m.description ? <p>{m.description}</p> : null}
        {m.instructors.length ? <p>With {m.instructors.map((i) => i.name).join(", ")}</p> : null}
      </div>

      {p && p.required > 0 ? (
        <div className="card" style={{ padding: "1rem 1.3rem" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span>Required assignments passed</span>
            <b>{p.passed} of {p.required}</b>
          </div>
          <div className="bar" style={{ marginTop: "0.6rem" }}><i style={{ width: `${(p.passed / p.required) * 100}%` }} /></div>
        </div>
      ) : null}

      <div className="mcols-wrap">
      <div className="seg mtabs" role="group" aria-label="Module sections">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      <div className="mcols">
      <section className="mcol" data-active={tab === "materials"}>
        <p className="eyebrow mcol-h">Materials</p>
        {materials.loading ? <div className="center"><Spinner /></div> : !materials.data?.materials.length ? (
          <div className="empty"><span className="ic"><FileText size={28} /></span><h3>No materials yet</h3><p>Your instructor has not published materials for this module yet.</p></div>
        ) : (
          <div className="list">
            {materials.data.materials.map((x) => {
              const processing = x.kind === "video" && x.video?.status !== "ready";
              const Icon = x.kind === "video" ? Video : x.kind === "image" ? ImageIcon : FileText;
              return (
                <div key={x.id} className="mod">
                  <span className="file-ic"><Icon size={18} /></span>
                  <div className="mod-main">
                    <b>{x.title}</b>
                    <small className="hint">
                      {x.kind === "video" ? `Video${x.video?.durationSec ? ` · ${Math.round(x.video.durationSec / 60)} min` : ""}` : x.kind === "image" ? "Image" : `Document${x.view?.pageCount ? ` · ${x.view.pageCount} pages` : ""}`}
                      {x.allowDownload ? " · downloadable" : ""}
                    </small>
                    {x.description ? <p className="hint">{x.description}</p> : null}
                  </div>
                  <div className="mod-side">
                    {processing ? <span className="badge">Preparing</span> : (
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => setViewing(x)}>
                        {x.kind === "video" ? <PlayCircle size={14} /> : x.allowDownload ? <Download size={14} /> : <FileText size={14} />} {x.kind === "video" ? "Watch" : x.allowDownload ? "Open" : "Read"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="mcol" data-active={tab === "sessions"}>
        <p className="eyebrow mcol-h">Live sessions</p>
        {sessions.loading ? <div className="center"><Spinner /></div> : !(sessions.data?.sessions.length) ? (
          <div className="empty"><span className="ic"><CalendarClock size={28} /></span><h3>No live sessions</h3><p>When your instructor schedules a live class for this module, you will see it here and get a reminder.</p></div>
        ) : (
          <div className="stack">
            {upcoming.length ? (
              <div className="list">
                {upcoming.map((s) => (
                  <div key={s.id} className="mod">
                    <span className="file-ic"><CalendarClock size={18} /></span>
                    <div className="mod-main">
                      <b>{s.title}</b>
                      <small className="hint">{dateTime(s.startsAt)} · {s.durationMin} min · starts {until(s.startsAt)}</small>
                      {s.description ? <p className="hint">{s.description}</p> : null}
                    </div>
                    <div className="mod-side"><a className="btn btn-sm btn-primary" href={s.meetUrl} target="_blank" rel="noopener noreferrer">Join</a></div>
                  </div>
                ))}
              </div>
            ) : <p className="hint">No upcoming sessions.</p>}
            {past.length ? (
              <section>
                <p className="eyebrow" style={{ marginBottom: "0.6rem" }}>Earlier</p>
                <div className="list">
                  {past.map((s) => (
                    <div key={s.id} className="mod" style={{ opacity: 0.7 }}>
                      <div className="mod-main"><b>{s.title}</b><small className="hint">{dateTime(s.startsAt)}{s.status === "cancelled" ? " · cancelled" : ""}</small></div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        )}
      </section>

      <section className="mcol" data-active={tab === "assignments"}>
        <p className="eyebrow mcol-h">Assignments</p>
        {assignments.loading ? <div className="center"><Spinner /></div> : !assignments.data?.assignments.length ? (
          <div className="empty"><span className="ic"><ClipboardList size={28} /></span><h3>No assignments</h3><p>Assignments for this module will appear here when your instructor publishes them.</p></div>
        ) : (
          <div className="list">
            {assignments.data.assignments.map((a) => (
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
        )}
      </section>
      </div>

      </div>

      {viewing ? <MaterialViewer material={viewing} onClose={() => setViewing(null)} /> : null}
    </div>
  );
}
