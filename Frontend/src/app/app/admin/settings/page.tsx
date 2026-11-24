"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";

type Msg = { kind: "ok" | "error"; text: string } | null;
const fail = (e: unknown) => (e instanceof ApiError ? e.message : "Could not save. Please try again.");

// ---------- discount tiers ----------
type Tier = { minModules: string; percent: string };

function Tiers() {
  const { data, loading, error, reload } = useFetch<{ tiers: { minModules: number; percent: number }[] }>("/settings/discount-tiers");
  const [rows, setRows] = useState<Tier[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  if (loading) return <div className="center" style={{ minHeight: 120 }}><Spinner /></div>;
  if (error || !data) return <Alert>Could not load the discount tiers.</Alert>;
  const list: Tier[] = rows ?? data.tiers.map((t) => ({ minModules: String(t.minModules), percent: String(t.percent) }));
  const set = (i: number, patch: Partial<Tier>) => setRows(list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const parsed = list.map((r) => ({ minModules: Number(r.minModules), percent: Number(r.percent) }));
  const problem =
    parsed.some((t) => !Number.isInteger(t.minModules) || t.minModules < 2 || t.minModules > 100) ? "Modules must be a whole number from 2 to 100." :
    parsed.some((t) => !Number.isInteger(t.percent) || t.percent < 1 || t.percent > 100) ? "Discounts must be a whole number from 1 to 100." :
    new Set(parsed.map((t) => t.minModules)).size !== parsed.length ? "Two rows have the same number of modules." : "";

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await api.put("/settings/discount-tiers", { tiers: parsed });
      setRows(null);
      setMsg({ kind: "ok", text: "Discounts saved. They apply to new carts." });
      reload();
    } catch (e) {
      setMsg({ kind: "error", text: fail(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h3 style={{ marginBottom: "0.3rem" }}>Course discounts</h3>
      <p className="hint" style={{ marginBottom: "1rem" }}>The more modules a student buys in one order, the bigger the discount. The highest tier they reach applies to every module in the order.</p>
      {msg ? <Alert kind={msg.kind}>{msg.text}</Alert> : null}
      {problem ? <Alert>{problem}</Alert> : null}
      <div className="list" style={{ marginBottom: "1rem" }}>
        {list.length === 0 ? <p className="hint">No discounts are set, so every module is sold at its list price.</p> : null}
        {list.map((r, i) => (
          <div key={i} className="row">
            <span className="muted">From</span>
            <input className="input cell" style={{ width: 80 }} inputMode="numeric" value={r.minModules} onChange={(e) => set(i, { minModules: e.target.value })} aria-label="Number of modules" />
            <span className="muted">modules:</span>
            <input className="input cell" style={{ width: 80 }} inputMode="numeric" value={r.percent} onChange={(e) => set(i, { percent: e.target.value })} aria-label="Percent off" />
            <span className="muted">% off</span>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => setRows(list.filter((_, j) => j !== i))} aria-label="Remove this tier"><Trash2 size={13} /></button>
          </div>
        ))}
      </div>
      <div className="row">
        <button type="button" className="btn btn-sm" disabled={list.length >= 10} onClick={() => setRows([...list, { minModules: "", percent: "" }])}><Plus size={13} /> Add a tier</button>
        <button type="button" className="btn btn-primary" disabled={busy || Boolean(problem) || rows === null} onClick={save}>{busy ? "Saving…" : "Save discounts"}</button>
      </div>
    </section>
  );
}

// ---------- transfer payment details ----------
type Manual = { enabled: boolean; account: string; note: string };
const METHOD_NAMES: Record<string, string> = { instapay: "InstaPay", vodafone_cash: "Vodafone Cash", bank_transfer: "Bank transfer" };

function Methods() {
  const { data, loading, error, reload } = useFetch<{ methods: Record<string, Manual> }>("/settings/payment-methods");
  const [edits, setEdits] = useState<Record<string, Manual> | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  if (loading) return <div className="center" style={{ minHeight: 120 }}><Spinner /></div>;
  if (error || !data) return <Alert>Could not load the payment methods.</Alert>;
  const m = edits ?? data.methods;
  const patch = (k: string, p: Partial<Manual>) => setEdits({ ...m, [k]: { ...m[k], ...p } });
  const bad = Object.entries(m).find(([, v]) => v.enabled && !v.account.trim());

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await api.put("/settings/payment-methods", { methods: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { enabled: v.enabled, account: v.account.trim(), note: v.note.trim() }])) });
      setEdits(null);
      setMsg({ kind: "ok", text: "Saved. Customers now see these details when they pay by transfer." });
      reload();
    } catch (e) {
      setMsg({ kind: "error", text: fail(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h3 style={{ marginBottom: "0.3rem" }}>Payment by transfer</h3>
      <p className="hint" style={{ marginBottom: "1rem" }}>Where customers send money for InstaPay, Vodafone Cash or a bank transfer. A method appears to customers only when it is switched on and has an account. Card, Fawry and PayPal are set up on the server.</p>
      {msg ? <Alert kind={msg.kind}>{msg.text}</Alert> : null}
      {bad ? <Alert>Add the account or number for {METHOD_NAMES[bad[0]]}, or switch it off.</Alert> : null}
      <div className="stack" style={{ gap: "1rem" }}>
        {Object.keys(METHOD_NAMES).map((k) => (
          <div key={k} className="bridge">
            <label className="check" style={{ marginBottom: "0.8rem" }}>
              <input type="checkbox" checked={m[k]?.enabled ?? false} onChange={(e) => patch(k, { enabled: e.target.checked })} />
              <b>{METHOD_NAMES[k]}</b>
            </label>
            <div className="grid grid-2" style={{ gap: "0 1rem" }}>
              <label className="field" style={{ marginBottom: 0 }}>
                <span>Account, number or IBAN</span>
                <input className="input" value={m[k]?.account ?? ""} onChange={(e) => patch(k, { account: e.target.value })} maxLength={200} />
              </label>
              <label className="field" style={{ marginBottom: 0 }}>
                <span>Note for the customer</span>
                <input className="input" value={m[k]?.note ?? ""} onChange={(e) => patch(k, { note: e.target.value })} maxLength={500} placeholder="e.g. Write the payment reference in the transfer note" />
              </label>
            </div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: "1rem" }}>
        <button type="button" className="btn btn-primary" disabled={busy || Boolean(bad) || edits === null} onClick={save}>{busy ? "Saving…" : "Save payment details"}</button>
      </div>
    </section>
  );
}

// ---------- certificates ----------
function Certificates() {
  const { data, loading, error, reload } = useFetch<{ mode: "auto" | "approval" }>("/settings/certificates");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  if (loading) return <div className="center" style={{ minHeight: 100 }}><Spinner /></div>;
  if (error || !data) return <Alert>Could not load the certificate setting.</Alert>;

  async function choose(mode: "auto" | "approval") {
    setBusy(true);
    setMsg(null);
    try {
      await api.put("/settings/certificates", { mode });
      setMsg({ kind: "ok", text: "Saved." });
      reload();
    } catch (e) {
      setMsg({ kind: "error", text: fail(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h3 style={{ marginBottom: "0.3rem" }}>Certificates</h3>
      <p className="hint" style={{ marginBottom: "1rem" }}>What happens when a student qualifies for a certificate.</p>
      {msg ? <Alert kind={msg.kind}>{msg.text}</Alert> : null}
      <div className="options">
        <label className="check">
          <input type="radio" name="cert" checked={data.mode === "auto"} disabled={busy} onChange={() => choose("auto")} />
          <span><b>Issue automatically</b><small>The certificate is issued the moment the student qualifies. You can still revoke one.</small></span>
        </label>
        <label className="check">
          <input type="radio" name="cert" checked={data.mode === "approval"} disabled={busy} onChange={() => choose("approval")} />
          <span><b>I approve each one</b><small>The certificate waits for your approval before the student can download it.</small></span>
        </label>
      </div>
    </section>
  );
}

export default function SettingsPage() {
  return (
    <div className="stack">
      <PageHead eyebrow="Admin · Money" title="Platform settings">
        Discounts, how customers pay by transfer, and how certificates are issued. Lab prices and rules have their own page.
      </PageHead>
      <Tiers />
      <Methods />
      <Certificates />
    </div>
  );
}
