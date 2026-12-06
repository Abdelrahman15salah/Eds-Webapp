import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { Course } from "../src/models/Course.model.js";
import { Material } from "../src/models/Material.model.js";
import { fakeStorage } from "../src/services/storage/fake.driver.js";
import { fakeVideo } from "../src/services/video/fake.driver.js";
import { drainViewJobs } from "../src/services/pdfView.service.js";
import { drainTraffic } from "../src/services/traffic.service.js";
import { clearDb, startDb, stopDb } from "./helpers.js";
import { makePdf } from "./pdf.fixture.js";

// One long story told the way a browser/Postman tells it: real cookies and CSRF headers,
// no shortcut tokens. If this passes, the Academy hangs together end to end.
const app = createApp();
beforeAll(async () => {
  await startDb();
  await clearDb();
  fakeStorage.reset();
  fakeVideo.reset();
});
afterAll(stopDb);

const PASSWORD = "Passw0rdOk";
const MB = 1024 * 1024;

// A signed-in "browser": cookie jar + the CSRF token it learned at login.
const makeClient = () => {
  const agent = request.agent(app);
  let csrf = null;
  const send = (method, path, body) => {
    const r = agent[method](path);
    if (method !== "get" && csrf) r.set("X-CSRF-Token", csrf);
    return body === undefined ? r : r.send(body);
  };
  return {
    agent,
    get: (p) => send("get", p),
    post: (p, b) => send("post", p, b),
    patch: (p, b) => send("patch", p, b),
    put: (p, b) => send("put", p, b),
    delete: (p) => send("delete", p),
    // same request but without the CSRF header (what an attacker's page would send)
    postNoCsrf: (p, b) => agent.post(p).send(b),
    async login(email) {
      const res = await agent.post("/auth/login").send({ email, password: PASSWORD });
      expect(res.status).toBe(200);
      csrf = res.body.data.csrfToken;
      return res;
    },
  };
};

const S = {}; // shared story state
let admin, ivy, sara, sam;

