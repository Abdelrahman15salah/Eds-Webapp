"use client";

import Link from "next/link";
import { MonitorPlay } from "lucide-react";
import type { ManagedModule } from "@/lib/teaching";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";

export default function TeachingPage() {
  const { data, loading, error } = useFetch<{ modules: ManagedModule[] }>("/modules");
  const byCourse = new Map<string, { title: string; modules: ManagedModule[] }>();
  for (const m of data?.modules ?? []) {
    const g = byCourse.get(m.course.id) ?? { title: m.course.title, modules: [] };
    g.modules.push(m);
    byCourse.set(m.course.id, g);
  }
  return (
    <div className="stack">
      <PageHead eyebrow="Teaching" title="My modules">The modules you teach. Open one to manage its materials, live sessions, assignments and students.</PageHead>
      {error ? <Alert>Could not load your modules.</Alert> : null}
      {loading ? <div className="center"><Spinner /></div> : byCourse.size === 0 ? (
        <div className="empty"><span className="ic"><MonitorPlay size={28} /></span><h3>No modules yet</h3><p>When the Academy assigns you to a module it shows up here.</p></div>
      ) : [...byCourse.entries()].map(([id, g]) => (
        <section key={id} className="stack" style={{ gap: "0.7rem" }}>
          <p className="eyebrow">{g.title}</p>
          <div className="list">
            {g.modules.map((m) => (
              <Link key={m.id} href={`/app/academy/teaching/${m.id}`} className="mod" style={{ color: "inherit" }}>
                <span className="mod-n">{m.order}</span>
                <div className="mod-main"><b>{m.title}</b>{m.description ? <p className="hint">{m.description}</p> : null}</div>
                <div className="mod-side"><span className="badge">{m.status}</span><span className="btn btn-sm btn-primary">Manage</span></div>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
