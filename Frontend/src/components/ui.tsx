"use client";

import { useId } from "react";
import { Check, Circle } from "lucide-react";

// A labelled input. Every form field in the app uses this so labels and errors always look and behave the same.
export function Field({ label, hint, error, ...props }: { label: string; hint?: string; error?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <label className="field" htmlFor={id}>
      <span>{label}</span>
      <input id={id} className="input" aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-note` : undefined} {...props} />
      {error ? <small id={`${id}-note`} role="alert" style={{ color: "var(--danger)" }}>{error}</small> : hint ? <small id={`${id}-note`} className="hint">{hint}</small> : null}
    </label>
  );
}

export function Alert({ kind = "error", children }: { kind?: "error" | "ok" | "info"; children: React.ReactNode }) {
  return (
    <div className={`alert alert-${kind}`} role={kind === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

export const passwordChecks = (pw: string) => [
  { ok: pw.length >= 8, text: "At least 8 characters" },
  { ok: /[A-Za-z]/.test(pw), text: "Contains a letter" },
  { ok: /\d/.test(pw), text: "Contains a number" },
];
export const passwordValid = (pw: string) => passwordChecks(pw).every((c) => c.ok);

export function PasswordRules({ value }: { value: string }) {
  return (
    <div className="pw-rules" aria-live="polite">
      {passwordChecks(value).map((c) => (
        <span key={c.text} className={c.ok ? "ok" : ""}>
          {c.ok ? <Check size={12} style={{ display: "inline" }} /> : <Circle size={12} style={{ display: "inline" }} />} {c.text}
        </span>
      ))}
    </div>
  );
}

export function Spinner() {
  return <div className="spinner" role="status" aria-label="Loading" />;
}

export function PageHead({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="page-head">
      {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
    </div>
  );
}

// Grey placeholders that shimmer while a list loads, so the page keeps its shape instead of jumping.
export function CardSkeletons({ count = 6 }: { count?: number }) {
  return (
    <div className="courses" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => <div key={i} className="sk sk-card" />)}
    </div>
  );
}

export function RowSkeletons({ count = 4 }: { count?: number }) {
  return (
    <div className="list" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => <div key={i} className="sk sk-row" />)}
    </div>
  );
}