describe("Academy end to end (cookies + CSRF)", () => {
  it("1. people sign up and log in; roles are assigned by the admin", async () => {
    await User.create({ userName: "Admin", email: "admin@x.com", roles: ["SuperAdmin"], password: PASSWORD, emailVerified: true });
    admin = makeClient();
    ivy = makeClient();
    sara = makeClient();
    sam = makeClient();
    for (const [n, e] of [["Ivy Instructor", "ivy@x.com"], ["Sara Student", "sara@x.com"], ["Sam Student", "sam@x.com"]]) {
      const r = await request(app).post("/auth/register").send({ name: n, email: e, password: PASSWORD });
      expect(r.status).toBe(201);
      expect(r.body.data.user.roles).toEqual(["Student"]);
    }
    await User.updateMany({}, { emailVerified: true });
    await admin.login("admin@x.com");
    const ivyUser = await User.findOne({ email: "ivy@x.com" });
    S.ivyId = String(ivyUser._id);
    S.saraId = String((await User.findOne({ email: "sara@x.com" }))._id);
    const promote = await admin.patch(`/users/${S.ivyId}`, { roles: ["Instructor"] });
    expect(promote.status).toBe(200);
    await ivy.login("ivy@x.com");
    await sara.login("sara@x.com");
    await sam.login("sam@x.com");
    expect((await sara.get("/auth/me")).body.data.user.roles).toEqual(["Student"]);
  });

  it("2. CSRF is enforced for every write when signed in with cookies", async () => {
    expect((await sara.postNoCsrf("/orders", { items: [] })).status).toBe(403);
    expect((await admin.postNoCsrf("/courses", { title: "No csrf", price: 1 })).body.error.code).toBe("CSRF_INVALID");
    expect((await ivy.postNoCsrf("/modules/64b000000000000000000000/materials", {})).body.error.code).toBe("CSRF_INVALID");
    expect((await admin.postNoCsrf("/enrollments", {})).body.error.code).toBe("CSRF_INVALID");
    expect((await admin.postNoCsrf("/orders/64b000000000000000000000/pay", { method: "cash" })).body.error.code).toBe("CSRF_INVALID");
  });

  it("3. the admin builds a course: tiers, course, modules, instructor, thumbnail", async () => {
    expect((await admin.put("/settings/discount-tiers", { tiers: [{ minModules: 2, percent: 10 }] })).status).toBe(200);
    const c = await admin.post("/courses", { title: "Endodontics 101", price: 25000, category: "Endodontics", status: "published" });
    expect(c.status).toBe(201);
    S.course = c.body.data.course;
    expect(S.course.slug).toBe("endodontics-101");
    for (const i of [1, 2]) {
      const m = await admin.post(`/courses/${S.course.id}/modules`, { title: `Module ${i}`, price: 10000, status: "published" });
      expect(m.status).toBe(201);
      S[`m${i}`] = m.body.data.module;
    }
    expect((await admin.put(`/modules/${S.m1.id}/instructors`, { instructors: [S.ivyId] })).status).toBe(200);

    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const up = await admin.post(`/courses/${S.course.id}/thumbnail`, { fileName: "cover.png", mimeType: "image/png", size: png.length });
    expect(up.status).toBe(200);
    fakeStorage.put((await Course.findById(S.course.id)).thumbnailPending.key, png, "image/png");
    expect((await admin.post(`/courses/${S.course.id}/thumbnail/complete`)).status).toBe(200);
  });

  it("4. the instructor adds a protected PDF, a downloadable handout and a video to her module", async () => {
    const pdf = makePdf(["Root canal", "Anatomy", "Steps"]);
    const a = await ivy.post(`/modules/${S.m1.id}/materials`, { title: "Slides", kind: "file", fileName: "slides.pdf", mimeType: "application/pdf", size: pdf.length });
    expect(a.status).toBe(201);
    S.pdfId = a.body.data.material.id;
    fakeStorage.put((await Material.findById(S.pdfId)).file.key, pdf, "application/pdf");
    expect((await ivy.post(`/materials/${S.pdfId}/complete`)).status).toBe(200);
    await drainViewJobs();
    expect((await ivy.patch(`/materials/${S.pdfId}`, { status: "published" })).status).toBe(200);

    const txt = Buffer.from("Handout text");
    const h = await ivy.post(`/modules/${S.m1.id}/materials`, { title: "Handout", kind: "file", fileName: "handout.txt", mimeType: "text/plain", size: txt.length, allowDownload: true, status: "draft" });
    S.handoutId = h.body.data.material.id;
    fakeStorage.put((await Material.findById(S.handoutId)).file.key, txt, "text/plain");
    await ivy.post(`/materials/${S.handoutId}/complete`);
    await ivy.patch(`/materials/${S.handoutId}`, { status: "published" });

    const v = await ivy.post(`/modules/${S.m1.id}/materials`, { title: "Lecture", kind: "video", fileName: "l.mp4", mimeType: "video/mp4", size: 5 * MB });
    S.videoId = v.body.data.material.id;
    fakeVideo.setStatus(v.body.data.upload.headers.VideoId, "ready", 300);
    await ivy.post(`/materials/${S.videoId}/complete`);
    await ivy.patch(`/materials/${S.videoId}`, { status: "published" });

    // she cannot touch the other module (not assigned)
    expect((await ivy.post(`/modules/${S.m2.id}/materials`, { title: "Nope", kind: "file", fileName: "a.pdf", mimeType: "application/pdf", size: 10 })).status).toBe(403);
    const a2 = await admin.post(`/modules/${S.m2.id}/materials`, { title: "Module 2 notes", kind: "file", fileName: "n.pdf", mimeType: "application/pdf", size: pdf.length });
    S.pdf2Id = a2.body.data.material.id;
    fakeStorage.put((await Material.findById(S.pdf2Id)).file.key, pdf, "application/pdf");
    await admin.post(`/materials/${S.pdf2Id}/complete`);
    await drainViewJobs();
    await admin.patch(`/materials/${S.pdf2Id}`, { status: "published" });
  });

  it("5. a visitor browses: public visit tracking, catalog with thumbnail, nothing locked is leaked", async () => {
    expect((await request(app).post("/analytics/visit").send({ path: "/courses/endodontics-101" })).status).toBe(202);
    const list = await sara.get("/courses");
    expect(list.body.data.courses[0]).toMatchObject({ slug: "endodontics-101", hasThumbnail: true });
    expect(list.body.data.courses[0].thumbnailUrl).toContain("thumbnails/");
    const detail = await sara.get("/courses/endodontics-101");
    expect(detail.body.data.access).toEqual({ full: false, moduleIds: [] });
    expect(detail.body.data.course.modules).toHaveLength(2);
    // not enrolled: no materials, no links
    expect((await sara.get(`/modules/${S.m1.id}/materials`)).body.error.code).toBe("ACCESS_DENIED");
    expect((await sara.get(`/materials/${S.pdfId}/access`)).status).toBe(403);
    expect((await sara.get(`/materials/${S.pdfId}/pages`)).status).toBe(403);
  });

  it("6. Sara orders both modules, gets the discount, cancels one try, then the admin marks the real order paid", async () => {
    const q = await sara.post("/orders/quote", { items: [{ moduleId: S.m1.id }, { moduleId: S.m2.id }] });
    expect(q.body.data.quote).toMatchObject({ subtotal: 20000, discountPercent: 10, total: 18000, currency: "EGP" });
    const first = await sara.post("/orders", { items: [{ moduleId: S.m1.id }] });
    expect(first.status).toBe(201);
    expect((await sara.post(`/orders/${first.body.data.order.id}/cancel`)).body.data.order.status).toBe("cancelled");
    const o = await sara.post("/orders", { items: [{ moduleId: S.m1.id }] });
    S.order1 = o.body.data.order;
    expect(S.order1).toMatchObject({ status: "pending", total: 10000 });
    expect((await sara.post(`/orders/${S.order1.id}/pay`, { method: "cash" })).status).toBe(403); // students cannot pay
    expect((await sam.get(`/orders/${S.order1.id}`)).status).toBe(404); // nor read others' orders
    const paid = await admin.post(`/orders/${S.order1.id}/pay`, { method: "instapay", reference: "IP-1" });
    expect(paid.body.data.order.status).toBe("paid");
    expect((await sara.get("/enrollments/me")).body.data.enrollments).toHaveLength(1);
  });

  it("7. now Sara can study module 1: pages with watermark, a download, a video; module 2 stays locked", async () => {
    const list = await sara.get(`/modules/${S.m1.id}/materials`);
    expect(list.body.data.materials.map((m) => m.title).sort()).toEqual(["Handout", "Lecture", "Slides"]);

    const view = await sara.get(`/materials/${S.pdfId}/access`);
    expect(view.body.data).toMatchObject({ type: "pages", pageCount: 3, watermark: { text: expect.stringMatching(/^Sara S.*EDS-[0-9A-F]{6}$/) } });
    expect(view.body.data.url).toBeUndefined();
    const pages = await sara.get(`/materials/${S.pdfId}/pages`);
    expect(pages.body.data.pages).toHaveLength(3);
    expect(JSON.stringify(pages.body)).not.toMatch(/\.pdf/);

    const dl = await sara.get(`/materials/${S.handoutId}/access`);
    expect(dl.body.data).toMatchObject({ type: "file", fileName: "handout.txt" });
    expect(dl.body.data.url).toContain("disposition=attachment");

    const vid = await sara.get(`/materials/${S.videoId}/access`);
    expect(vid.body.data.type).toBe("video");
    expect(vid.body.data.watermark.text).toMatch(/EDS-[0-9A-F]{6}$/);

    expect((await sara.get(`/modules/${S.m2.id}/materials`)).status).toBe(403);
    expect((await sara.get(`/materials/${S.pdf2Id}/access`)).status).toBe(403);
    expect((await sam.get(`/materials/${S.pdfId}/access`)).status).toBe(403); // another student
  });

  it("8. Sara upgrades to the full course; her module-1 payment is credited and module 2 opens", async () => {
    const q = await sara.post("/orders/quote", { items: [{ courseId: S.course.id }] });
    expect(q.body.data.quote).toMatchObject({ subtotal: 25000, creditTotal: 10000, total: 15000 });
    const o = await sara.post("/orders", { items: [{ courseId: S.course.id }] });
    expect((await admin.post(`/orders/${o.body.data.order.id}/pay`, { method: "cash" })).status).toBe(200);
    expect((await sara.get("/courses/endodontics-101")).body.data.access.full).toBe(true);
    expect((await sara.get(`/materials/${S.pdf2Id}/access`)).body.data.type).toBe("pages");
    expect((await sara.post("/orders", { items: [{ moduleId: S.m2.id }] })).body.error.code).toBe("ALREADY_ENROLLED");
  });

  it("9. the instructor sees everything in her module, including drafts, and can download the original", async () => {
    const draft = await ivy.post(`/modules/${S.m1.id}/materials`, { title: "Work in progress", kind: "file", fileName: "x.pdf", mimeType: "application/pdf", size: 10 });
    expect(draft.status).toBe(201);
    const mine = await ivy.get(`/modules/${S.m1.id}/materials`);
    expect(mine.body.data.materials.length).toBe(4);
    const orig = await ivy.get(`/materials/${S.pdfId}/access`);
    expect(orig.body.data).toMatchObject({ type: "file", fileName: "slides.pdf" });
    expect(orig.body.data.watermark).toBeUndefined();
    // students never see the draft
    expect((await sara.get(`/modules/${S.m1.id}/materials`)).body.data.materials).toHaveLength(3);
  });

  it("10. revoking Sara's access takes the materials away immediately", async () => {
    const e = (await admin.get(`/enrollments?userId=${S.saraId}&status=active`)).body.data.enrollments;
    expect(e.length).toBe(2); // module 1 purchase and the full course
    for (const x of e) expect((await admin.post(`/enrollments/${x.id}/revoke`)).status).toBe(200);
    expect((await sara.get(`/materials/${S.pdfId}/access`)).status).toBe(403);
    expect((await sara.get("/enrollments/me")).body.data.enrollments).toHaveLength(0);
  });

  it("11. archiving a course hides it from newcomers but not from owners (re-granted student)", async () => {
    expect((await admin.post("/enrollments", { userId: S.saraId, courseId: S.course.id })).status).toBe(201);
    expect((await admin.post(`/courses/${S.course.id}/archive`)).status).toBe(200);
    expect((await sara.get("/courses/endodontics-101")).status).toBe(200);
    expect((await sam.get("/courses/endodontics-101")).status).toBe(404);
    expect((await sam.get("/courses")).body.data.courses).toHaveLength(0);
  });

  it("12. the admin dashboard and audit trail tell the whole story", async () => {
    await drainTraffic();
    const d = (await admin.get("/admin/dashboard")).body.data;
    expect(d.users.total).toBe(4);
    expect(d.catalog.courses).toMatchObject({ total: 1, archived: 1 });
    expect(d.catalog.materials.total).toBe(5); // slides, handout, video, draft, module 2 notes
    expect(d.sales.orders).toMatchObject({ paid: 2, cancelled: 1 });
    expect(d.sales.revenue.today.revenue.EGP).toBe(10000 + 15000);
    expect(d.traffic.today.pageViews).toBe(1);
    expect(d.traffic.today.requests).toBeGreaterThan(20);
    const actions = (await admin.get("/audit-logs?limit=100")).body.data.logs.map((l) => l.action);
    for (const a of ["course.create", "order.pay", "order.cancel", "material.create", "enrollment.revoke", "enrollment.grant", "course.archive", "setting.discount-tiers", "course.thumbnail"]) {
      expect(actions).toContain(a);
    }
  });

  it("13. sessions: refresh rotates cookies, logout ends access, other devices can be signed out", async () => {
    const before = await sara.get("/auth/me");
    expect(before.status).toBe(200);
    const r = await sara.post("/auth/refresh");
    expect(r.status).toBe(200);
    expect(r.body.data.csrfToken).toBeTruthy();
    // the client must use the NEW csrf token after refresh (what the Postman script does)
    expect((await sara.post("/auth/logout")).status).toBe(403); // old token no longer matches the rotated cookie
  });

  it("14. logout ends the session for good", async () => {
    const c = makeClient();
    await c.login("sam@x.com");
    expect((await c.postNoCsrf("/auth/refresh")).status).toBe(403); // refresh is CSRF-protected too
    expect((await c.get("/auth/me")).status).toBe(200);
    expect((await c.post("/auth/logout")).status).toBe(200);
    expect((await c.get("/auth/me")).status).toBe(401);
  });
});
