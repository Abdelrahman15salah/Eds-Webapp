"use client";

import Link from "next/link";
import { BookOpen } from "lucide-react";
import { useOwned, type CourseDetail } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import { Alert, PageHead, Spinner } from "@/components/ui";
import CourseCard from "@/components/academy/CourseCard";

// One course the student owns (all of it or some modules), with how far along they are.
function Mine({ id, modulesOwned }: { id: string; modulesOwned: number | "all" }) {
  const { data } = useFetch<{ course: CourseDetail }>(`/courses/${id}`);
  const progress = useFetch<{ modulesCompleted: number }>(`/courses/${id}/progress`).data;
  if (!data) return <div className="card" style={{ minHeight: 220 }}><Spinner /></div>;
  const c = data.course;
  const total = c.modules.length;
  const open = modulesOwned === "all" ? total : modulesOwned;
  return <CourseCard c={c} href={`/app/academy/learning/${c.id}`} badge={`${progress?.modulesCompleted ?? 0} of ${open} modules done`} />;
}

export default function LearningPage() {
  const { owned, loading, error } = useOwned();
  const ids = [...owned.courseIds];
  return (
    <div className="stack">
      <PageHead eyebrow="Academy" title="My learning">
        The courses and modules you own. Open one to study its materials, join live sessions and do assignments.
      </PageHead>
      {error ? <Alert>Could not load your courses.</Alert> : null}
      {loading ? (
        <div className="center"><Spinner /></div>
      ) : ids.length === 0 ? (
        <div className="empty">
          <span className="ic"><BookOpen size={28} /></span>
          <h3>Nothing here yet</h3>
          <p>Once you buy a course or a module, it opens here.</p>
          <div style={{ marginTop: "1.4rem" }}><Link href="/app/academy/courses" className="btn btn-primary">Browse courses</Link></div>
        </div>
      ) : (
        <div className="courses">
          {ids.map((id) => (
            <Mine key={id} id={id} modulesOwned={owned.fullCourses.has(id) ? "all" : owned.enrollments.filter((e) => e.course.id === id && e.scope === "module").length} />
          ))}
        </div>
      )}
    </div>
  );
}
