"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

// A thin gold line across the top that starts the moment a link to another page is clicked and finishes when
// the new page is on screen, so navigation never feels like nothing happened.
export default function RouteProgress() {
  const bar = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    clearTimeout(timer.current);
    el.style.transition = "width 0.25s ease, opacity 0.4s ease 0.2s";
    el.style.width = "100%";
    el.style.opacity = "0";
    timer.current = setTimeout(() => {
      el.style.transition = "none";
      el.style.width = "0";
    }, 700);
  }, [pathname]);

  useEffect(() => {
    const start = (e: MouseEvent) => {
      const el = bar.current;
      const a = e.target instanceof Element ? e.target.closest("a") : null;
      if (!el || !a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      clearTimeout(timer.current);
      el.style.transition = "none";
      el.style.opacity = "1";
      el.style.width = "0";
      void el.offsetWidth; // restart the transition from zero
      el.style.transition = "width 8s cubic-bezier(0.1, 0.6, 0.2, 1)";
      el.style.width = "85%";
    };
    document.addEventListener("click", start);
    return () => document.removeEventListener("click", start);
  }, []);

  return <div ref={bar} className="route-bar" aria-hidden="true" />;
}
