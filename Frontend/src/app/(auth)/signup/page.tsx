"use client";

import { useState } from "react";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import AuthShell from "@/components/AuthShell";
import { Alert, Field, PasswordRules, passwordValid } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

export default function SignUpPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [resent, setResent] = useState(false);

  const mismatch = confirm.length > 0 && confirm !== password;
  const ready = name.trim().length >= 2 && /\S+@\S+\.\S+/.test(email) && passwordValid(password) && password === confirm;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      await api.post("/auth/register", { name: name.trim(), email: email.trim(), password });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the account. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    try {
      await api.post("/auth/resend-verification", { email: email.trim() });
      setResent(true);
    } catch {
      setError("Could not send the email. Please try again in a minute.");
    }
  }

  if (done) {
    return (
      <AuthShell eyebrow="One last step" title="Check your email">
        <div className="card card-gold" style={{ textAlign: "center" }}>
          <MailCheck size={40} color="var(--gold-ink)" style={{ margin: "0 auto 1rem" }} />
          <p>
            We sent a confirmation link to <b>{email.trim()}</b>. Click it to activate your account, then sign in.
          </p>
          {error ? <div style={{ marginTop: "1rem" }}><Alert>{error}</Alert></div> : null}
          <p className="hint" style={{ marginTop: "1.2rem" }}>
            {resent ? (
              "A new link is on its way."
            ) : (
              <>
                Nothing arrived?{" "}
                <button type="button" onClick={resend} style={{ background: "none", border: 0, padding: 0, color: "var(--gold-ink-2)", textDecoration: "underline", cursor: "pointer" }}>
                  Send it again
                </button>
              </>
            )}
          </p>
        </div>
        <div style={{ marginTop: "1.4rem" }}>
          <Link href="/signin" className="btn btn-block">
            Go to sign in
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell eyebrow="Join EDS" title="Create your account" subtitle="One account opens the Lab and the Academy.">
      {error ? <Alert>{error}</Alert> : null}
      <form onSubmit={submit} noValidate>
        <Field label="Full name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Dr. Ahmed Hassan" />
        <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@clinic.com" />
        <Field label="Password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordRules value={password} />
        <Field label="Confirm password" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} error={mismatch ? "The passwords do not match." : undefined} />
        <button className="btn btn-primary btn-block" disabled={busy || !ready}>
          {busy ? "Creating…" : "Create account"}
        </button>
      </form>
      <div className="divider">or</div>
      <a className="btn btn-block" href="/auth/google">
        Sign up with Google
      </a>
      <div className="auth-links">
        <span>
          Already have an account? <Link href="/signin">Sign in</Link>
        </span>
      </div>
    </AuthShell>
  );
}
