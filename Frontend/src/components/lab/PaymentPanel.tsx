"use client";

import { CheckCircle2 } from "lucide-react";
import { dateTime, money } from "@/lib/api";
import type { LabCase } from "@/lib/lab";
import { Alert } from "../ui";
import PaymentFlow from "../pay/PaymentFlow";

// The price of a lab case and how to pay for it. The paying itself is shared with course orders (PaymentFlow).
export default function PaymentPanel({ c, reload }: { c: LabCase; reload: () => void }) {
  const total = c.pricing.approvedTotal;
  return (
    <section className="card card-gold" aria-label="Price and payment">
      <p className="eyebrow">Price and payment</p>

      <div className="price-big">
        {c.pricing.priceApproved ? (
          <>
            <b className="gold">{money(total, c.currency)}</b>
            <small>Approved by EDS</small>
          </>
        ) : (
          <>
            <b>{c.pricing.estimate === null ? "To be confirmed" : money(c.pricing.estimate, c.currency)}</b>
            <small>Estimate. EDS will confirm the price.</small>
          </>
        )}
      </div>

      {c.pricing.lines.length ? (
        <div className="quote-lines">
          {c.pricing.lines.map((l, i) => (
            <div key={i} className="qline">
              <span>
                {l.service}
                <small>
                  {l.units} × {money(l.unitPrice, c.currency)}
                </small>
              </span>
              <b>{money(l.amount, c.currency)}</b>
            </div>
          ))}
          {c.pricing.rushAmount ? (
            <div className="qline">
              <span>
                Rush case<small>+{c.pricing.rushPercent}%</small>
              </span>
              <b>{money(c.pricing.rushAmount, c.currency)}</b>
            </div>
          ) : null}
        </div>
      ) : null}

      {c.payment.paid ? (
        <Alert kind="ok">
          <CheckCircle2 size={16} style={{ display: "inline", verticalAlign: "-3px" }} /> Paid{c.payment.method && c.payment.method !== "free" ? ` by ${c.payment.method.replace("_", " ")}` : ""}
          {c.payment.paidAt ? ` on ${dateTime(c.payment.paidAt)}` : ""}.
        </Alert>
      ) : c.status === "draft" ? (
        <p className="hint">Send the case to get the price confirmed.</p>
      ) : c.status === "cancelled" ? (
        <p className="hint">This case was cancelled.</p>
      ) : !c.pricing.priceApproved ? (
        <p className="hint">EDS is checking your case. You will be notified when the price is approved, and you can pay then.</p>
      ) : c.payment.payable ? (
        <>
          <p className="hint" style={{ margin: "1rem 0" }}>
            {c.pricing.paymentTiming === "on_delivery"
              ? "You can pay now or when the design is delivered. Your final files unlock once the case is paid."
              : "Pay now so work can start. Your final files unlock once the case is paid."}
          </p>
          <PaymentFlow currency={c.currency} checkoutPath={`/lab/cases/${c.id}/checkout`} listPath={`/lab/cases/${c.id}/payments`} onChanged={reload} />
        </>
      ) : null}
    </section>
  );
}
