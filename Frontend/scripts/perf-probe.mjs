// Usage:  node scripts/perf-probe.mjs            (against http://localhost:3200, see PERF_BASE)
// Measures how the website feels to a visitor: for each page, how long until the content is really on screen, how many bytes of
// script, style and pictures it loads, and how many calls it makes to the API. It runs Chrome on a throttled "ordinary 4G phone-ish"
// connection with a slower processor, so a fast development computer does not hide problems.
//
// Measure a PRODUCTION build (npm run build, npm start), never `npm run dev`: the dev server compiles pages on demand and is
// always slower. Needs the demo API running (see Backend/docs/DEVELOPMENT.md) with the demo data (node scripts/seed-demo.js).
import { chromium, request } from "@playwright/test";

const BASE = process.env.PERF_BASE || "http://localhost:3200";
const THROTTLE = process.env.PERF_THROTTLE !== "off";
const NET = { latency: 60, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 }; // about 9 Mbit/s down, 60 ms away
const CPU = 4; // 4x slower than this computer
const API_PATHS = ["auth", "users", "courses", "modules", "materials", "sessions", "assignments", "submissions", "announcements", "notifications", "orders", "payments", "certificates", "enrollments", "students", "settings", "admin", "analytics", "lab", "public", "audit-logs"];
const isApi = (u) => {
  const p = new URL(u);
  return p.origin === new URL(BASE).origin && API_PATHS.includes(p.pathname.split("/")[1]) && !/\.(js|css|png|webp|woff2?)$/.test(p.pathname);
};

async function cookiesFor(email) {
  const ctx = await request.newContext({ baseURL: BASE });
  const res = await ctx.post("/auth/login", { data: { email, password: "Passw0rdOk" } });
  if (!res.ok()) throw new Error(`could not sign in as ${email}: is the demo API running and seeded?`);
  const state = await ctx.storageState();
  const api = async (path) => (await (await ctx.get(path)).json()).data;
  return { cookies: state.cookies, api, dispose: () => ctx.dispose() };
}

// PERF_RUNS=5 measures each page five times and reports the middle result, which smooths out noise.
const RUNS = Number(process.env.PERF_RUNS || 1);
const middle = async (fn) => {
  const all = [];
  for (let i = 0; i < RUNS; i++) all.push(await fn());
  all.sort((a, b) => a.ready - b.ready);
  return all[Math.floor(all.length / 2)];
};

const browser = await chromium.launch({ channel: "chrome" });

async function measure({ label, path, cookies, viewport = { width: 1440, height: 900 } }) {
  const context = await browser.newContext({ viewport, colorScheme: "dark" });
  if (cookies) await context.addCookies(cookies);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  if (THROTTLE) {
    await cdp.send("Network.emulateNetworkConditions", { offline: false, ...NET });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
  }
  const bytes = { script: 0, style: 0, image: 0, font: 0, document: 0, other: 0 };
  const apiCalls = [];
  const types = new Map();
  cdp.on("Network.responseReceived", (e) => types.set(e.requestId, { type: (e.type || "Other").toLowerCase(), url: e.response.url }));
  cdp.on("Network.loadingFinished", (e) => {
    const t = types.get(e.requestId);
    if (!t) return;
    const kind = t.type === "script" ? "script" : t.type === "stylesheet" ? "style" : t.type === "image" ? "image" : t.type === "font" ? "font" : t.type === "document" ? "document" : "other";
    bytes[kind] += e.encodedDataLength;
  });
  page.on("request", (r) => isApi(r.url()) && ["xhr", "fetch"].includes(r.resourceType()) && apiCalls.push({ url: new URL(r.url()).pathname, start: Date.now() }));

  const t0 = Date.now();
  await page.goto(BASE + path, { waitUntil: "commit" });
  // "ready" = the page title area is there and no loading placeholder or spinner is left on screen for a moment
  await page.waitForFunction(() => {
    const h = document.querySelector("main h2, main h1, .hero h1");
    return h && !document.querySelector(".sk, .spinner, [aria-busy=true]") && (window.__quietSince = window.__quietSince ?? performance.now()) && performance.now() - window.__quietSince > 250;
  }, undefined, { timeout: 60000, polling: 50 });
  const ready = Date.now() - t0;
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType("navigation")[0];
    const lcp = performance.getEntriesByType("largest-contentful-paint").at(-1);
    return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), lcp: lcp ? Math.round(lcp.startTime) : null };
  });
  await page.waitForTimeout(300);
  await context.close();
  const kb = (n) => Math.round(n / 1024);
  return { label, ready, ...nav, js: kb(bytes.script), css: kb(bytes.style), img: kb(bytes.image), font: kb(bytes.font), api: apiCalls.length, apiUnique: new Set(apiCalls.map((c) => c.url)).size };
}

