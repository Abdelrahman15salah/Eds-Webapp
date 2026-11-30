"use client";

import { useCallback, useSyncExternalStore } from "react";

export type Theme = "light" | "dark";
const KEY = "eds.theme";

// Runs in the page head before anything is drawn, so a visitor who chose light mode never sees a dark flash.
// Without a saved choice the device's own setting decides (and keeps deciding when it changes).
export const THEME_SCRIPT = `(function(){var d=document.documentElement;function set(t){d.dataset.theme=t}try{var s=localStorage.getItem("${KEY}");var m=matchMedia("(prefers-color-scheme: light)");set(s==="light"||s==="dark"?s:(m.matches?"light":"dark"));m.addEventListener("change",function(e){var k=null;try{k=localStorage.getItem("${KEY}")}catch(x){}if(k!=="light"&&k!=="dark")set(e.matches?"light":"dark")})}catch(e){set("dark")}})()`;

const subscribe = (onChange: () => void) => {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
};
const read = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

// The theme the page is showing right now, and a function that switches to the other one and remembers the choice.
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, read, () => "dark" as Theme);
  const toggle = useCallback(() => {
    const next: Theme = read() === "light" ? "dark" : "light";
    const apply = () => {
      document.documentElement.dataset.theme = next;
    };
    // The whole page cross-fades (pictures included) where the browser can; otherwise, or with reduced motion, it switches at once.
    const vt = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition;
    if (vt && !matchMedia("(prefers-reduced-motion: reduce)").matches) vt.call(document, apply);
    else apply();
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* private mode: the choice lasts until the page is closed */
    }
  }, []);
  return [theme, toggle];
}
