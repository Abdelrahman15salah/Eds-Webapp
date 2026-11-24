"use client";

import { useState } from "react";
import { Plus, Save } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { toMajor, toMinor } from "@/lib/lab";
import { useFetch } from "@/lib/useFetch";
import { Alert, Field, PageHead, Spinner } from "@/components/ui";

type Service = { id: string; name: string; usd: number; egp: number; unit: "unit" | "arch"; active: boolean };
type Settings = { rushPercent: number; paymentTiming: "before_work" | "on_delivery" };

const valid = (t: string) => t.trim() !== "" && Number.isFinite(toMinor(t)) && toMinor(t) >= 0;

function Row({ s, onSaved }: { s: Service; onSaved: () => void }) {
  const [usd, setUsd] = useState(toMajor(s.usd));
  const [egp, setEgp] = useState(toMajor(s.egp));
  const [unit, setUnit] = useState(s.unit);
  const [active, setActive] = useState(s.active);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = usd !== toMajor(s.usd) || egp !== toMajor(s.egp) || unit !== s.unit || active !== s.active;

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api.patch(`/lab/services/${s.id}`, { usd: toMinor(usd), egp: toMinor(egp), unit, active });
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <tr>
      <td>
        <b>{s.name}</b>
        {error ? <small style={{ color: "var(--danger)" }}>{error}</small> : null}
      </td>
      <td><input className="input cell" inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} aria-label={`${s.name} price in USD`} aria-invalid={!valid(usd) || undefined} /></td>
      <td><input className="input cell" inputMode="decimal" value={egp} onChange={(e) => setEgp(e.target.value)} aria-label={`${s.name} price in EGP`} aria-invalid={!valid(egp) || undefined} /></td>
      <td>
        <select className="input cell" value={unit} onChange={(e) => setUnit(e.target.value as "unit" | "arch")} aria-label={`${s.name} is priced per`}>
          <option value="unit">per tooth</option>
          <option value="arch">per arch</option>
        </select>
      </td>
      <td><label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} aria-label={`${s.name} is on offer`} /></label></td>
      <td>
        <button type="button" className="btn btn-sm btn-primary" disabled={!dirty || busy || !valid(usd) || !valid(egp)} onClick={save}>
          <Save size={13} /> {busy ? "…" : "Save"}
        </button>
      </td>
    </tr>
  );
}

function Prices() {
  const { data, error, loading, reload } = useFetch<{ services: Service[] }>("/lab/services");
  const [name, setName] = useState("");
  const [usd, setUsd] = useState("");
  const [egp, setEgp] = useState("");
  const [unit, setUnit] = useState<"unit" | "arch">("unit");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/lab/services", { name: name.trim(), usd: toMinor(usd), egp: toMinor(egp), unit });
      setName("");
      setUsd("");
      setEgp("");
      setMsg({ kind: "ok", text: "Service added." });
      reload();
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof ApiError ? err.message : "Could not add the service." });
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="center"><Spinner /></div>;
  if (error || !data) return <Alert>Could not load the price list.</Alert>;

  return (
    <section className="card">
      <h3 style={{ marginBottom: "0.4rem" }}>Price list</h3>
      <p className="hint" style={{ marginBottom: "1rem" }}>Prices per tooth or per arch, in whole units (12.50). The material never changes the price. A service that is switched off cannot be ordered, and cases that use it are quoted by hand.</p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Service</th><th>USD</th><th>EGP</th><th>Priced</th><th>On offer</th><th /></tr>
          </thead>
          <tbody>
            {data.services.map((s) => (
              <Row key={`${s.id}-${s.usd}-${s.egp}-${s.unit}-${s.active}`} s={s} onSaved={reload} />
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={add} style={{ marginTop: "1.6rem" }} noValidate>
        <p className="eyebrow" style={{ marginBottom: "0.8rem" }}>Add a service</p>
        {msg ? <Alert kind={msg.kind}>{msg.text}</Alert> : null}
        <div className="grid grid-3" style={{ gap: "0 1rem" }}>
          <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <Field label="USD" inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} />
          <Field label="EGP" inputMode="decimal" value={egp} onChange={(e) => setEgp(e.target.value)} />
        </div>
        <div className="row">
          <select className="input" style={{ width: "auto" }} value={unit} onChange={(e) => setUnit(e.target.value as "unit" | "arch")} aria-label="Priced per">
            <option value="unit">per tooth</option>
            <option value="arch">per arch</option>
          </select>
          <button className="btn" disabled={busy || name.trim().length < 2 || !valid(usd) || !valid(egp)}>
            <Plus size={14} /> Add service
          </button>
        </div>
      </form>
    </section>
  );
}

function Rules() {
  const { data, error, loading, reload } = useFetch<{ settings: Settings }>("/lab/settings");
  const [rush, setRush] = useState<string | null>(null);
  const [timing, setTiming] = useState<Settings["paymentTiming"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  if (loading) return <div className="center"><Spinner /></div>;
  if (error || !data) return <Alert>Could not load the rules.</Alert>;
  const s = data.settings;
  const rushValue = rush ?? String(s.rushPercent);
  const timingValue = timing ?? s.paymentTiming;
  const pct = Number(rushValue);
  const ok = Number.isInteger(pct) && pct >= 0 && pct <= 100;
  const dirty = rushValue !== String(s.rushPercent) || timingValue !== s.paymentTiming;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.put("/lab/settings", { rushPercent: pct, paymentTiming: timingValue });
      setRush(null);
      setTiming(null);
      setMsg({ kind: "ok", text: "Saved. Cases already approved keep the payment timing they had." });
      reload();
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof ApiError ? err.message : "Could not save." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={save} noValidate>
      <h3 style={{ marginBottom: "1rem" }}>Rules</h3>
      {msg ? <Alert kind={msg.kind}>{msg.text}</Alert> : null}
      <Field label="Rush surcharge (%)" inputMode="numeric" value={rushValue} onChange={(e) => setRush(e.target.value)} hint="Added to the subtotal of a case marked rush." error={ok ? undefined : "Enter a whole number from 0 to 100."} />
      <div className="field">
        <span>When does the customer pay?</span>
        <div className="options">
          <label className="check">
            <input type="radio" name="timing" checked={timingValue === "before_work"} onChange={() => setTiming("before_work")} />
            <span><b>Before work starts</b><small>After you approve the price, the customer pays. The designer cannot start until it is paid.</small></span>
          </label>
          <label className="check">
            <input type="radio" name="timing" checked={timingValue === "on_delivery"} onChange={() => setTiming("on_delivery")} />
            <span><b>On delivery</b><small>Work starts at once. The customer sees previews, but the final files unlock only when the case is paid.</small></span>
          </label>
        </div>
      </div>
      <button className="btn btn-primary" disabled={busy || !ok || !dirty}>{busy ? "Saving…" : "Save rules"}</button>
    </form>
  );
}

export default function LabPricesPage() {
  return (
    <div className="stack">
      <PageHead eyebrow="Admin · Lab" title="Prices & rules">
        What each service costs, the rush surcharge, and when customers pay.
      </PageHead>
      <Rules />
      <Prices />
    </div>
  );
}
