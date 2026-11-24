"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { api } from "@/lib/api";

// Tells the server a page was opened, so the admin dashboard can show visits. The server stores no raw address.
// Ids in the address are replaced so "most visited pages" shows /app/lab/cases/:id, not one line per case.
export default function VisitTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname.startsWith("/app/admin")) return; // the owner looking at the dashboard is not a visit
    const path = pathname.replace(/[a-f0-9]{24}/gi, ":id");
    api.post("/analytics/visit", { path }).catch(() => {});
  }, [pathname]);
  return null;
}
