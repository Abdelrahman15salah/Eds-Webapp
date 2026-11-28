"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Bell, CalendarClock, CheckCircle2, ClipboardCheck, CreditCard, FlaskConical, ShieldAlert } from "lucide-react";
import { dateTime, money } from "@/lib/api";
import { attentionItems } from "@/lib/admin";
import { until, type Order, type Session } from "@/lib/academy";
import { useAuth } from "@/lib/auth";
import { nextStep, type LabCase } from "@/lib/lab";
import type { Section } from "@/lib/nav";
import { useFetch } from "@/lib/useFetch";
import { StatusBadge } from "./lab/Status";

// A side panel on wide screens: what needs you, what is coming up and your latest notifications, for the area you are in.
// It refreshes every minute and whenever a notification is read, and is hidden on screens too narrow for it.

function Card({ icon: Icon, title, children, href, hrefLabel }: { icon: React.ComponentType<{ size?: number }>; title: string; children: React.ReactNode; href?: string; hrefLabel?: string }) {
  return (
    <section className="rail-card">
      <div className="rail-head">
        <p className="eyebrow"><Icon size={13} /> {title}</p>
        {href ? <Link href={href}>{hrefLabel ?? "See all"}</Link> : null}
      </div>
      {children}
    </section>
  );
}

// Re-fetches on a timer and when notifications change.
function useLive<T>(path: string | null) {
  const f = useFetch<T>(path);
  const { reload } = f;
  useEffect(() => {
    if (!path) return;
    const t = setInterval(() => !document.hidden && reload(), 60_000); // not while the tab is in the background
    window.addEventListener("eds:notifications-changed", reload);
    return () => {
      clearInterval(t);
      window.removeEventListener("eds:notifications-changed", reload);
    };
  }, [path, reload]);
  return f;
}

type Note = { id: string; title: string; body: string; read: boolean; createdAt: string };

function Notes() {
  const { data } = useLive<{ notifications: Note[] }>("/notifications?limit=5");
  const list = data?.notifications ?? [];
  return (
    <Card icon={Bell} title="Notifications" href="/app/notifications">
      {list.length === 0 ? (
        <p className="rail-empty">You are all caught up.</p>
      ) : (
        <ul className="rail-list">
          {list.map((n) => (
            <li key={n.id} data-unread={!n.read}>
              <Link href="/app/notifications">
                <b>{n.title}</b>
                <small>{n.body.slice(0, 80)}{n.body.length > 80 ? "…" : ""}</small>
                <small className="when">{dateTime(n.createdAt)}</small>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Sessions() {
  const { data } = useLive<{ sessions: Session[] }>("/sessions?when=upcoming&limit=3");
  const list = (data?.sessions ?? []).filter((s) => s.status === "scheduled");
  return (
    <Card icon={CalendarClock} title="Up next" href="/app/academy/sessions">
      {list.length === 0 ? (
        <p className="rail-empty">No live sessions scheduled.</p>
      ) : (
        <ul className="rail-list">
          {list.map((s) => (
            <li key={s.id}>
              <Link href={`/app/academy/learning/${s.courseId}/${s.moduleId}`}>
                <b>{s.title}</b>
                <small>{dateTime(s.startsAt)}</small>
                <small className="when">starts {until(s.startsAt)}</small>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function AcademyStudent() {
  const { data } = useLive<{ orders: Order[] }>("/orders?status=pending&limit=3");
  const orders = data?.orders ?? [];
  return (
    <>
      <Sessions />
      {orders.length ? (
        <Card icon={CreditCard} title="Waiting for payment" href="/app/academy/orders">
          <ul className="rail-list">
            {orders.map((o) => (
              <li key={o.id} data-unread="true">
                <Link href={`/app/academy/orders/${o.id}`}>
                  <b>{o.number}</b>
                  <small>{money(o.total, o.currency)}</small>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}

function AcademyInstructor() {
  const { data } = useLive<{ pagination: { total: number } }>("/submissions?status=submitted&limit=1");
  const waiting = data?.pagination.total ?? 0;
  return (
    <>
      <Card icon={ClipboardCheck} title="To grade" href="/app/academy/grading" hrefLabel="Open queue">
        {waiting ? (
          <Link href="/app/academy/grading" className="rail-big"><b>{waiting}</b><span>{waiting === 1 ? "piece of work is" : "pieces of work are"} waiting for a grade</span></Link>
        ) : (
          <p className="rail-empty"><CheckCircle2 size={14} /> Nothing waiting.</p>
        )}
      </Card>
      <Sessions />
    </>
  );
}

function LabRail({ designer }: { designer: boolean }) {
  const { data } = useLive<{ cases: LabCase[] }>(designer ? "/lab/cases?scope=all&limit=30" : "/lab/cases?limit=30");
  const all = data?.cases ?? [];
  const list = designer ? all.filter((c) => !["completed", "cancelled"].includes(c.status)) : all.filter((c) => nextStep(c) !== null);
  return (
    <Card icon={FlaskConical} title={designer ? "Assigned to you" : "Needs you"} href={designer ? "/app/lab/assigned" : "/app/lab/cases"}>
      {list.length === 0 ? (
        <p className="rail-empty">{designer ? "No open cases." : "Nothing needs you right now."}</p>
      ) : (
        <ul className="rail-list">
          {list.slice(0, 5).map((c) => (
            <li key={c.id} data-unread={!designer}>
              <Link href={designer ? `/app/lab/assigned/${c.id}` : c.status === "draft" ? `/app/lab/new?draft=${c.id}` : `/app/lab/cases/${c.id}`}>
                <b>{c.number} · {c.patient}</b>
                {designer ? <StatusBadge status={c.status} /> : <small>{nextStep(c)}</small>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

type Dash = Parameters<typeof attentionItems>[0];
function AdminRail() {
  const { data } = useLive<Dash>("/admin/dashboard?days=7");
  const items = data ? attentionItems(data) : [];
  return (
    <Card icon={ShieldAlert} title="Needs your attention" href="/app/admin" hrefLabel="Dashboard">
      {!data ? (
        <p className="rail-empty">Loading…</p>
      ) : items.length === 0 ? (
        <p className="rail-empty"><CheckCircle2 size={14} /> All clear.</p>
      ) : (
        <ul className="rail-list">
          {items.map((a) => (
            <li key={a.text} data-unread="true">
              <Link href={a.href} className="rail-count"><b>{a.n}</b><span>{a.text}</span></Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function Rail({ section }: { section: Section }) {
  const { has } = useAuth();
  return (
    <aside className="rail" aria-label="At a glance">
      {section === "academy" ? (has("Student") ? <AcademyStudent /> : has("Instructor") ? <AcademyInstructor /> : <Sessions />) : null}
      {section === "lab" ? <LabRail designer={has("LabStaff") && !has("Student")} /> : null}
      {section === "admin" ? <AdminRail /> : null}
      <Notes />
    </aside>
  );
}
