"use client";

import { useState } from "react";
import { CalendarClock, Plus } from "lucide-react";
import { api, ApiError, dateTime } from "@/lib/api";
import type { Session } from "@/lib/academy";
import { localToIso } from "@/lib/teaching";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "../ui";

export default function SessionsTab({ moduleId }: { moduleId: string }) {
  const { data, loading, reload } = useFetch<{ sessions: Session[] }>(`/modules/${moduleId}/sessions`);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ title: "", description: "", startsAt: "", durationMin: "60", meetUrl: "" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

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

  const create = () => run(async () => {
    if (!f.startsAt) throw new Error("Pick a start date and time.");
    await api.post(`/modules/${moduleId}/sessions`, { title: f.title.trim(), ...(f.description.trim() ? { description: f.description.trim() } : {}), startsAt: localToIso(f.startsAt), durationMin: Number(f.durationMin), meetUrl: f.meetUrl.trim() });
    setAdding(false);
    setF({ title: "", description: "", startsAt: "", durationMin: "60", meetUrl: "" });
  });

  return (
    <div className="stack" style={{ gap: "1rem" }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <p className="hint">Students get a notification and reminders for every session you schedule.</p>
        {!adding ? <button type="button" className="btn btn-sm btn-primary" onClick={() => setAdding(true)}><Plus size={14} /> Schedule session</button> : null}
      </div>
      {problem ? <Alert>{problem}</Alert> : null}
      {adding ? (
        <section className="card card-gold">
          <p className="eyebrow">New live session</p>
          <label className="field" style={{ marginTop: "1rem" }}><span>Title</span><input className="input" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={150} /></label>
          <label className="field"><span>Description (optional)</span><input className="input" value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} /></label>
          <div className="grid grid-2">
            <label className="field"><span>Starts</span><input className="input" type="datetime-local" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} /></label>
            <label className="field"><span>Minutes</span><input className="input" inputMode="numeric" value={f.durationMin} onChange={(e) => set("durationMin", e.target.value)} /></label>
          </div>
          <label className="field"><span>Meeting link</span><input className="input" type="url" placeholder="https://meet.google.com/…" value={f.meetUrl} onChange={(e) => set("meetUrl", e.target.value)} /></label>
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={create}>{busy ? "Saving…" : "Schedule"}</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </section>
      ) : null}
      {loading ? <div className="center"><Spinner /></div> : !data?.sessions.length ? (
        <div className="empty"><span className="ic"><CalendarClock size={28} /></span><h3>No sessions</h3><p>Schedule a live class and your students are told about it.</p></div>
      ) : (
        <div className="list">
          {data.sessions.map((s) => (
            <div key={s.id} className="mod" style={s.status === "cancelled" ? { opacity: 0.55 } : undefined}>
              <span className="file-ic"><CalendarClock size={18} /></span>
              <div className="mod-main"><b>{s.title}</b><small className="hint">{dateTime(s.startsAt)} · {s.durationMin} min{s.status === "cancelled" ? " · cancelled" : ""}</small></div>
              <div className="mod-side">
                {s.status === "scheduled" ? <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => { if (confirm(`Cancel "${s.title}"? Students will be told.`)) void run(() => api.post(`/sessions/${s.id}/cancel`)); }}>Cancel</button> : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
