"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { dateTime } from "@/lib/api";
import { until, type Session } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";

export default function SessionsPage() {
  const [when, setWhen] = useState<"upcoming" | "past">("upcoming");
  const { data, loading, error } = useFetch<{ sessions: Session[] }>(`/sessions?when=${when}&limit=100`);
  const list = data?.sessions ?? [];
  return (
    <div className="stack">
      <PageHead eyebrow="Academy" title="Live sessions">Your live classes. Join from here when it is time.</PageHead>
      <div className="seg" role="group" aria-label="Which sessions">
        <button type="button" aria-pressed={when === "upcoming"} onClick={() => setWhen("upcoming")}>Upcoming</button>
        <button type="button" aria-pressed={when === "past"} onClick={() => setWhen("past")}>Past</button>
      </div>
      {error ? <Alert>Could not load your sessions.</Alert> : null}
      {loading ? (
        <div className="center"><Spinner /></div>
      ) : list.length === 0 ? (
        <div className="empty"><span className="ic"><CalendarClock size={28} /></span><h3>{when === "upcoming" ? "Nothing scheduled" : "No past sessions"}</h3><p>{when === "upcoming" ? "When an instructor schedules a live class for one of your modules it shows up here." : "Sessions you attended will be listed here."}</p></div>
      ) : (
        <div className="list">
          {list.map((s) => (
            <div key={s.id} className="mod" style={s.status === "cancelled" ? { opacity: 0.6 } : undefined}>
              <span className="file-ic"><CalendarClock size={18} /></span>
              <div className="mod-main">
                <b>{s.title}</b>
                <small className="hint">{dateTime(s.startsAt)} · {s.durationMin} min{when === "upcoming" && s.status === "scheduled" ? ` · starts ${until(s.startsAt)}` : ""}{s.status === "cancelled" ? " · cancelled" : ""}</small>
                <Link href={`/app/academy/learning/${s.courseId}/${s.moduleId}`} className="hint" style={{ textDecoration: "underline" }}>Open the module</Link>
              </div>
              <div className="mod-side">
                {s.status === "scheduled" && when === "upcoming" ? <a className="btn btn-sm btn-primary" href={s.meetUrl} target="_blank" rel="noopener noreferrer">Join</a> : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
