"use client";

import { type CourseDetail } from "@/lib/academy";
import { useFetch } from "@/lib/useFetch";
import CourseCard from "./CourseCard";

// One course the student owns (all of it or some modules), with how far along they are.
export default function MyCourseCard({ id, modulesOwned }: { id: string; modulesOwned: number | "all" }) {
  const { data } = useFetch<{ course: CourseDetail }>(`/courses/${id}`);
  const progress = useFetch<{ modulesCompleted: number }>(`/courses/${id}/progress`).data;
  if (!data) return <div className="sk sk-card" />;
  const c = data.course;
  const open = modulesOwned === "all" ? c.modules.length : modulesOwned;
  return <CourseCard c={c} href={`/app/academy/learning/${c.id}`} badge={`${progress?.modulesCompleted ?? 0} of ${open} modules done`} />;
}
