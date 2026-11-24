"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, ShieldCheck } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useAuth, type User } from "@/lib/auth";
import { Alert, Field, PageHead, PasswordRules, passwordValid } from "@/components/ui";

function Profile() {
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [phone, setPhone] = useState(user?.phoneNumber ?? "");
  const [emails, setEmails] = useState(user?.emailNotifications ?? true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const d = await api.patch<{ user: User }>("/auth/me", { name: name.trim(), phoneNumber: phone.trim() || null, emailNotifications: emails });
      setUser(d.user);
      setMsg({ kind: "ok", text: "Saved." });
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof ApiError ? err.message : "Could not save." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={save} noValidate>
      <h3 style={{ marginBottom: "1.2rem" }}>Your details</h3>
      {msg ? <Alert kind={msg.kind}>{msg.text}</Alert> : null}
      <Field label="Full name" value={name} onChange={(e) => setName(e.target.value)} required />
      <Field label="Email" value={user?.email ?? ""} disabled hint="Your email cannot be changed here." readOnly />
      <Field label="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+201001234567" hint="International format, digits only after +." />
      <label className="check" style={{ marginBottom: "1.4rem" }}>
        <input type="checkbox" checked={emails} onChange={(e) => setEmails(e.target.checked)} />
        <span>Send me a copy of notifications by email</span>
      </label>
      <button className="btn btn-primary" disabled={busy || name.trim().length < 2}>
        {busy ? "Saving…" : "Save changes"}
      </button>
    </form>
  );
}

function Password() {
  const { user } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const hasPassword = user?.authProviders.includes("local");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/auth/change-password", { currentPassword: current, newPassword: next });
      setCurrent("");
      setNext("");
      setMsg({ kind: "ok", text: "Password changed. Your other devices were signed out." });
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof ApiError ? err.message : "Could not change the password." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={save} noValidate>
      <h3 style={{ marginBottom: "1.2rem" }}>Password</h3>
      {!hasPassword ? (
        <Alert kind="info">You sign in with Google, so there is no password to change.</Alert>
      ) : (
        <>
          {msg ? <Alert kind={msg.kind}>{msg.text}</Alert> : null}
          <Field label="Current password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          <Field label="New password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          <PasswordRules value={next} />
          <button className="btn btn-primary" disabled={busy || !current || !passwordValid(next)}>
            {busy ? "Saving…" : "Change password"}
          </button>
        </>
      )}
    </form>
  );
}

export default function AccountPage() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  async function everywhere() {
    if (!confirm("Sign out of every device, including this one?")) return;
    setBusy(true);
    await api.post("/auth/logout-all").catch(() => {});
    await signOut();
    router.replace("/signin");
  }

  return (
    <div className="stack">
      <PageHead eyebrow="Settings" title="My account">
        Your details, password and security.
      </PageHead>
      <div className="row">
        {user.roles.map((r) => (
          <span key={r} className="badge badge-purple">{r}</span>
        ))}
        {user.emailVerified ? (
          <span className="badge"><ShieldCheck size={12} style={{ marginRight: 4 }} /> Email confirmed</span>
        ) : null}
      </div>
      <div className="grid grid-2">
        <Profile />
        <Password />
      </div>
      <div className="card">
        <h3 style={{ marginBottom: "0.6rem" }}>Sessions</h3>
        <p className="muted" style={{ marginBottom: "1.2rem" }}>Lost a device or used a shared computer? Sign out everywhere.</p>
        <button className="btn btn-danger" onClick={everywhere} disabled={busy}>
          <LogOut size={15} /> Sign out of all devices
        </button>
      </div>
    </div>
  );
}
