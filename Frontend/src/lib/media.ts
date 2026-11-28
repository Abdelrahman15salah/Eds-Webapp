"use client";

import { useSyncExternalStore } from "react";

// True while the window matches a CSS media query (updates when it changes). False on the server and before the first paint.
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", onChange);
      return () => m.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
