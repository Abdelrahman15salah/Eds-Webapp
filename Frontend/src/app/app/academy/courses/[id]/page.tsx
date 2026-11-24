"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Check, GraduationCap, Lock, ShoppingCart } from "lucide-react";
import { ApiError, money } from "@/lib/api";
import { useCart, useOwned, ownsModule, type Access, type CourseDetail } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, Spinner } from "@/components/ui";

export default function CourseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading } = useFetch<{ course: CourseDetail; access?: Access }>(`/courses/${id}`);
  const tiers = useFetch<{ tiers: { minModules: number; percent: number }[] }>("/public/discount-tiers").data?.tiers ?? [];
  const { owned } = useOwned();
  const cart = useCart();
  const [msg, setMsg] = useState("");

  if (loading) return <div className="center"><Spinner /></div>;
  if (error || !data) {
    return (
      <div className="stack">
        <Link href="/app/academy/courses" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> Courses</Link>
        <Alert>{error instanceof ApiError && error.status === 404 ? "We could not find this course." : "Could not load this course."}</Alert>
      </div>
    );
  }

  const c = data.course;
  const full = owned.fullCourses.has(c.id);
  const ownedModules = c.modules.filter((m) => ownsModule(owned, c.id, m.id));
  const inCartCourse = cart.has("course", c.id);

  function addCourse() {
    setMsg(cart.add({ type: "course", id: c.id, courseId: c.id, title: c.title, courseTitle: c.title, price: c.price, currency: c.currency }) ?? "");
  }
  function addModule(m: CourseDetail["modules"][number]) {
    setMsg(cart.add({ type: "module", id: m.id, courseId: c.id, title: m.title, courseTitle: c.title, price: m.price, currency: m.currency }) ?? "");
  }

  return (
    <div className="stack">
      <Link href="/app/academy/courses" className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }}><ArrowLeft size={14} /> Courses</Link>

      <div className="detail">
        <div className="stack">
          <div className="course-hero" style={c.thumbnailUrl ? { backgroundImage: `url("${c.thumbnailUrl}")` } : undefined}>
            {!c.thumbnailUrl ? <GraduationCap size={48} /> : null}
          </div>
          <div className="page-head" style={{ marginBottom: 0 }}>
            {c.category ? <p className="eyebrow">{c.category}</p> : null}
            <h2 style={{ marginTop: "0.5rem" }}>{c.title}</h2>
            {c.instructors.length ? <p>Taught by {c.instructors.map((i) => i.name).join(", ")}</p> : null}
          </div>
          {c.description ? <p style={{ whiteSpace: "pre-wrap", color: "var(--muted)" }}>{c.description}</p> : null}

          <section className="card">
            <h3 style={{ marginBottom: "1rem" }}>Modules ({c.modules.length})</h3>
            {c.modules.length === 0 ? <p className="hint">The modules of this course will appear here.</p> : null}
            <div className="list">
              {c.modules.map((m, i) => {
                const mine = ownsModule(owned, c.id, m.id);
                const inCart = cart.has("module", m.id) || inCartCourse;
                return (
                  <div key={m.id} className="mod">
                    <span className="mod-n">{i + 1}</span>
                    <div className="mod-main">
                      <b>{m.title}{!m.isRequired ? <span className="badge" style={{ marginLeft: 8 }}>Optional</span> : null}</b>
                      {m.description ? <p className="hint">{m.description}</p> : null}
                      {m.instructors.length ? <small className="hint">With {m.instructors.map((p) => p.name).join(", ")}</small> : null}
                    </div>
                    <div className="mod-side">
                      {mine ? (
                        <Link href={`/app/academy/learning/${c.id}/${m.id}`} className="btn btn-sm btn-primary">Open</Link>
                      ) : (
                        <>
                          <b>{money(m.price, m.currency)}</b>
                          <button type="button" className="btn btn-sm" disabled={inCart} onClick={() => addModule(m)}>
                            {inCart ? <><Check size={13} /> In cart</> : <><ShoppingCart size={13} /> Add</>}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <aside className="stack">
          <section className="card card-gold">
            <p className="eyebrow">{full ? "You own this course" : "Full course"}</p>
            {full ? (
              <>
                <p style={{ margin: "0.8rem 0 1.2rem" }} className="muted">Every module of this course, including ones added later, is yours.</p>
                <Link href={`/app/academy/learning/${c.id}`} className="btn btn-primary btn-block">Go to my learning</Link>
              </>
            ) : (
              <>
                <div className="price-big"><b className="gold">{money(c.price, c.currency)}</b><small>All modules, now and later</small></div>
                {msg ? <Alert>{msg}</Alert> : null}
                <button type="button" className="btn btn-primary btn-block" disabled={inCartCourse} onClick={addCourse}>
                  {inCartCourse ? <><Check size={15} /> In your cart</> : <><ShoppingCart size={15} /> Add the full course</>}
                </button>
                {ownedModules.length ? <p className="hint" style={{ marginTop: "0.8rem" }}>You already own {ownedModules.length} module{ownedModules.length === 1 ? "" : "s"}. What you paid for them is credited if you buy the full course.</p> : null}
                {(cart.items.length > 0) ? <Link href="/app/academy/cart" className="btn btn-block" style={{ marginTop: "0.6rem" }}>Go to the cart ({cart.items.length})</Link> : null}
              </>
            )}
          </section>
          {!full && tiers.length ? (
            <section className="card">
              <p className="eyebrow"><Lock size={11} style={{ display: "inline", marginRight: 4 }} /> Save on modules</p>
              <ul className="tiers">
                {tiers.map((t) => <li key={t.minModules}><b>{t.minModules}+</b> modules in one order <span className="gold">{t.percent}% off</span></li>)}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
