"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useFetch } from "./useFetch";

// ---------- shapes the Academy screens read ----------

export type Person = { id: string; name: string };

export type CourseLite = {
  id: string;
  slug: string | null;
  title: string;
  description: string;
  category: string | null;
  price: number;
  currency: "EGP" | "USD";
  thumbnailUrl: string | null;
  instructors: Person[];
};

export type ModuleLite = {
  id: string;
  courseId: string;
  title: string;
  description: string;
  price: number;
  currency: "EGP" | "USD";
  order: number;
  isRequired: boolean;
  instructors: Person[];
};

export type CourseDetail = CourseLite & { modules: ModuleLite[] };
export type Access = { full: boolean; moduleIds: string[] };

export type Enrollment = {
  id: string;
  scope: "course" | "module";
  course: { id: string; slug: string | null; title: string; status: string };
  module: { id: string; title?: string; order?: number } | null;
  source: "purchase" | "grant";
};

export type QuoteLine = { type: "course" | "module"; course: string; module: string | null; title: string; courseTitle: string; unitPrice: number; discount: number; credit: number; amount: number };
export type Quote = { currency: "EGP" | "USD"; items: QuoteLine[]; subtotal: number; discountPercent: number; discountTotal: number; creditTotal: number; total: number };

export type Order = {
  id: string;
  number: string;
  currency: "EGP" | "USD";
  items: { type: "course" | "module"; courseId: string; moduleId: string | null; title: string; courseTitle: string; unitPrice: number; discount: number; credit: number; amount: number }[];
  subtotal: number;
  discountPercent: number;
  discountTotal: number;
  creditTotal: number;
  total: number;
  status: "pending" | "paid" | "cancelled";
  paymentMethod: string | null;
  paidAt: string | null;
  createdAt: string;
};

export type Material = {
  id: string;
  moduleId: string;
  courseId: string;
  title: string;
  description: string;
  kind: "document" | "image" | "video";
  order: number;
  video?: { status: string; durationSec: number };
  allowDownload?: boolean;
  file?: { originalName: string; mimeType: string; size: number };
  view?: { status: string; pageCount: number };
};

export type Session = { id: string; courseId: string; moduleId: string; title: string; description: string; startsAt: string; endsAt: string; durationMin: number; meetUrl: string; status: "scheduled" | "cancelled" };

export type Standing = { attemptsUsed: number; attemptsLeft: number; bestScore: number | null; passed: boolean; latest: { id: string; attemptNo: number; status: string; score: number | null; passed: boolean | null; late: boolean } | null };

export type Assignment = {
  id: string;
  moduleId: string;
  courseId: string;
  title: string;
  description: string;
  type: "mcq" | "file";
  dueAt: string | null;
  passMark: number;
  maxAttempts: number;
  isRequired: boolean;
  attachments: { id: string; originalName: string; ext: string; size: number; ready: boolean }[];
  questionCount?: number;
  questions?: { id: string; text: string; options: string[] }[];
  mine?: Standing;
};

export type SubmissionFile = { id: string; originalName: string; ext: string; size: number; ready: boolean };
export type Submission = {
  id: string;
  assignmentId: string;
  type: "mcq" | "file";
  attemptNo: number;
  status: "draft" | "submitted" | "graded";
  files: SubmissionFile[];
  score: number | null;
  passed: boolean | null;
  feedback: string | null;
  late: boolean;
  submittedAt: string | null;
  gradedAt: string | null;
  review?: { questionId: string; yourAnswer: number; correctIndex: number; correct: boolean; explanation: string }[];
};

export type ModuleProgress = { moduleId: string; required: number; passed: number; markedComplete: boolean; completed: boolean };

export type Certificate = {
  id: string;
  code: string;
  courseId: string;
  courseTitle: string;
  studentName: string;
  tier: "bronze" | "silver" | "gold" | "platinum";
  modulesCompleted: number;
  modulesTotal: number;
  status: "pending" | "issued" | "revoked";
  issuedAt: string | null;
  verifyUrl: string;
};

export const TIER_LABEL: Record<string, string> = { bronze: "Bronze", silver: "Silver", gold: "Gold", platinum: "Platinum" };

// ---------- what the signed-in student owns ----------

export type Owned = { fullCourses: Set<string>; moduleIds: Set<string>; courseIds: Set<string>; enrollments: Enrollment[] };

export function useOwned() {
  const { data, error, loading, reload } = useFetch<{ enrollments: Enrollment[] }>("/enrollments/me?limit=100");
  const list = data?.enrollments ?? [];
  const owned: Owned = {
    fullCourses: new Set(list.filter((e) => e.scope === "course").map((e) => e.course.id)),
    moduleIds: new Set(list.filter((e) => e.scope === "module" && e.module).map((e) => e.module!.id)),
    courseIds: new Set(list.map((e) => e.course.id)),
    enrollments: list,
  };
  return { owned, loading, error, reload };
}

// Does the student own this module (through a single-module purchase or the whole course)?
export const ownsModule = (o: Owned, courseId: string, moduleId: string) => o.fullCourses.has(courseId) || o.moduleIds.has(moduleId);

// ---------- the cart (kept in this browser) ----------

export type CartItem = { type: "course" | "module"; id: string; title: string; courseTitle: string; courseId: string; price: number; currency: "EGP" | "USD" };

const KEY = "eds.cart";
const listeners = new Set<() => void>();
let cache: { raw: string | null; items: CartItem[] } = { raw: null, items: [] };

const read = (): CartItem[] => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    /* private mode */
  }
  if (raw === cache.raw) return cache.items; // the same array until the cart really changes
  let items: CartItem[] = [];
  try {
    items = raw ? (JSON.parse(raw) as CartItem[]) : [];
  } catch {
    items = [];
  }
  cache = { raw, items };
  return items;
};
const write = (items: CartItem[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* private mode: the cart then only lives until the page reloads */
  }
  listeners.forEach((l) => l());
};
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};
const EMPTY: CartItem[] = [];

export function useCart() {
  const items = useSyncExternalStore(subscribe, read, () => EMPTY);
  const has = useCallback((type: CartItem["type"], id: string) => items.some((i) => i.type === type && i.id === id), [items]);
  // An order has one currency. A full course replaces any of its own modules already in the cart.
  const add = useCallback((item: CartItem): string | null => {
    const now = read();
    if (now.some((i) => i.currency !== item.currency)) return `Your cart is in ${now[0].currency}. Finish or empty it before adding something priced in ${item.currency}.`;
    if (now.some((i) => i.type === item.type && i.id === item.id)) return null;
    const kept = item.type === "course" ? now.filter((i) => !(i.type === "module" && i.courseId === item.id)) : now.filter((i) => !(i.type === "course" && i.id === item.courseId));
    write([...kept, item]);
    return null;
  }, []);
  const remove = useCallback((type: CartItem["type"], id: string) => write(read().filter((i) => !(i.type === type && i.id === id))), []);
  const clear = useCallback(() => write([]), []);
  return { items, has, add, remove, clear };
}

// "2 days", "3 hours", "in 20 minutes": rough countdown for live sessions.
export const until = (iso: string) => {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "now";
  const m = Math.round(ms / 60000);
  if (m < 60) return `in ${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `in ${h} h`;
  return `in ${Math.round(h / 24)} days`;
};
