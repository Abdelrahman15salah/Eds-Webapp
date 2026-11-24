"use client";

import { useEffect } from "react";

// Marks [data-reveal] blocks that start below the fold, then lets them rise into view as they are scrolled to.
// Anything already on screen, or on a browser with reduced motion, is left alone.
export default function ScrollReveal() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const items = [...document.querySelectorAll<HTMLElement>("[data-reveal]")].filter((n) => n.getBoundingClientRect().top > window.innerHeight * 0.92);
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            (e.target as HTMLElement).dataset.in = "true";
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    for (const n of items) {
      n.dataset.in = "false";
      io.observe(n);
    }
    return () => io.disconnect();
  }, []);
  return null;
}
