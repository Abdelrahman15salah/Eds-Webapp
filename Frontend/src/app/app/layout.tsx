import type { Metadata } from "next";
import AppShell from "@/components/AppShell";
import "../lab.css";
import "../admin.css";
import "../academy.css";

export const metadata: Metadata = { title: "My EDS", robots: { index: false } };

export default function AppLayout({ children }: LayoutProps<"/app">) {
  return <AppShell>{children}</AppShell>;
}
