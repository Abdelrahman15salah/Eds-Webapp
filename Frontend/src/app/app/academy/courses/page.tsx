"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { LibraryBig, Search, ShoppingCart } from "lucide-react";
import { useCart, useOwned, type CourseLite } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";
import CourseCard from "@/components/academy/CourseCard";

export default function CoursesPage() {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const cart = useCart();
  const { owned } = useOwned();

  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);

  const { data, error, loading } = useFetch<{ courses: CourseLite[] }>(`/courses?limit=100&sort=title${search ? `&search=${encodeURIComponent(search)}` : ""}`);
  const all = useMemo(() => data?.courses ?? [], [data]);
  const categories = useMemo(() => [...new Set(all.map((c) => c.category).filter(Boolean) as string[])].sort(), [all]);
  const shown = category ? all.filter((c) => c.category === category) : all;

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <PageHead eyebrow="Academy" title="Courses">
          Choose a whole course, or buy single modules. The more modules you buy at once, the bigger the discount.
        </PageHead>
        <Link href="/app/academy/cart" className="btn btn-sm">
          <ShoppingCart size={14} /> Cart{cart.items.length ? ` (${cart.items.length})` : ""}
        </Link>
      </div>

      <div className="row" style={{ justifyContent: "space-between" }}>
        {categories.length ? (
          <div className="seg" role="group" aria-label="Category">
            <button type="button" aria-pressed={category === ""} onClick={() => setCategory("")}>All</button>
            {categories.map((c) => (
              <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>
            ))}
          </div>
        ) : <span />}
        <label className="search">
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search courses" aria-label="Search courses" />
        </label>
      </div>

      {error ? <Alert>Could not load the courses. Please refresh.</Alert> : null}
      {loading ? (
        <div className="center"><Spinner /></div>
      ) : shown.length === 0 ? (
        <div className="empty">
          <span className="ic"><LibraryBig size={28} /></span>
          <h3>{all.length ? "No courses match" : "No courses yet"}</h3>
          <p>{all.length ? "Try another search or category." : "New courses will appear here as soon as they are published."}</p>
        </div>
      ) : (
        <div className="courses">
          {shown.map((c) => (
            <CourseCard key={c.id} c={c} badge={owned.fullCourses.has(c.id) ? "You own this" : owned.courseIds.has(c.id) ? "Some modules owned" : undefined} />
          ))}
        </div>
      )}
    </div>
  );
}
