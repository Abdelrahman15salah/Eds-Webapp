"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { defaultSection } from "@/components/AppShell";
import { visibleSections } from "@/lib/nav";
import { Spinner } from "@/components/ui";

// /app has no page of its own: it sends people to the area they used last, or the one their role is about.
export default function AppHome() {
  const router = useRouter();
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return;
    let target = defaultSection(user.roles);
    try {
      const last = localStorage.getItem("eds.section");
      if (last && visibleSections(user.roles).some((s) => s.id === last)) target = last as typeof target;
    } catch {
      /* private mode */
    }
    router.replace(`/app/${target}`);
  }, [user, router]);
  return (
    <div className="center">
      <Spinner />
    </div>
  );
}
