/* eslint-disable @typescript-eslint/no-explicit-any -- the API helpers hand back loosely typed data, which is what a test wants */
import { expect, request, type APIRequestContext, type Page } from "@playwright/test";

export const PASSWORD = "Passw0rdOk";
export const USERS = {
  admin: "admin@eds.test",
  designer: "designer@eds.test",
  instructor: "instructor@eds.test",
  student: "student@eds.test",
} as const;
export type Who = keyof typeof USERS;

const BASE = "http://localhost:3100";

// A signed-in API client for setting things up or checking results without clicking through the screens.
export class Api {
  private constructor(private ctx: APIRequestContext, private csrf: string) {}

  // `headers` lets a test pretend to be somewhere else, e.g. { "CF-IPCountry": "US" } for a visitor from the United States.
  static async as(who: Who | string, headers?: Record<string, string>): Promise<Api> {
    const ctx = await request.newContext({ baseURL: BASE, extraHTTPHeaders: headers });
    const res = await ctx.post("/auth/login", { data: { email: who in USERS ? USERS[who as Who] : who, password: PASSWORD } });
    expect(res.ok(), `sign in as ${who}`).toBeTruthy();
    const csrf = (await ctx.storageState()).cookies.find((c) => c.name === "csrf_token")?.value ?? "";
    return new Api(ctx, csrf);
  }

  cookies = async () => (await this.ctx.storageState()).cookies;

  private async send<T>(method: "get" | "post" | "patch" | "put" | "delete", path: string, data?: unknown) {
    const res = await this.ctx[method](path, { data, headers: { "X-CSRF-Token": this.csrf } });
    const body = await res.json().catch(() => ({}));
    return { status: res.status(), ok: Boolean(body.success), data: (body.data ?? null) as T, error: body.error as { code: string; message: string } | undefined };
  }
  get = <T = any>(p: string) => this.send<T>("get", p);
  post = <T = any>(p: string, d?: unknown) => this.send<T>("post", p, d ?? {});
  patch = <T = any>(p: string, d?: unknown) => this.send<T>("patch", p, d);
  put = <T = any>(p: string, d?: unknown) => this.send<T>("put", p, d);

  // Like get/post but throws when the server says no, so a broken setup fails loudly.
  async must<T = any>(r: Promise<{ ok: boolean; data: T; error?: { code: string; message: string } }>): Promise<T> {
    const x = await r;
    if (!x.ok) throw new Error(`API call failed: ${x.error?.code} ${x.error?.message}`);
    return x.data;
  }

  // Sends a file to a signed storage link, the way the browser does after asking for one.
  async upload(link: { method?: string; url: string; headers?: Record<string, string> }, data: Buffer) {
    const res = await this.ctx.fetch(link.url, { method: link.method || "PUT", data, headers: link.headers });
    expect(res.ok(), "upload to storage").toBeTruthy();
  }

  dispose = () => this.ctx.dispose();
}

// Signs the browser in by copying the session cookies of an API sign-in (fast, and the sign-in form has its own test).
export async function signInAs(page: Page, who: Who | string) {
  const api = await Api.as(who);
  await page.context().clearCookies();
  await page.context().addCookies(await api.cookies());
  await api.dispose();
}

// The demo course made by the seed script.
export async function demo() {
  const admin = await Api.as("admin");
  const { courses } = await admin.must(admin.get("/courses?limit=100"));
  const course = courses.find((c: { title: string }) => c.title === "Fixed Prosthodontics Essentials");
  const { course: full } = await admin.must(admin.get(`/courses/${course.id}`));
  const student = (await admin.must(admin.get("/users?role=Student&limit=50"))).users.find((u: { email: string }) => u.email === USERS.student);
  await admin.dispose();
  return { courseId: course.id as string, modules: full.modules as { id: string; title: string }[], studentId: student.id as string };
}
