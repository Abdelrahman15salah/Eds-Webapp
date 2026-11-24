"use client";

import Link from "next/link";
import { ArrowRight, Award, BookOpen, CalendarClock, ClipboardList, LibraryBig, Receipt } from "lucide-react";
import { dateTime, money } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { until, useOwned, type Order, type Session } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { PageHead } from "@/components/ui";

export default function AcademyOverview() {
  const { user, has } = useAuth();
  const student = has("Student");
  const { owned } = useOwned();
  const sessions = useFetch<{ sessions: Session[] }>("/sessions?when=upcoming&limit=3").data?.sessions ?? [];
  const orders = useFetch<{ orders: Order[] }>(student ? "/orders?limit=20" : null).data?.orders ?? [];
  const unpaid = orders.filter((o) => o.status === "pending");

  return (
    <div className="stack">
      <PageHead eyebrow="Academy" title={`Welcome, ${user?.name.split(" ")[0] ?? ""}`}>
        Courses, live sessions, assignments and certificates in one place.
      </PageHead>

      <div className="grid grid-3">
        <Link href="/app/academy/courses" className="tile"><span className="ic"><LibraryBig size={22} /></span><h3>Courses</h3><p>Browse courses and modules.</p></Link>
        {student ? (
          <>
            <Link href="/app/academy/learning" className="tile"><span className="ic"><BookOpen size={22} /></span><h3>My learning</h3><p>{owned.courseIds.size ? `${owned.courseIds.size} course${owned.courseIds.size === 1 ? "" : "s"} you own` : "Nothing yet"}</p></Link>
            <Link href="/app/academy/assignments" className="tile"><span className="ic"><ClipboardList size={22} /></span><h3>Assignments</h3><p>Quizzes and dental case work.</p></Link>
            <Link href="/app/academy/certificates" className="tile"><span className="ic"><Award size={22} /></span><h3>Certificates</h3><p>Your progress and certificates.</p></Link>
            <Link href="/app/academy/orders" className="tile"><span className="ic"><Receipt size={22} /></span><h3>My orders</h3><p>Purchases and payments.</p></Link>
          </>
        ) : null}
        <Link href="/app/academy/sessions" className="tile"><span className="ic"><CalendarClock size={22} /></span><h3>Live sessions</h3><p>{sessions.length ? `Next ${until(sessions[0].startsAt)}` : "Nothing scheduled"}</p></Link>
      </div>

      {unpaid.length ? (
        <section>
          <p className="eyebrow" style={{ marginBottom: "0.8rem" }}>Needs you</p>
          <div className="list">
            {unpaid.map((o) => (
              <Link key={o.id} href={`/app/academy/orders/${o.id}`} className="note" data-unread="true">
                <span className="pip" />
                <div style={{ flex: 1 }}><b>{o.number}</b><p>Waiting for payment · {money(o.total, o.currency)}</p></div>
                <ArrowRight size={16} color="var(--gold)" />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {sessions.length ? (
        <section>
          <p className="eyebrow" style={{ marginBottom: "0.8rem" }}>Coming up</p>
          <div className="list">
            {sessions.map((s) => (
              <Link key={s.id} href={`/app/academy/learning/${s.courseId}/${s.moduleId}`} className="note">
                <span className="pip" />
                <div style={{ flex: 1 }}><b>{s.title}</b><p>{dateTime(s.startsAt)} · starts {until(s.startsAt)}</p></div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
