"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { Alert, Field, PageHead, Spinner } from "@/components/ui";

const EMPTY = { organization: "", recipient: "", phone: "", governorate: "", city: "", street: "", unit: "", maps: "", instructions: "" };
type Form = typeof EMPTY;

export default function AddressPage() {
  const [form, setForm] = useState<Form>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .get<{ address: Partial<Form> | null }>("/lab/address")
      .then((d) => {
        if (!alive) return;
        if (d.address) setForm({ ...EMPTY, ...Object.fromEntries(Object.entries(d.address).filter(([k]) => k in EMPTY)) });
        setLoaded(true);
      })
      .catch(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, []);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const ready = form.organization.trim() && form.recipient.trim() && form.phone.trim() && form.governorate.trim() && form.city.trim() && form.street.trim();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.put("/lab/address", Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()])));
      setMsg({ kind: "ok", text: "Your delivery address was saved. New cases with physical delivery will use it." });
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof ApiError ? err.message : "Could not save the address." });
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return <div className="center"><Spinner /></div>;

  return (
    <div className="stack">
      <PageHead eyebrow="Lab" title="Delivery address">
        Where we send physical items. A case keeps the address it was sent with, so changing it here does not affect cases you already sent.
      </PageHead>
      <form className="card" onSubmit={save} noValidate style={{ maxWidth: 760 }}>
        {msg ? <Alert kind={msg.kind}>{msg.text}</Alert> : null}
        <div className="grid grid-2" style={{ gap: "0 1.2rem" }}>
          <Field label="Clinic or laboratory" value={form.organization} onChange={set("organization")} autoComplete="organization" />
          <Field label="Recipient" value={form.recipient} onChange={set("recipient")} autoComplete="name" />
          <Field label="Phone / WhatsApp" value={form.phone} onChange={set("phone")} autoComplete="tel" placeholder="+20 100 123 4567" />
          <Field label="Governorate" value={form.governorate} onChange={set("governorate")} placeholder="e.g. Cairo" />
          <Field label="City / district" value={form.city} onChange={set("city")} />
          <Field label="Street address" value={form.street} onChange={set("street")} autoComplete="street-address" />
          <Field label="Building / floor / unit" value={form.unit} onChange={set("unit")} />
          <Field label="Google Maps link (optional)" value={form.maps} onChange={set("maps")} placeholder="https://maps.app.goo.gl/…" />
        </div>
        <label className="field">
          <span>Delivery instructions (optional)</span>
          <textarea className="input" rows={3} value={form.instructions} onChange={set("instructions")} placeholder="e.g. Call before arriving, reception on floor 2" />
        </label>
        <button className="btn btn-primary" disabled={busy || !ready}>{busy ? "Saving…" : "Save address"}</button>
      </form>
    </div>
  );
}
