"use client";

import { useEffect, useRef, useState } from "react";
import Logo from "./Logo";
import ThemeToggle from "./ThemeToggle";
import Rail from "./Rail";
import { useMedia } from "@/lib/media";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, LogOut, Menu, UserCircle2, X } from "lucide-react";
import { useAuth, type Role } from "@/lib/auth";
import { api } from "@/lib/api";
import { SECTIONS, findNavItem, sectionOf, visibleNav, visibleSections, type Section } from "@/lib/nav";
import { RowSkeletons } from "./ui";

const STORAGE_KEY = "eds.section";

// Where someone lands first: the area their role is about, otherwise the Academy.
export const defaultSection = (roles: Role[]): Section => {
  if (roles.includes("SuperAdmin")) return "admin";
  if (roles.includes("LabStaff") && !roles.includes("Student")) return "lab";
  return "academy";
};

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

function useUnread(enabled: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () => api.get<{ unreadCount: number }>("/notifications/unread-count").then((d) => alive && setCount(d.unreadCount)).catch(() => {});
    load();
    const t = setInterval(() => !document.hidden && load(), 60_000); // not while the tab is in the background
    const onChange = () => load();
    window.addEventListener("eds:notifications-changed", onChange);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener("eds:notifications-changed", onChange);
    };
  }, [enabled]);
  return count;
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, signOut } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const leaving = useRef(false); // set while signing out, so the guard below does not send the person to the sign-in page

  const wide = useMedia("(min-width: 1480px)"); // the side panel only exists on wide screens, so it only loads its data there
  const here = sectionOf(pathname);
  const unread = useUnread(Boolean(user));

  useEffect(() => {
    if (!loading && !user && !leaving.current) router.replace(`/signin?next=${encodeURIComponent(pathname)}`);
  }, [loading, user, pathname, router]);

  // Remember the area so the next visit (and the Account and Notifications pages) stay in it.
  useEffect(() => {
    if (!here) return;
    try {
      localStorage.setItem(STORAGE_KEY, here);
    } catch {
      /* private mode */
    }
  }, [here]);

  const close = () => {
    setOpen(false);
    setMenu(false);
  };

  // Admin pages are for SuperAdmin only.
  useEffect(() => {
    if (user && here === "admin" && !user.roles.includes("SuperAdmin")) router.replace("/app");
  }, [user, here, router]);

  if (loading || !user) {
    // The frame of the app, drawn at once (it is in the page the server sends, before any script runs), so the page never starts as a blank screen.
    return (
      <div className="shell" aria-busy="true" aria-label="Loading">
        <aside className="sidebar">
          <div className="brand"><Logo height={44} /></div>
          <div className="sk" style={{ height: 96, marginBottom: "1.2rem" }} />
          <div className="nav">{Array.from({ length: 7 }, (_, i) => <div key={i} className="sk" style={{ height: 38 }} />)}</div>
        </aside>
        <div className="main">
          <header className="topbar"><div className="sk" style={{ width: 140, height: 20 }} /></header>
          <div className="body"><main className="content"><RowSkeletons count={4} /></main></div>
        </div>
      </div>
    );
  }

  const sections = visibleSections(user.roles);
  let last: string | null = null;
  try {
    last = localStorage.getItem(STORAGE_KEY); // only reached after sign-in, which happens in the browser
  } catch {
    /* private mode */
  }
  const active: Section = here ?? (last && sections.some((s) => s.id === last) ? (last as Section) : defaultSection(user.roles));
  const items = visibleNav(active, user.roles);
  const found = findNavItem(pathname);
  const title = pathname.startsWith("/app/account") ? "Account" : pathname.startsWith("/app/notifications") ? "Notifications" : SECTIONS.find((s) => s.id === active)?.label;

  return (
    <div className="shell">
      <a href="#main" className="skip">Skip to the content</a>
      <div className="scrim" data-open={open} onClick={() => setOpen(false)} />
      <aside id="side-menu" className="sidebar" data-open={open} aria-label="Main menu">
        <Link href="/app" className="brand" aria-label="EDS home">
          <Logo height={44} />
        </Link>

        <nav className="switch" aria-label="Choose an area">
          {sections.map((s) => (
            <Link key={s.id} href={`/app/${s.id}`} aria-current={s.id === active} onClick={close}>
              <s.icon size={18} /> {s.label}
            </Link>
          ))}
        </nav>

        <nav className="nav" aria-label={`${title} menu`}>
          {items.map((i, idx) => {
            const heading = i.group && i.group !== items[idx - 1]?.group ? i.group : null;
            const current = found?.item.href === i.href && found.section === active;
            return (
              <div key={i.href} style={{ display: "contents" }}>
                {heading ? <div className="nav-group">{heading}</div> : null}
                <Link href={i.href} aria-current={current ? "page" : undefined} onClick={close}>
                  <i.icon size={18} /> {i.label}
                </Link>
              </div>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <Link href="/app/account" className="user-chip" aria-label="Open my account" onClick={close}>
            <span className="avatar">{initials(user.name)}</span>
            <div>
              <b>{user.name}</b>
              <small>{user.roles.join(" · ")}</small>
            </div>
          </Link>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen((o) => !o)} aria-label={open ? "Close the menu" : "Open the menu"} aria-expanded={open} aria-controls="side-menu">
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
          <h1>{title}</h1>
          <span className="spacer" />
          <ThemeToggle />
          <Link href="/app/notifications" className="icon-btn" onClick={close} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
            <Bell size={18} />
            {unread > 0 ? <span className="dot">{unread > 99 ? "99+" : unread}</span> : null}
          </Link>
          <div className="menu-wrap">
            <button className="icon-btn" onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu} aria-label="Account menu">
              <span className="avatar" style={{ width: 32, height: 32, fontSize: "0.8rem" }}>{initials(user.name)}</span>
            </button>
            {menu ? (
              <div className="menu" role="menu">
                <div className="who">
                  <b>{user.name}</b>
                  <br />
                  <small>{user.email}</small>
                </div>
                <Link href="/app/account" role="menuitem" onClick={close}>
                  <UserCircle2 size={16} /> My account
                </Link>
                <button
                  role="menuitem"
                  onClick={async () => {
                    leaving.current = true;
                    await signOut();
                    router.replace("/");
                  }}
                >
                  <LogOut size={16} /> Sign out
                </button>
              </div>
            ) : null}
          </div>
        </header>
        <div className="body">
          <main className="content" id="main" tabIndex={-1}>{children}</main>
          {wide ? <Rail section={active} /> : null}
        </div>
      </div>
    </div>
  );
}
