"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, RefreshCw } from "lucide-react";
import { dateTime, money } from "@/lib/api";
import { humanAction, uptime } from "@/lib/admin";
import { STATUS_LABEL } from "@/lib/lab";
import { useAuth } from "@/lib/auth";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";
import { COLORS, ChartCard, RankedBars, Stat, TimeChart } from "@/components/charts/Charts";

type Money = { EGP: number; USD: number };
type Dash = {
  generatedAt: string;
  server: { status: string; environment: string; uptimeSeconds: number; memory: { rssMB: number; systemTotalMB: number }; database: { state: string; documents?: number; dataSizeMB?: number }; sinceBoot: { requests: number; serverErrors: number; avgResponseMs: number } };
  traffic: { last7Days: { pageViews: number; uniqueVisitorDays: number }; last30Days: { pageViews: number; uniqueVisitorDays: number; errorRatePct: number }; topPages: { path: string; views: number }[]; daily: { day: string; pageViews: number; uniqueVisitors: number }[] };
  users: { total: number; active: number; byRole: Record<string, number>; newLast7Days: number; newLast30Days: number; activeSessions: number; signupsPerDay: { day: string; count: number }[] };
  catalog: {
    courses: { total: number; published: number; draft: number; archived: number };
    modules: { total: number; published: number };
    assignments: { total: number; waitingForGrading: number };
    certificates: { pending: number; issued: number; revoked: number };
    publishedWithoutInstructors: number;
  };
  sales: {
    orders: { total: number; pending: number; paid: number };
    revenue: { last30Days: { paidOrders: number; revenue: Money }; last7Days: { paidOrders: number; revenue: Money } };
    pending: Record<string, { amount: number; orders: number }>;
    payments: { underReview: number; needsAttention: number };
    topCourses: { courseId: string; title: string; enrollments: number }[];
    revenueDaily: ({ day: string } & Money)[];
  };
  lab: {
    byStatus: Record<string, number>;
    total: number;
    needsAttention: { unassigned: number; awaitingPrice: number; awaitingPayment: number; awaitingDesignApproval: number };
    paidLast30Days: Record<string, { amount: number; cases: number }>;
    openCasesPerDesigner: { id: string; name: string; open: number }[];
  };
  recentActivity: { id: string; action: string; entityType: string; actor: { name: string | null; roles: string[] }; createdAt: string }[];
};

const num = (n: number) => n.toLocaleString("en-US");

