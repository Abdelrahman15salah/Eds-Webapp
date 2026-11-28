"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/lib/theme";

// Switches between dark and light mode. Shows the mode you would switch TO.
export default function ThemeToggle({ className = "icon-btn" }: { className?: string }) {
  const [theme, toggle] = useTheme();
  const toLight = theme === "dark";
  return (
    <button type="button" className={className} onClick={toggle} aria-label={toLight ? "Switch to light mode" : "Switch to dark mode"} title={toLight ? "Light mode" : "Dark mode"}>
      {toLight ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}
