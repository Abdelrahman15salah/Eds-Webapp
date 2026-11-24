"use client";

import Link from "next/link";
import { Receipt } from "lucide-react";
import { dateTime, money } from "@/lib/api";
import type { Order } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";

const TONE: Record<string, { c: string; t: string }> = { paid: { c: "var(--success)", t: "Paid" }, pending: { c: "var(--warn)", t: "Waiting for payment" }, cancelled: { c: "var(--danger)", t: "Cancelled" } };

export default function OrdersPage() {
  const { data, error, loading } = useFetch<{ orders: Order[] }>("/orders?limit=100");
  return (
    <div className="stack">
      <PageHead eyebrow="Academy" title="My orders">
        What you bought and what is waiting for payment.
      </PageHead>
      {error ? <Alert>Could not load your orders.</Alert> : null}
      {loading ? (
        <div className="center"><Spinner /></div>
      ) : !data || data.orders.length === 0 ? (
        <div className="empty">
          <span className="ic"><Receipt size={28} /></span>
          <h3>No orders yet</h3>
          <p>When you buy a course or a module, the order appears here.</p>
          <div style={{ marginTop: "1.4rem" }}><Link href="/app/academy/courses" className="btn btn-primary">Browse courses</Link></div>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Order</th><th>What</th><th>Total</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>
              {data.orders.map((o) => {
                const tone = TONE[o.status];
                return (
                  <tr key={o.id}>
                    <td><Link href={`/app/academy/orders/${o.id}`}><b>{o.number}</b></Link></td>
                    <td>{o.items.map((i) => i.title).join(", ")}</td>
                    <td>{money(o.total, o.currency)}</td>
                    <td><span className="badge" style={{ color: tone.c, borderColor: tone.c }}>{tone.t}</span></td>
                    <td>{dateTime(o.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
