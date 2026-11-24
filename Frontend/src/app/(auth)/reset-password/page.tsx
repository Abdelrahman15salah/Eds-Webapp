"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import { Alert, Field, PasswordRules, passwordValid } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mismatch = confirm.length > 0 && confirm !== password;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/auth/reset-password", { token, newPassword: password });
      router.replace("/signin?reset=1");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not change the password. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AuthShell eyebrow="Account help" title="Link not valid">
        <Alert>This reset link is incomplete. Open the link from your email again, or ask for a new one.</Alert>
        <Link href="/forgot-password" className="btn btn-primary btn-block">
          Ask for a new link
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell eyebrow="Account help" title="Choose a new password" subtitle="You will be signed out of every device.">
      {error ? (
        <Alert>
          {error} <Link href="/forgot-password" style={{ textDecoration: "underline" }}>Ask for a new link</Link>
        </Alert>
      ) : null}
      <form onSubmit={submit} noValidate>
        <Field label="New password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordRules value={password} />
        <Field label="Confirm password" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} error={mismatch ? "The passwords do not match." : undefined} />
        <button className="btn btn-primary btn-block" disabled={busy || !passwordValid(password) || password !== confirm}>
          {busy ? "Saving…" : "Change password"}
        </button>
      </form>
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
