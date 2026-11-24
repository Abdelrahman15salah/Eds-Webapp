"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, XCircle } from "lucide-react";
import { useSearchParams } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import { Alert, Field, Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

function Verify() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<"working" | "ok" | "bad">(token ? "working" : "bad");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [resent, setResent] = useState(false);
  const ran = useRef(false);

  useEffect(() => {
    if (!token || ran.current) return; // a link works once, so never send it twice
    ran.current = true;
    api
      .post("/auth/verify-email", { token })
      .then(() => setState("ok"))
      .catch((e) => {
        setMessage(e instanceof ApiError ? e.message : "Something went wrong.");
        setState("bad");
      });
  }, [token]);

  async function resend(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post("/auth/resend-verification", { email: email.trim() });
      setResent(true);
    } catch {
      setMessage("Could not send the email. Please try again in a minute.");
    }
  }

  if (state === "working") {
    return (
      <AuthShell eyebrow="Confirming" title="One moment…">
        <div className="center"><Spinner /></div>
      </AuthShell>
    );
  }
  if (state === "ok") {
    return (
      <AuthShell eyebrow="All set" title="Email confirmed">
        <div className="card card-gold" style={{ textAlign: "center", marginBottom: "1.4rem" }}>
          <CheckCircle2 size={42} color="var(--success)" style={{ margin: "0 auto 1rem" }} />
          <p>Your account is active. You can sign in now.</p>
        </div>
        <Link href="/signin?verified=1" className="btn btn-primary btn-block">
          Sign in
        </Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell eyebrow="Confirming" title="Link not valid">
      <div className="card" style={{ textAlign: "center", marginBottom: "1.4rem" }}>
        <XCircle size={42} color="var(--danger)" style={{ margin: "0 auto 1rem" }} />
        <p>{message || "This link is incomplete."} Links work once and expire after 24 hours.</p>
      </div>
      {resent ? (
        <Alert kind="ok">If that address needs confirming, a new link is on its way.</Alert>
      ) : (
        <form onSubmit={resend}>
          <Field label="Send me a new link" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@clinic.com" />
          <button className="btn btn-primary btn-block" disabled={!/\S+@\S+\.\S+/.test(email)}>
            Send a new link
          </button>
        </form>
      )}
      <div className="auth-links">
        <Link href="/signin">Back to sign in</Link>
      </div>
    </AuthShell>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}