export default function AdminDashboard() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useFetch<Dash>("/admin/dashboard?days=30");
  const [currency, setCurrency] = useState<"EGP" | "USD">("EGP");

  if (loading) return <div className="center"><Spinner /></div>;
  if (error || !data) return <Alert>Could not load the dashboard. Please refresh.</Alert>;
  const d = data;

  const lab = d.lab.needsAttention;
  const attention = [
    { n: d.sales.payments.underReview, text: "transfers to review", href: "/app/admin/payments?tab=review" },
    { n: d.sales.payments.needsAttention, text: "payments that need a decision (money that could not be used)", href: "/app/admin/payments?tab=attention" },
    { n: lab.awaitingPrice, text: "lab cases waiting for a price", href: "/app/admin/lab-cases?attention=awaiting_price" },
    { n: lab.unassigned, text: "lab cases without a designer", href: "/app/admin/lab-cases?attention=unassigned" },
    { n: lab.awaitingPayment, text: "lab cases waiting for payment", href: "/app/admin/lab-cases?attention=awaiting_payment" },
    { n: lab.awaitingDesignApproval, text: "designs waiting for the customer to approve", href: "/app/admin/lab-cases?attention=awaiting_design_approval" },
    { n: d.catalog.certificates.pending, text: "certificates waiting for approval", href: "/app/admin/certificates" },
  ].filter((a) => a.n > 0);
  const attentionTotal = attention.reduce((a, b) => a + b.n, 0);
  const open = Object.entries(d.lab.byStatus).filter(([s]) => !["draft", "completed", "cancelled"].includes(s)).reduce((a, [, n]) => a + n, 0);

  const traffic = d.traffic.daily;
  const revenue = d.sales.revenueDaily.map((r) => ({ day: r.day, amount: r[currency] / 100 }));
  const statusRows = Object.entries(d.lab.byStatus).filter(([s]) => s !== "draft").sort((a, b) => b[1] - a[1]).map(([s, n]) => ({ label: STATUS_LABEL[s] ?? s, value: n }));
  const memPct = Math.round((d.server.memory.rssMB / d.server.memory.systemTotalMB) * 100);

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <PageHead eyebrow="Admin" title={`Dashboard`}>
          How the platform is doing, and what needs you, {user?.name.split(" ")[0]}.
        </PageHead>
        <button type="button" className="btn btn-sm" onClick={reload}><RefreshCw size={14} /> Refresh</button>
      </div>

      <div className="stats">
        <Stat label="Revenue, last 30 days" value={money(d.sales.revenue.last30Days.revenue.EGP, "EGP")} sub={`${d.sales.revenue.last30Days.paidOrders} paid course orders`} />
        <Stat label="Revenue, last 30 days" value={money(d.sales.revenue.last30Days.revenue.USD, "USD")} sub={`Lab: ${money(d.lab.paidLast30Days.USD?.amount ?? 0, "USD")} · ${money(d.lab.paidLast30Days.EGP?.amount ?? 0, "EGP")}`} />
        <Stat label="Page views, last 30 days" value={num(d.traffic.last30Days.pageViews)} sub={`${num(d.traffic.last7Days.pageViews)} in the last 7 days`} />
        <Stat label="People" value={num(d.users.total)} sub={`${d.users.newLast30Days} new in 30 days`} />
        <Stat label="Open lab cases" value={num(open)} sub={`${d.lab.total} in total`} href="/app/admin/lab-cases" />
        <Stat label="Needs you" value={num(attentionTotal)} sub={attentionTotal ? "see the list below" : "all clear"} tone={attentionTotal ? "warn" : undefined} />
      </div>

      {attention.length ? (
        <section className="card card-gold">
          <p className="eyebrow">Needs your attention</p>
          <div className="list" style={{ marginTop: "0.9rem" }}>
            {attention.map((a) => (
              <Link key={a.text} href={a.href} className="note" data-unread="true">
                <span className="pip" />
                <div style={{ flex: 1 }}><b>{a.n}</b> {a.text}</div>
                <ArrowRight size={16} color="var(--gold)" />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <ChartCard
        title="Visits"
        subtitle="Page views and visitors per day, last 30 days"
        legend={[{ key: "pageViews", label: "Page views", color: COLORS.gold }, { key: "uniqueVisitors", label: "Visitors", color: COLORS.violet }]}
        table={{ columns: ["Day", "Page views", "Visitors"], rows: traffic.map((t) => [t.day, t.pageViews, t.uniqueVisitors]) }}
      >
        <TimeChart days={traffic} kind="line" series={[{ key: "pageViews", label: "Page views", color: COLORS.gold }, { key: "uniqueVisitors", label: "Visitors", color: COLORS.violet }]} />
      </ChartCard>

      <div className="grid grid-2">
        <ChartCard
          title="Course revenue"
          subtitle={`Paid orders per day in ${currency}, last 30 days`}
          table={{ columns: ["Day", currency], rows: revenue.map((r) => [r.day, r.amount.toFixed(2)]) }}
          right={
            <div className="seg" role="group" aria-label="Currency">
              {(["EGP", "USD"] as const).map((c) => <button key={c} type="button" aria-pressed={currency === c} onClick={() => setCurrency(c)}>{c}</button>)}
            </div>
          }
        >
          <TimeChart days={revenue} kind="column" series={[{ key: "amount", label: "Revenue", color: COLORS.gold }]} unitLabel={currency} format={(n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 })} height={220} />
        </ChartCard>
        <ChartCard
          title="New accounts"
          subtitle="Sign-ups per day, last 30 days"
          table={{ columns: ["Day", "Sign-ups"], rows: d.users.signupsPerDay.map((s) => [s.day, s.count]) }}
        >
          <TimeChart days={d.users.signupsPerDay.map((s) => ({ day: s.day, signups: s.count }))} kind="column" series={[{ key: "signups", label: "Sign-ups", color: COLORS.violet }]} height={220} />
        </ChartCard>
      </div>

      <div className="grid grid-2">
        <section className="card">
          <h3 style={{ marginBottom: "0.2rem" }}>Lab cases by status</h3>
          <p className="hint" style={{ marginBottom: "1rem" }}>Sent cases, drafts not counted</p>
          <RankedBars rows={statusRows} empty="No cases have been sent yet." />
        </section>
        <section className="card">
          <h3 style={{ marginBottom: "0.2rem" }}>Designers&apos; open cases</h3>
          <p className="hint" style={{ marginBottom: "1rem" }}>Cases in work, per designer</p>
          <RankedBars rows={d.lab.openCasesPerDesigner.map((x) => ({ label: x.name, value: x.open }))} empty="No designer has open cases." color={COLORS.gold} />
        </section>
        <section className="card">
          <h3 style={{ marginBottom: "0.2rem" }}>Most popular courses</h3>
          <p className="hint" style={{ marginBottom: "1rem" }}>Active enrollments</p>
          <RankedBars rows={d.sales.topCourses.map((c) => ({ label: c.title, value: c.enrollments }))} empty="No enrollments yet." color={COLORS.gold} />
        </section>
        <section className="card">
          <h3 style={{ marginBottom: "0.2rem" }}>Most visited pages</h3>
          <p className="hint" style={{ marginBottom: "1rem" }}>Page views, last 30 days</p>
          <RankedBars rows={d.traffic.topPages.map((p) => ({ label: p.path, value: p.views }))} empty="No visits recorded yet." />
        </section>
      </div>

      <div className="grid grid-3">
        <section className="card">
          <p className="eyebrow">Academy</p>
          <dl className="kv">
            <dt>Courses</dt><dd>{d.catalog.courses.published} published · {d.catalog.courses.draft} draft</dd>
            <dt>Modules</dt><dd>{d.catalog.modules.total}</dd>
            <dt>Assignments</dt><dd>{d.catalog.assignments.total}</dd>
            <dt>Awaiting grading</dt><dd>{d.catalog.assignments.waitingForGrading}</dd>
            <dt>Certificates</dt><dd>{d.catalog.certificates.issued} issued</dd>
            <dt>Course orders</dt><dd>{d.sales.orders.paid} paid · {d.sales.orders.pending} pending</dd>
          </dl>
          {d.catalog.publishedWithoutInstructors ? <Alert kind="info">{d.catalog.publishedWithoutInstructors} published course(s) have no instructor.</Alert> : null}
        </section>
        <section className="card">
          <p className="eyebrow">People</p>
          <dl className="kv">
            <dt>Active accounts</dt><dd>{d.users.active} of {d.users.total}</dd>
            <dt>Students</dt><dd>{d.users.byRole.Student ?? 0}</dd>
            <dt>Instructors</dt><dd>{d.users.byRole.Instructor ?? 0}</dd>
            <dt>Designers</dt><dd>{d.users.byRole.LabStaff ?? 0}</dd>
            <dt>Admins</dt><dd>{d.users.byRole.SuperAdmin ?? 0}</dd>
            <dt>Signed in now</dt><dd>{d.users.activeSessions} sessions</dd>
          </dl>
        </section>
        <section className="card">
          <p className="eyebrow">Server</p>
          <dl className="kv">
            <dt>Status</dt><dd><span className="badge" style={d.server.status === "ok" ? { color: "var(--success)", borderColor: "var(--success)" } : { color: "var(--danger)", borderColor: "var(--danger)" }}>{d.server.status === "ok" ? "Healthy" : "Degraded"}</span></dd>
            <dt>Uptime</dt><dd>{uptime(d.server.uptimeSeconds)}</dd>
            <dt>Memory</dt><dd>{d.server.memory.rssMB} MB ({memPct}%)</dd>
            <dt>Database</dt><dd>{d.server.database.state}{d.server.database.dataSizeMB !== undefined ? ` · ${d.server.database.dataSizeMB} MB` : ""}</dd>
            <dt>Requests</dt><dd>{num(d.server.sinceBoot.requests)} since start</dd>
            <dt>Errors · speed</dt><dd>{d.server.sinceBoot.serverErrors} · {d.server.sinceBoot.avgResponseMs} ms</dd>
          </dl>
        </section>
      </div>

      <section className="card">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: "1rem" }}>
          <h3>Recent activity</h3>
          <Link href="/app/admin/audit" className="muted" style={{ fontSize: "0.85rem" }}>Full audit log →</Link>
        </div>
        {d.recentActivity.length === 0 ? (
          <p className="hint">Nothing has been changed yet.</p>
        ) : (
          <ol className="events">
            {d.recentActivity.map((a) => (
              <li key={a.id}>
                <span>{humanAction(a.action)} <small className="hint">by {a.actor.name ?? "someone"}</small></span>
                <small>{dateTime(a.createdAt)}</small>
              </li>
            ))}
          </ol>
        )}
        <p className="hint" style={{ marginTop: "1rem" }}>Updated {dateTime(d.generatedAt)}</p>
      </section>
    </div>
  );
}
