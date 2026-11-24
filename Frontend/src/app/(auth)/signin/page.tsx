"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import { Alert, Field } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

// Only ever send people to a page inside the app after signing in.
const safeNext = (n: string | null) => (n && n.startsWith("/app") && !n.startsWith("//") ? n : "/app");

const GOOGLE_ERRORS: Record<string, string> = {
  ACCOUNT_EXISTS: "An account with this email already exists. Sign in with your email and password.",
  GOOGLE_ACCESS_DENIED: "Google sign-in was cancelled.",
  GOOGLE_EMAIL_UNVERIFIED: "Your Google email is not verified.",
};

function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, signIn } = useAuth();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unverified, setUnverified] = useState(false);
  const [resent, setResent] = useState(false);
  const googleError = params.get("auth_error");
  const reset = params.get("reset") === "1";
  const verified = params.get("verified") === "1";

  useEffect(() => {
    if (user) router.replace(next);
  }, [user, next, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setUnverified(false);
    try {
      await signIn(email.trim(), password);
      router.replace(next);
    } catch (err) {
      if (err instanceof ApiError && err.code === "EMAIL_NOT_VERIFIED") setUnverified(true);
      else setError(err instanceof ApiError ? err.message : "Could not sign in. Please try again.");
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

  return (
    <AuthShell eyebrow="Welcome back" title="Sign in" subtitle="Use your EDS account to open the Lab and the Academy.">
      {verified ? <Alert kind="ok">Your email is confirmed. You can sign in now.</Alert> : null}
      {reset ? <Alert kind="ok">Your password was changed. Sign in with the new one.</Alert> : null}
      {googleError ? <Alert>{GOOGLE_ERRORS[googleError] ?? "Google sign-in did not work. Please try again."}</Alert> : null}
      {error ? <Alert>{error}</Alert> : null}
      {unverified ? (
        <Alert kind="info">
          Please confirm your email address first. We sent you a link when you signed up.{" "}
          {resent ? (
            <b>A new link is on its way.</b>
          ) : (
            <button type="button" onClick={resend} style={{ background: "none", border: 0, padding: 0, color: "inherit", textDecoration: "underline", cursor: "pointer" }}>
              Send it again
            </button>
          )}
        </Alert>
      ) : null}
      <form onSubmit={submit} noValidate>
        <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@clinic.com" />
        <Field label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <button className="btn btn-primary btn-block" disabled={busy || !email || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <div className="divider">or</div>
      <a className="btn btn-block" href="/auth/google">
        Continue with Google
      </a>
      <div className="auth-links">
        <Link href="/forgot-password">Forgot your password?</Link>
        <span>
          New here? <Link href="/signup">Create an account</Link>
        </span>
      </div>
    </AuthShell>
  );
}

export default function SignInPage() {
  return (
    <Suspense>
      <SignInForm />
    </Suspense>
  );
}
