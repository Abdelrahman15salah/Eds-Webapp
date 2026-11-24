import {
  Award, BookOpen, CalendarClock, ClipboardCheck, ClipboardList, CreditCard, FilePlus2, FileStack, FlaskConical, GraduationCap,
  Home, Inbox, LayoutDashboard, LibraryBig, MapPin, MonitorPlay, PenTool, Receipt, ScrollText, Settings2, ShoppingCart, Tags, Users, Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "./auth";

export type Section = "academy" | "lab" | "admin";

export type NavItem = {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  roles?: Role[]; // shown to people with ANY of these roles; omit = everyone signed in
  group?: string; // small heading above the item
};

export const SECTIONS: { id: Section; label: string; icon: LucideIcon; tagline: string; roles?: Role[] }[] = [
  { id: "academy", label: "Academy", icon: GraduationCap, tagline: "Courses, live sessions, assignments and certificates" },
  { id: "lab", label: "Lab", icon: FlaskConical, tagline: "Send cases for digital design and follow them to delivery" },
  { id: "admin", label: "Admin", icon: Settings2, tagline: "Run the platform: people, money, content and prices", roles: ["SuperAdmin"] },
];

export const NAV: Record<Section, NavItem[]> = {
  academy: [
    { href: "/app/academy", label: "Overview", description: "Where you stand in the Academy.", icon: Home },
    { href: "/app/academy/courses", label: "Courses", description: "Browse courses and modules and enrol.", icon: LibraryBig },
    { href: "/app/academy/cart", label: "Cart", description: "Courses and modules you picked, ready to order.", icon: ShoppingCart, roles: ["Student"] },
    { href: "/app/academy/learning", label: "My Learning", description: "Open the materials of what you own.", icon: BookOpen, roles: ["Student"] },
    { href: "/app/academy/sessions", label: "Live Sessions", description: "Your upcoming live classes.", icon: CalendarClock, roles: ["Student", "Instructor"] },
    { href: "/app/academy/assignments", label: "Assignments", description: "Quizzes and dental case work.", icon: ClipboardList, roles: ["Student"] },
    { href: "/app/academy/certificates", label: "Certificates", description: "Your certificates and progress.", icon: Award, roles: ["Student"] },
    { href: "/app/academy/orders", label: "My Orders", description: "Purchases and payments.", icon: Receipt, roles: ["Student"] },
    { href: "/app/academy/teaching", label: "My Modules", description: "Materials, sessions and announcements of your modules.", icon: MonitorPlay, roles: ["Instructor"], group: "Teaching" },
    { href: "/app/academy/grading", label: "Grading", description: "Student work waiting for a grade.", icon: ClipboardCheck, roles: ["Instructor"], group: "Teaching" },
  ],
  lab: [
    { href: "/app/lab", label: "Overview", description: "Your cases at a glance.", icon: Home },
    { href: "/app/lab/new", label: "New Case", description: "Describe a case, attach scans and send it.", icon: FilePlus2 },
    { href: "/app/lab/cases", label: "My Cases", description: "Follow your cases, review designs and pay.", icon: FileStack },
    { href: "/app/lab/address", label: "Delivery Address", description: "Where physical deliveries go.", icon: MapPin },
    { href: "/app/lab/assigned", label: "Assigned Cases", description: "Cases waiting for your design work.", icon: PenTool, roles: ["LabStaff"], group: "Designer" },
  ],
  admin: [
    { href: "/app/admin", label: "Dashboard", description: "Visits, sales, cases and what needs attention.", icon: LayoutDashboard },
    { href: "/app/admin/users", label: "Users", description: "People, roles and access.", icon: Users },
    { href: "/app/admin/courses", label: "Courses & Modules", description: "Create and manage the catalog.", icon: LibraryBig, group: "Academy" },
    { href: "/app/admin/orders", label: "Orders & Enrollments", description: "Purchases, grants and access.", icon: Receipt, group: "Academy" },
    { href: "/app/admin/certificates", label: "Certificates", description: "Approve, revoke and review.", icon: Award, group: "Academy" },
    { href: "/app/admin/lab-cases", label: "Lab Cases", description: "Price, assign and follow every case.", icon: Inbox, group: "Lab" },
    { href: "/app/admin/lab-prices", label: "Lab Prices & Rules", description: "Price list, rush and payment timing.", icon: Tags, group: "Lab" },
    { href: "/app/admin/payments", label: "Payments", description: "Transfers to review and money needing attention.", icon: CreditCard, group: "Money" },
    { href: "/app/admin/settings", label: "Platform Settings", description: "Discounts, payment methods and certificates.", icon: Wallet, group: "Money" },
    { href: "/app/admin/audit", label: "Audit Log", description: "Who changed what and when.", icon: ScrollText, group: "System" },
  ],
};

// Which items does this person see in a section?
export const visibleNav = (section: Section, roles: Role[]) =>
  NAV[section].filter((i) => !i.roles || i.roles.some((r) => roles.includes(r)));

export const visibleSections = (roles: Role[]) => SECTIONS.filter((s) => !s.roles || s.roles.some((r) => roles.includes(r)));

export const sectionOf = (pathname: string): Section | null => {
  const m = /^\/app\/(academy|lab|admin)(\/|$)/.exec(pathname);
  return m ? (m[1] as Section) : null;
};

// Pages that belong to a menu item without living under its address.
const ALIASES: [string, string][] = [["/app/academy/students", "/app/academy/teaching"]];

export const findNavItem = (pathname: string) => {
  const section = sectionOf(pathname);
  if (!section) return null;
  const clean = pathname.replace(/\/+$/, "");
  const alias = ALIASES.find(([from]) => clean === from || clean.startsWith(from + "/"));
  const target = alias ? alias[1] : clean;
  // The section's first item (Overview) matches only its own page, so it does not light up for every sub-page.
  const item = [...NAV[section]].sort((a, b) => b.href.length - a.href.length).find((i) => target === i.href || (i.href !== `/app/${section}` && target.startsWith(i.href + "/")));
  return item ? { section, item } : null;
};
