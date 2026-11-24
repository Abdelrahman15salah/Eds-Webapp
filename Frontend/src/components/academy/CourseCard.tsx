import Link from "next/link";
import { GraduationCap } from "lucide-react";
import { money } from "@/lib/api";
import type { CourseLite } from "@/lib/academy";

// A course as a card: picture, category, title, who teaches it, and the price of the full course.
export default function CourseCard({ c, badge, href }: { c: CourseLite; badge?: string; href?: string }) {
  return (
    <Link href={href ?? `/app/academy/courses/${c.id}`} className="course">
      <div className="course-pic" style={c.thumbnailUrl ? { backgroundImage: `url("${c.thumbnailUrl}")` } : undefined}>
        {!c.thumbnailUrl ? <GraduationCap size={34} /> : null}
        {badge ? <span className="badge course-badge">{badge}</span> : null}
      </div>
      <div className="course-body">
        {c.category ? <small className="eyebrow">{c.category}</small> : null}
        <h3>{c.title}</h3>
        {c.instructors.length ? <p className="hint">With {c.instructors.map((i) => i.name).join(", ")}</p> : null}
        <p className="course-price">
          <small>Full course</small>
          <b className="gold">{money(c.price, c.currency)}</b>
        </p>
      </div>
    </Link>
  );
}
