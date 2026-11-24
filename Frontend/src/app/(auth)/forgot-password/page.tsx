"use client";

import { useState } from "react";
import Link from "next/link";
import AuthShell from "@/components/AuthShell";
import { Alert, Field } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/auth/forgot-password", { email: email.trim() });
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell eyebrow="Account help" title="Reset your password" subtitle="Enter your email and we will send you a link to choose a new password.">
      {sent ? (
        <Alert kind="ok">If that address belongs to an account, a reset link is on its way. It works once and expires in 1 hour.</Alert>
      ) : (
        <>
          {error ? <Alert>{error}</Alert> : null}
          <form onSubmit={submit} noValidate>
            <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@clinic.com" />
            <button className="btn btn-primary btn-block" disabled={busy || !/\S+@\S+\.\S+/.test(email)}>
              {busy ? "Sending…" : "Send the link"}
            </button>
          </form>
        </>
      )}
      <div className="auth-links">
        <Link href="/signin">Back to sign in</Link>
      </div>
    </AuthShell>
  );
}
