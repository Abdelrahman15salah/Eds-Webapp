"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShoppingCart, Trash2 } from "lucide-react";
import { api, ApiError, money } from "@/lib/api";
import { useCart, type Order, type Quote } from "@/lib/academy";
import { Alert, PageHead } from "@/components/ui";

export default function CartPage() {
  const router = useRouter();
  const cart = useCart();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const body = { items: cart.items.map((i) => (i.type === "course" ? { courseId: i.id } : { moduleId: i.id })) };
  const key = JSON.stringify(body);

  // The server prices the cart: discounts and the credit for modules you already paid for.
  useEffect(() => {
    if (!cart.items.length) return;
    let alive = true;
    api
      .post<{ quote: Quote }>("/orders/quote", JSON.parse(key))
      .then((d) => {
        if (!alive) return;
        setQuote(d.quote);
        setProblem("");
      })
      .catch((e) => {
        if (!alive) return;
        setQuote(null);
        setProblem(e instanceof ApiError ? e.message : "Could not price your cart.");
      });
    return () => {
      alive = false;
    };
  }, [key, cart.items.length]);

  async function place() {
    setBusy(true);
    setProblem("");
    try {
      const d = await api.post<{ order: Order }>("/orders", body);
      cart.clear();
      router.push(`/app/academy/orders/${d.order.id}`);
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "Could not place the order.");
      setBusy(false);
    }
  }

  const shown = cart.items.length ? quote : null;
  const currency = cart.items[0]?.currency ?? "EGP";

  return (
    <div className="stack">
      <PageHead eyebrow="Academy" title="Your cart">
        Check what you are buying. Prices, discounts and credit are confirmed by the server.
      </PageHead>

      {cart.items.length === 0 ? (
        <div className="empty">
          <span className="ic"><ShoppingCart size={28} /></span>
          <h3>Your cart is empty</h3>
          <p>Add a full course or single modules from the course pages.</p>
          <div style={{ marginTop: "1.4rem" }}><Link href="/app/academy/courses" className="btn btn-primary">Browse courses</Link></div>
        </div>
      ) : (
        <div className="detail">
          <section className="card">
            <div className="list">
              {cart.items.map((i) => (
                <div key={`${i.type}-${i.id}`} className="mod">
                  <div className="mod-main">
                    <b>{i.title}</b>
                    <small className="hint">{i.type === "course" ? "Full course" : `Module of ${i.courseTitle}`}</small>
                  </div>
                  <div className="mod-side">
                    <b>{money(i.price, i.currency)}</b>
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => cart.remove(i.type, i.id)} aria-label={`Remove ${i.title}`}><Trash2 size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <aside className="card card-gold">
            <p className="eyebrow">Order summary</p>
            {problem ? <div style={{ marginTop: "0.8rem" }}><Alert>{problem}</Alert></div> : null}
            {shown ? (
              <>
                <div className="quote-lines">
                  {shown.items.map((l) => (
                    <div key={`${l.type}-${l.course}-${l.module}`} className="qline">
                      <span>{l.title}<small>{l.discount ? `−${money(l.discount, shown.currency)} discount ` : ""}{l.credit ? `−${money(l.credit, shown.currency)} credit` : ""}</small></span>
                      <b>{money(l.amount, shown.currency)}</b>
                    </div>
                  ))}
                </div>
                <dl className="kv">
                  <dt>Subtotal</dt><dd>{money(shown.subtotal, shown.currency)}</dd>
                  {shown.discountTotal ? (<><dt>Discount ({shown.discountPercent}%)</dt><dd>−{money(shown.discountTotal, shown.currency)}</dd></>) : null}
                  {shown.creditTotal ? (<><dt>Credit for modules you own</dt><dd>−{money(shown.creditTotal, shown.currency)}</dd></>) : null}
                </dl>
                <div className="qtotal"><span>Total</span><b className="gold">{money(shown.total, shown.currency)}</b></div>
                <button type="button" className="btn btn-primary btn-block" disabled={busy || Boolean(problem)} onClick={place}>
                  {busy ? "Placing…" : shown.total === 0 ? "Get it for free" : "Place order and pay"}
                </button>
                <p className="hint" style={{ marginTop: "0.8rem" }}>You choose how to pay on the next screen.</p>
              </>
            ) : !problem ? (
              <p className="hint" style={{ marginTop: "0.8rem" }}>Pricing your cart in {currency}…</p>
            ) : null}
          </aside>
        </div>
      )}
    </div>
  );
}
