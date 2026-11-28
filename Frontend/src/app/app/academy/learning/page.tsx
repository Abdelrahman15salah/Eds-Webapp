"use client";

import Link from "next/link";
import { BookOpen } from "lucide-react";
import { useOwned } from "@/lib/academy";
import { Alert, CardSkeletons, PageHead } from "@/components/ui";
import MyCourseCard from "@/components/academy/MyCourseCard";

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
        <CardSkeletons count={3} />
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
            <MyCourseCard key={id} id={id} modulesOwned={owned.fullCourses.has(id) ? "all" : owned.enrollments.filter((e) => e.course.id === id && e.scope === "module").length} />
          ))}
        </div>
      )}
    </div>
  );
}
