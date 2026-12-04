"use client";

import type { PriceInput } from "@/lib/pricing";

// The two prices of a course or module: what visitors from Egypt pay (EGP) and what visitors from other countries pay (USD).
export default function PriceFields({ value, onChange, primary, label = "Price" }: { value: PriceInput; onChange: (v: PriceInput) => void; primary?: "EGP" | "USD"; label?: string }) {
  return (
    <div className="grid grid-2">
      <label className="field">
        <span>{label} in Egypt (EGP)</span>
        <input className="input" inputMode="decimal" value={value.egp} onChange={(e) => onChange({ ...value, egp: e.target.value })} placeholder="6000" />
      </label>
      <label className="field">
        <span>{label} elsewhere (USD)</span>
        <input className="input" inputMode="decimal" value={value.usd} onChange={(e) => onChange({ ...value, usd: e.target.value })} placeholder={primary === "USD" ? "120" : "Optional"} />
      </label>
    </div>
  );
}
