"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ApiError } from "@/lib/api";
import type { ModuleLite } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "@/components/ui";
import MaterialsTab from "@/components/teaching/MaterialsTab";
import SessionsTab from "@/components/teaching/SessionsTab";
import AssignmentsTab from "@/components/teaching/AssignmentsTab";
import PeopleTab from "@/components/teaching/PeopleTab";

const TABS = [["materials", "Materials"], ["sessions", "Live sessions"], ["assignments", "Assignments"], ["people", "Students & news"]] as const;

// Where an instructor (or the SuperAdmin) runs one module: its content, live classes, assignments and students.
export default function ManageModulePage() {
  const { moduleId } = useParams<{ moduleId: string }>();
  const { data, loading, error } = useFetch<{ module: ModuleLite & { status: string } }>(`/modules/${moduleId}`);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("materials");

  if (loading) return <div className="center"><Spinner /></div>;
  if (error || !data) return <div className="stack"><Link href="/app/academy/teaching" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> My modules</Link><Alert>{error instanceof ApiError && error.status === 404 ? "We could not find this module." : "Could not load this module."}</Alert></div>;
  const m = data.module;

  return (
    <div className="stack">
      <Link href="/app/academy/teaching" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> My modules</Link>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <p className="eyebrow">Module {m.order} · {m.status}</p>
        <h2 style={{ marginTop: "0.5rem" }}>{m.title}</h2>
        {m.description ? <p>{m.description}</p> : null}
      </div>
      <div className="seg" role="group" aria-label="Sections">
        {TABS.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {tab === "materials" ? <MaterialsTab moduleId={m.id} /> : null}
      {tab === "sessions" ? <SessionsTab moduleId={m.id} /> : null}
      {tab === "assignments" ? <AssignmentsTab moduleId={m.id} /> : null}
      {tab === "people" ? <PeopleTab moduleId={m.id} courseId={m.courseId} /> : null}
    </div>
  );
}
