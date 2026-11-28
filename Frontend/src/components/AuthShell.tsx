import Logo from "./Logo";
import ThemeToggle from "./ThemeToggle";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

// The split layout shared by every sign-in related page.
export default function AuthShell({ eyebrow, title, subtitle, children }: { eyebrow: string; title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-side">
        <Link href="/" aria-label="Back to the home page">
          <Logo className="brand" height={56} priority />
        </Link>
        <div>
          <h2>
            Digital dentistry, <span className="gold">without the guesswork.</span>
          </h2>
          <p>One account for the Lab and the Academy. Send cases for design, learn with live cases, and keep everything in one place.</p>
        </div>
        <small className="muted">© 2026 Exotic Dental Solutions</small>
      </aside>
      <main className="auth-main">
        <div className="auth-theme"><ThemeToggle /></div>
        <div className="auth-card">
          <Link href="/" aria-label="Back to the home page">
            <span className="auth-mobile-logo"><Logo height={46} /></span>
          </Link>
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          {subtitle ? <p>{subtitle}</p> : null}
          {children}
          <div className="auth-links" style={{ marginTop: "2rem" }}>
            <Link href="/">
              <ArrowLeft size={14} style={{ display: "inline", verticalAlign: "-2px" }} /> Back to home
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
