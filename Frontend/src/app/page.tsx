import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import HeaderActions from "@/components/HeaderActions";
import ScrollReveal from "@/components/fx/ScrollReveal";

const LAB = [
  "Describe your case on an interactive tooth chart",
  "Upload your scans: STL, PLY, OBJ, DICOM or zip",
  "See the price before you send it",
  "Review the design in 3D, then approve it or ask for changes",
  "Pay securely and download your final files",
  "Follow delivery all the way to your clinic",
];
const ACADEMY = [
  "Browse courses and modules, buy one or the whole program",
  "Study protected materials and videos at your own pace",
  "Join live sessions with reminders before they start",
  "Complete quizzes and real dental case assignments",
  "Earn Bronze, Silver, Gold or Platinum certificates",
  "Pay by card, Fawry, PayPal, InstaPay or Vodafone Cash",
];
const STEPS = [
  ["Create your account", "Sign up with your email or Google, and confirm your address."],
  ["Choose Academy or Lab", "One account opens both. Switch between them any time."],
  ["Do the work", "Send a case for design, or start learning and join live sessions."],
  ["Pay and receive", "Pay with the method you prefer and get your files or certificate."],
];
const CONTACT = [
  ["Instagram", "https://www.instagram.com/exotic.dental.solutions/"],
  ["WhatsApp", "https://wa.me/201110572228"],
  ["Telegram", "https://t.me/EDS0bot"],
];

export default function Landing() {
  return (
    <div className="land">
      <a href="#main" className="skip">Skip to the content</a>
      <ScrollReveal />
      <header className="wrap land-head">
        <Link href="/" className="brand" aria-label="Exotic Dental Solutions home">
          <Image src="/brand/logo-horizontal.webp" alt="Exotic Dental Solutions" width={1000} height={323} priority style={{ height: 52, width: "auto" }} />
        </Link>
        <nav aria-label="Account">
          <HeaderActions />
        </nav>
      </header>

      <main id="main">
        <section className="wrap hero">
          <Image className="hero-mark" src="/brand/icon.webp" alt="" width={512} height={534} priority />
          <p className="eyebrow">Exotic Dental Solutions</p>
          <h1 style={{ marginTop: "1rem" }}>
            Digital dentistry,
            <br />
            <span className="gold">without the guesswork.</span>
          </h1>
          <p className="lead">
            From digital design to education, one account and one workflow built around precision. Send a case to our designers, or learn
            digital dentistry with live cases and certificates.
          </p>
          <div className="hero-actions">
            <Link href="/signup" className="btn btn-primary">
              Create an account <ArrowRight size={16} />
            </Link>
            <Link href="/signin" className="btn">
              Sign in
            </Link>
          </div>
        </section>

        <section className="wrap section" aria-labelledby="what">
          <div className="section-head" data-reveal>
            <p className="eyebrow">What you can do here</p>
            <h2 id="what">
              Two ways to work <span className="gold">with EDS.</span>
            </h2>
            <p>Sign up once, then choose Lab or Academy from the menu inside the app.</p>
          </div>
          <div className="grid grid-2">
            <article className="card card-gold service" data-reveal data-delay="1">
              <span className="num">01 · LAB</span>
              <h3>Design Solutions</h3>
              <p className="muted">Precision CAD design for crown and bridge, implant prosthetics, mockups, custom abutments, full-arch cases, guides and splints.</p>
              <ul>
                {LAB.map((t) => (
                  <li key={t}>
                    <Check size={18} />
                    {t}
                  </li>
                ))}
              </ul>
              <div className="from">
                <span>
                  From <b className="gold">$4</b> per unit · rush cases available
                </span>
                <Link href="/signup" className="btn btn-sm">
                  Start a case
                </Link>
              </div>
            </article>
            <article className="card card-gold service" data-reveal data-delay="2">
              <span className="num">02 · ACADEMY</span>
              <h3>EDS Academy</h3>
              <p className="muted">Practical, case-driven digital dentistry education built around real workflows, real cases and real skills.</p>
              <ul>
                {ACADEMY.map((t) => (
                  <li key={t}>
                    <Check size={18} />
                    {t}
                  </li>
                ))}
              </ul>
              <div className="from">
                <span>Certificates you can verify online</span>
                <Link href="/signup" className="btn btn-sm">
                  Explore courses
                </Link>
              </div>
            </article>
          </div>
        </section>

        <section className="wrap section" aria-labelledby="how">
          <div className="section-head" data-reveal>
            <p className="eyebrow">How it works</p>
            <h2 id="how">
              Simple from <span className="gold">start to finish.</span>
            </h2>
          </div>
          <ol className="steps">
            {STEPS.map(([title, text], i) => (
              <li key={title} data-reveal data-delay={String(i % 4)}>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="wrap section">
          <div className="cta-band" data-reveal>
            <p className="eyebrow">Start with EDS</p>
            <h2 style={{ margin: "0.8rem 0 1rem" }}>
              Ready to build <span className="gold">your workflow?</span>
            </h2>
            <p className="muted" style={{ marginBottom: "1.8rem" }}>
              Create your account in a minute. It is free to sign up.
            </p>
            <div className="hero-actions" style={{ marginTop: 0 }}>
              <Link href="/signup" className="btn btn-primary">
                Sign up <ArrowRight size={16} />
              </Link>
              <Link href="/signin" className="btn">
                I already have an account
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="wrap land-foot">
        <span>© 2026 Exotic Dental Solutions. From Vision to Restoration.</span>
        <div className="links">
          {CONTACT.map(([label, href]) => (
            <a key={label} href={href} target="_blank" rel="noopener noreferrer">
              {label} ↗
            </a>
          ))}
        </div>
      </footer>
    </div>
  );
}