// How fast a click inside the app feels (the page code is already loaded).
async function measureClick({ label, from, link, expectHeading, cookies }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  await context.addCookies(cookies);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (THROTTLE) {
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, ...NET });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
  }
  await page.goto(BASE + from, { waitUntil: "load" });
  await page.waitForSelector("main h2", { timeout: 60000 });
  await page.waitForTimeout(800);
  const calls = [];
  page.on("request", (r) => isApi(r.url()) && ["xhr", "fetch"].includes(r.resourceType()) && calls.push(new URL(r.url()).pathname));
  const t0 = Date.now();
  await page.getByRole("link", { name: link, exact: true }).first().click();
  await page.waitForFunction((h) => document.querySelector("main h2")?.textContent?.toLowerCase().includes(h) && !document.querySelector(".sk, .spinner, [aria-busy=true]"), expectHeading, { timeout: 60000, polling: 30 });
  const ms = Date.now() - t0;
  await context.close();
  return { label, ready: ms, api: calls.length };
}

const student = await cookiesFor("student@eds.test");
const admin = await cookiesFor("admin@eds.test");
const demoCourse = (await student.api("/courses?limit=100")).courses.find((c) => c.title === "Fixed Prosthodontics Essentials");
const modules = (await student.api(`/courses/${demoCourse.id}`)).course.modules;

const rows = [];
rows.push(await middle(() => measure({ label: "Landing (signed out)", path: "/" })));
rows.push(await middle(() => measure({ label: "Sign in", path: "/signin" })));
rows.push(await middle(() => measure({ label: "Student: overview", path: "/app/academy", cookies: student.cookies })));
rows.push(await middle(() => measure({ label: "Student: courses", path: "/app/academy/courses", cookies: student.cookies })));
rows.push(await middle(() => measure({ label: "Student: a module", path: `/app/academy/learning/${demoCourse.id}/${modules[0].id}`, cookies: student.cookies })));
rows.push(await middle(() => measure({ label: "Student: Lab overview", path: "/app/lab", cookies: student.cookies })));
rows.push(await middle(() => measure({ label: "Admin: dashboard", path: "/app/admin", cookies: admin.cookies })));
rows.push(await middle(() => measure({ label: "Admin: users", path: "/app/admin/users", cookies: admin.cookies })));
rows.push(await middle(() => measure({ label: "Admin: orders", path: "/app/admin/orders", cookies: admin.cookies })));

const clicks = [];
clicks.push(await middle(() => measureClick({ label: "Click: Overview > Courses", from: "/app/academy", link: "Courses", expectHeading: "courses", cookies: student.cookies })));
clicks.push(await middle(() => measureClick({ label: "Click: Overview > My Learning", from: "/app/academy", link: "My Learning", expectHeading: "my learning", cookies: student.cookies })));
clicks.push(await middle(() => measureClick({ label: "Click: Dashboard > Users (admin)", from: "/app/admin", link: "Users", expectHeading: "people", cookies: admin.cookies })));

await browser.close();
await student.dispose();
await admin.dispose();

console.log(`\nConnection: ${THROTTLE ? "throttled (about 9 Mbit/s, 60 ms away), CPU 4x slower" : "NOT throttled"}.  "ready" = content on screen, no placeholders left. Sizes are what travels over the network, in KB.\n`);
console.log("Page".padEnd(28), "ready".padStart(7), "LCP".padStart(7), "load".padStart(7), "JS".padStart(6), "CSS".padStart(5), "img".padStart(6), "font".padStart(6), "API calls".padStart(10));
for (const r of rows) console.log(r.label.padEnd(28), `${r.ready}ms`.padStart(7), `${r.lcp ?? "-"}`.padStart(7), `${r.load}`.padStart(7), `${r.js}`.padStart(6), `${r.css}`.padStart(5), `${r.img}`.padStart(6), `${r.font}`.padStart(6), `${r.api} (${r.apiUnique})`.padStart(10));
console.log("\nClicks inside the app (page code already loaded):");
for (const c of clicks) console.log(" ", c.label.padEnd(36), `${c.ready}ms`.padStart(7), `${c.api} API calls`);
console.log("");
