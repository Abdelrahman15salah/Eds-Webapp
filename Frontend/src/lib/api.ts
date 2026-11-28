// One place that talks to the EDS API. The website forwards API paths to the server (see next.config.ts),
// so requests are same-origin and the sign-in cookies travel automatically.

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

import { forgetAll, shared } from "./fetchCache";

type Options = { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown };

const csrfToken = () => {
  const m = document.cookie.match(/(?:^|; )csrf_token=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : "";
};

// Sign-in forms must show their own errors; everything else may quietly renew an expired session once.
const NO_RENEW = ["/auth/login", "/auth/register", "/auth/refresh", "/auth/verify-email", "/auth/resend-verification", "/auth/forgot-password", "/auth/reset-password"];

let renewing: Promise<boolean> | null = null;
const renewSession = () =>
  (renewing ??= fetch("/auth/refresh", { method: "POST", credentials: "same-origin", headers: { "X-CSRF-Token": csrfToken() } })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      renewing = null;
    }));

export const SIGNED_OUT_EVENT = "eds:signed-out";

async function send<T>(path: string, { method = "GET", body }: Options, canRenew: boolean): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") headers["X-CSRF-Token"] = csrfToken();
  const res = await fetch(path, { method, headers, credentials: "same-origin", body: body === undefined ? undefined : JSON.stringify(body) });
  let json: { success?: boolean; data?: T; error?: { code: string; message: string; details?: unknown } } | null = null;
  try {
    json = await res.json();
  } catch {
    /* not JSON */
  }
  if (res.ok && json?.success !== false) {
    if (method !== "GET") forgetAll(); // the person changed something: whatever was remembered may be out of date
    return json?.data as T;
  }
  if (res.status === 401 && canRenew && !NO_RENEW.includes(path)) {
    if (await renewSession()) return send<T>(path, { method, body }, false);
    if (typeof window !== "undefined") window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  }
  throw new ApiError(res.status, json?.error?.code ?? "REQUEST_FAILED", json?.error?.message ?? "Something went wrong. Please try again.", json?.error?.details);
}

export const api = {
  get: <T>(path: string) => shared<T>(path, () => send<T>(path, {}, true)), // the same path asked for twice at once is one request
  post: <T>(path: string, body?: unknown) => send<T>(path, { method: "POST", body: body ?? {} }, true),
  put: <T>(path: string, body?: unknown) => send<T>(path, { method: "PUT", body }, true),
  patch: <T>(path: string, body?: unknown) => send<T>(path, { method: "PATCH", body }, true),
  del: <T>(path: string) => send<T>(path, { method: "DELETE" }, true),
};

// Money is stored as whole cents / piasters.
export const money = (minor: number | null | undefined, currency: string) =>
  minor === null || minor === undefined ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2 }).format(minor / 100);

export const dateTime = (iso?: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso)) : "—";
