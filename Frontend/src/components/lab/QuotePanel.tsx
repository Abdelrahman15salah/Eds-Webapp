"use client";

import { money } from "@/lib/api";
import type { Currency, Quote } from "@/lib/lab";

// The price as it stands: each service line, rush, and the total. "Pending" when something has no published price.
export default function QuotePanel({ quote, currency, rush }: { quote: Quote | null; currency: Currency; rush: boolean }) {
  return (
    <aside className="card card-gold quote" aria-label="Estimated price">
      <p className="eyebrow">Estimated price</p>
      {!quote || (!quote.lines.length && !quote.unpriced.length) ? (
        <p className="hint" style={{ marginTop: "0.8rem" }}>Choose a restoration, a material and teeth to see the price.</p>
      ) : (
        <>
          <div className="quote-lines">
            {quote.lines.map((l, i) => (
              <div key={i} className="qline">
                <span>
                  {l.service}
                  <small>
                    {l.units} × {money(l.unitPrice, currency)}
                  </small>
                </span>
                <b>{money(l.amount, currency)}</b>
              </div>
            ))}
            {quote.unpriced.map((u) => (
              <div key={u} className="qline">
                <span>
                  {u}
                  <small>EDS confirms the price</small>
                </span>
                <b>—</b>
              </div>
            ))}
            {rush && quote.rushAmount > 0 ? (
              <div className="qline">
                <span>
                  Rush case
                  <small>+{quote.rushPercent}%</small>
                </span>
                <b>{money(quote.rushAmount, currency)}</b>
              </div>
            ) : null}
          </div>
          <div className="qtotal">
            <span>Total</span>
            <b className="gold">{quote.estimate === null ? "To be confirmed" : money(quote.estimate, currency)}</b>
          </div>
          <p className="hint">This is an estimate. EDS confirms the final price before you pay.</p>
        </>
      )}
    </aside>
  );
}
