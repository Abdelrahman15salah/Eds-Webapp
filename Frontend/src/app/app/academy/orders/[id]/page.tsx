"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, XCircle } from "lucide-react";
import { api, ApiError, dateTime, money } from "@/lib/api";
import type { Order } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "@/components/ui";
import PaymentFlow from "@/components/pay/PaymentFlow";

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload } = useFetch<{ order: Order }>(`/orders/${id}`);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  if (loading) return <div className="center"><Spinner /></div>;
  if (error || !data) {
    return (
      <div className="stack">
        <Link href="/app/academy/orders" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> My orders</Link>
        <Alert>{error instanceof ApiError && error.status === 404 ? "We could not find this order." : "Could not load this order."}</Alert>
      </div>
    );
  }
  const o = data.order;

  async function cancel() {
    if (!confirm(`Cancel order ${o.number}?`)) return;
    setBusy(true);
    setProblem("");
    try {
      await api.post(`/orders/${o.id}/cancel`);
      reload();
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "Could not cancel the order.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <Link href="/app/academy/orders" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> My orders</Link>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <p className="eyebrow">{o.number}</p>
        <h2 style={{ marginTop: "0.5rem" }}>Order</h2>
        <p>Placed {dateTime(o.createdAt)}</p>
      </div>
      {problem ? <Alert>{problem}</Alert> : null}

      <div className="detail">
        <section className="card">
          <h3 style={{ marginBottom: "1rem" }}>What you ordered</h3>
          <div className="quote-lines">
            {o.items.map((i, k) => (
              <div key={k} className="qline">
                <span>{i.title}<small>{i.type === "course" ? "Full course" : `Module of ${i.courseTitle}`}{i.discount ? ` · −${money(i.discount, o.currency)} discount` : ""}{i.credit ? ` · −${money(i.credit, o.currency)} credit` : ""}</small></span>
                <b>{money(i.amount, o.currency)}</b>
              </div>
            ))}
          </div>
          <div className="qtotal"><span>Total</span><b className="gold">{money(o.total, o.currency)}</b></div>
        </section>

        <section className="card card-gold">
          <p className="eyebrow">Payment</p>
          {o.status === "paid" ? (
            <>
              <div style={{ margin: "0.8rem 0" }}>
                <Alert kind="ok"><CheckCircle2 size={16} style={{ display: "inline", verticalAlign: "-3px" }} /> Paid{o.paymentMethod && o.paymentMethod !== "free" ? ` by ${o.paymentMethod.replace("_", " ")}` : ""}{o.paidAt ? ` on ${dateTime(o.paidAt)}` : ""}. Your access is open.</Alert>
              </div>
              <Link href={`/app/academy/learning/${o.items[0].courseId}`} className="btn btn-primary btn-block">Start learning</Link>
            </>
          ) : o.status === "cancelled" ? (
            <p className="hint" style={{ marginTop: "0.8rem" }}><XCircle size={15} style={{ display: "inline", verticalAlign: "-3px" }} /> This order was cancelled.</p>
          ) : (
            <>
              <div className="price-big"><b className="gold">{money(o.total, o.currency)}</b><small>Waiting for payment</small></div>
              <PaymentFlow currency={o.currency} checkoutPath={`/orders/${o.id}/checkout`} listPath={`/orders/${o.id}/payments`} onChanged={reload} />
              <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: "1rem" }} disabled={busy} onClick={cancel}>Cancel this order</button>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
