"use client";

import Link from "next/link";
import { notFound, usePathname } from "next/navigation";
import { Hammer } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { NAV, SECTIONS, findNavItem, sectionOf, visibleNav } from "@/lib/nav";
import { PageHead } from "@/components/ui";

// Overview of an area (its tiles), or a "coming next" page for a screen that is not built yet.
// A real page placed in its own folder always takes over from this one.
export default function SectionPage() {
  const pathname = usePathname();
  const { user } = useAuth();
  const section = sectionOf(pathname);
  if (!section || !user) return notFound();
  const meta = SECTIONS.find((s) => s.id === section)!;
  const found = findNavItem(pathname);
  if (!found) return notFound();
  const { item } = found;
  const first = user.name.split(" ")[0];

  if (item.href === NAV[section][0].href) {
    const tiles = visibleNav(section, user.roles).filter((i) => i.href !== item.href);
    return (
      <div className="stack">
        <PageHead eyebrow={meta.label} title={`Welcome, ${first}`}>
          {meta.tagline}.
        </PageHead>
        <div className="grid grid-3">
          {tiles.map((t) => (
            <Link key={t.href} href={t.href} className="tile">
              <span className="ic">
                <t.icon size={22} />
              </span>
              <h3>{t.label}</h3>
              <p>{t.description}</p>
            </Link>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <PageHead eyebrow={meta.label} title={item.label}>
        {item.description}
      </PageHead>
      <div className="empty">
        <span className="ic">
          <Hammer size={28} />
        </span>
        <h3>Coming next</h3>
        <p>This screen is being built. Everything behind it already works on the server, so it will appear here soon.</p>
      </div>
    </div>
  );
}
