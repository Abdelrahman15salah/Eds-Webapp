"use client";

import Link from "next/link";
import { ArrowRight, CalendarClock, LibraryBig } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { until, useOwned, type Certificate, type CourseLite, type Order, type Session } from "@/lib/academy";
import type { ManagedModule } from "@/lib/teaching";
import { useFetch } from "@/lib/useFetch";
import { PageHead } from "@/components/ui";
import { Stat } from "@/components/charts/Charts";
import CourseCard from "@/components/academy/CourseCard";
import MyCourseCard from "@/components/academy/MyCourseCard";

const TILES = [
  { href: "/app/academy/courses", icon: LibraryBig, title: "Courses", text: "Browse courses and modules." },
  { href: "/app/academy/sessions", icon: CalendarClock, title: "Live sessions", text: "Upcoming live classes." },
];

function Tiles({ items }: { items: typeof TILES }) {
  return (
    <div className="grid grid-3">
      {items.map((t) => (
        <Link key={t.href} href={t.href} className="tile"><span className="ic"><t.icon size={22} /></span><h3>{t.title}</h3><p>{t.text}</p></Link>
      ))}
    </div>
  );
}

function Student() {
  const { owned } = useOwned();
  const sessions = (useFetch<{ sessions: Session[] }>("/sessions?when=upcoming&limit=3").data?.sessions ?? []).filter((s) => s.status === "scheduled");
  const orders = useFetch<{ orders: Order[] }>("/orders?status=pending&limit=20").data?.orders ?? [];
  const certs = useFetch<{ certificates: Certificate[] }>("/certificates/me").data?.certificates ?? [];
  const catalog = useFetch<{ courses: CourseLite[] }>("/courses?limit=12&sort=title").data?.courses ?? [];
  const mine = [...owned.courseIds];
  const discover = catalog.filter((c) => !owned.courseIds.has(c.id)).slice(0, 4);

  return (
    <>
      <div className="stats">
        <Stat label="Courses you own" value={String(mine.length)} sub={mine.length ? "open them in My learning" : "buy your first one"} href="/app/academy/learning" />
        <Stat label="Certificates" value={String(certs.filter((c) => c.status === "issued").length)} sub="issued so far" href="/app/academy/certificates" />
        <Stat label="Next live session" value={sessions[0] ? until(sessions[0].startsAt) : "None"} sub={sessions[0]?.title ?? "nothing scheduled"} href="/app/academy/sessions" />
        <Stat label="Orders waiting" value={String(orders.length)} sub={orders.length ? "waiting for payment" : "all paid"} tone={orders.length ? "warn" : undefined} href="/app/academy/orders" />
      </div>

      {mine.length ? (
        <section className="stack" style={{ gap: "0.9rem" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <p className="eyebrow">Continue learning</p>
            <Link href="/app/academy/learning" className="more">All my courses <ArrowRight size={13} /></Link>
          </div>
          <div className="courses">
            {mine.slice(0, 4).map((id) => (
              <MyCourseCard key={id} id={id} modulesOwned={owned.fullCourses.has(id) ? "all" : owned.enrollments.filter((e) => e.course.id === id && e.scope === "module").length} />
            ))}
          </div>
        </section>
      ) : null}

      {discover.length ? (
        <section className="stack" style={{ gap: "0.9rem" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <p className="eyebrow">{mine.length ? "More to explore" : "Start here"}</p>
            <Link href="/app/academy/courses" className="more">Browse all <ArrowRight size={13} /></Link>
          </div>
          <div className="courses">{discover.map((c) => <CourseCard key={c.id} c={c} />)}</div>
        </section>
      ) : null}
    </>
  );
}

function Instructor() {
  const mods = useFetch<{ modules: ManagedModule[] }>("/modules").data?.modules ?? [];
  const waiting = useFetch<{ pagination: { total: number } }>("/submissions?status=submitted&limit=1").data?.pagination.total ?? 0;
  const sessions = (useFetch<{ sessions: Session[] }>("/sessions?when=upcoming&limit=3").data?.sessions ?? []).filter((s) => s.status === "scheduled");
  return (
    <>
      <div className="stats">
        <Stat label="Modules you teach" value={String(mods.length)} sub="open one to manage it" href="/app/academy/teaching" />
        <Stat label="Waiting for a grade" value={String(waiting)} sub={waiting ? "dental work handed in" : "all graded"} tone={waiting ? "warn" : undefined} href="/app/academy/grading" />
        <Stat label="Next live session" value={sessions[0] ? until(sessions[0].startsAt) : "None"} sub={sessions[0]?.title ?? "nothing scheduled"} href="/app/academy/sessions" />
      </div>
      {mods.length ? (
        <section className="stack" style={{ gap: "0.9rem" }}>
          <p className="eyebrow">Your modules</p>
          <div className="list">
            {mods.slice(0, 8).map((m) => (
              <Link key={m.id} href={`/app/academy/teaching/${m.id}`} className="mod" style={{ color: "inherit" }}>
                <span className="mod-n">{m.order}</span>
                <div className="mod-main"><b>{m.title}</b><small className="hint">{m.course.title}</small></div>
                <div className="mod-side"><span className="badge">{m.status}</span></div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

export default function AcademyOverview() {
  const { user, has } = useAuth();
  return (
    <div className="stack">
      <PageHead eyebrow="Academy" title={`Welcome, ${user?.name.split(" ")[0] ?? ""}`}>
        Courses, live sessions, assignments and certificates in one place.
      </PageHead>
      {has("Student") ? <Student /> : has("Instructor") ? <Instructor /> : <Tiles items={TILES} />}
    </div>
  );
}
