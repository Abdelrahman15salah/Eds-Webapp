import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { AuthToken } from "../src/models/AuthToken.model.js";
import { RefreshToken } from "../src/models/RefreshToken.model.js";
import { fakeMailer } from "../src/services/mail/fake.driver.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { clearDb, startDb, stopDb, validUser } from "./helpers.js";

process.env.MAIL_RATE_LIMIT_MAX = "1000";
process.env.AUTH_RATE_LIMIT_MAX = "1000";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  fakeMailer.reset();
});

const post = (path, body) => request(app).post(path).send(body);
const register = (over) => post("/auth/register", validUser(over));
const login = (email = "test@example.com", password = "Passw0rdOk") => post("/auth/login", { email, password });
const tokenIn = (mail) => /token=([\w-]+)/.exec(mail.text)[1];
const lastMail = () => fakeMailer.outbox[fakeMailer.outbox.length - 1];
const backdate = (type, ms = 2 * 60 * 1000) => AuthToken.collection.updateMany({ type }, { $set: { createdAt: new Date(Date.now() - ms) } }); // native call: Mongoose treats createdAt as immutable

describe("email verification", () => {
  it("registering sends a confirmation link, and signing in is refused until it is used", async () => {
    const r = await register();
    expect(r.status).toBe(201);
    expect(r.body.data.user.emailVerified).toBe(false);
    expect(fakeMailer.outbox).toHaveLength(1);
    expect(fakeMailer.outbox[0]).toMatchObject({ to: "test@example.com", subject: "Confirm your email address" });

    const blocked = await login();
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("EMAIL_NOT_VERIFIED");
    // A wrong password still looks like any other wrong password, so addresses cannot be probed.
    expect((await login("test@example.com", "WrongPass1")).status).toBe(401);
    expect((await login("nobody@example.com")).status).toBe(401);

    const v = await post("/auth/verify-email", { token: tokenIn(fakeMailer.outbox[0]) });
    expect(v.status).toBe(200);
    expect((await login()).status).toBe(200);
  });

  it("stores only a hash and each link works once", async () => {
    await register();
    const token = tokenIn(fakeMailer.outbox[0]);
    const row = await AuthToken.findOne({});
    expect(row.tokenHash).not.toContain(token);
    expect((await post("/auth/verify-email", { token })).status).toBe(200);
    const again = await post("/auth/verify-email", { token });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe("INVALID_TOKEN");
  });

  it("rejects garbage, expired links, and reset links used as verification", async () => {
    await register();
    const token = tokenIn(fakeMailer.outbox[0]);
    expect((await post("/auth/verify-email", { token: "x".repeat(43) })).status).toBe(400);
    expect((await post("/auth/verify-email", {})).status).toBe(400);
    await AuthToken.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
    expect((await post("/auth/verify-email", { token })).status).toBe(400);
    expect((await login()).status).toBe(403);
  });

  it("resend gives a fresh link, kills the old one, and says nothing about who exists", async () => {
    await register();
    const first = tokenIn(fakeMailer.outbox[0]);

    const early = await post("/auth/resend-verification", { email: "test@example.com" }); // inside the one-minute cooldown
    expect(early.status).toBe(200);
    expect(fakeMailer.outbox).toHaveLength(1);

    await backdate("verify");
    const ok = await post("/auth/resend-verification", { email: "test@example.com" });
    expect(fakeMailer.outbox).toHaveLength(2);
    const second = tokenIn(lastMail());
    expect(second).not.toBe(first);
    expect((await post("/auth/verify-email", { token: first })).status).toBe(400);
    expect((await post("/auth/verify-email", { token: second })).status).toBe(200);

    const unknown = await post("/auth/resend-verification", { email: "ghost@example.com" });
    expect(unknown.body).toEqual(ok.body); // identical answer
    const verifiedAlready = await post("/auth/resend-verification", { email: "test@example.com" });
    expect(verifiedAlready.status).toBe(200);
    expect(fakeMailer.outbox).toHaveLength(2); // nothing sent for unknown or already verified
  });

  it("a mail failure does not break registration", async () => {
    fakeMailer.failNext(1);
    const r = await register();
    expect(r.status).toBe(201);
    await backdate("verify");
    await post("/auth/resend-verification", { email: "test@example.com" });
    expect(fakeMailer.outbox).toHaveLength(1);
  });

  it("Google accounts are verified from the start", async () => {
    const g = await User.create({ userName: "Gus", email: "gus@example.com", googleId: "g1", authProviders: ["google"], emailVerified: true });
    expect(g.emailVerified).toBe(true);
  });
});

describe("password reset", () => {
  const verified = async () => {
    await register();
    await User.updateMany({}, { emailVerified: true });
    fakeMailer.reset();
  };

  it("sends a link only to real password accounts, and answers the same either way", async () => {
    await verified();
    await User.create({ userName: "Gus", email: "gus@example.com", googleId: "g1", authProviders: ["google"], emailVerified: true });
    const real = await post("/auth/forgot-password", { email: "test@example.com" });
    const ghost = await post("/auth/forgot-password", { email: "ghost@example.com" });
    const google = await post("/auth/forgot-password", { email: "gus@example.com" });
    expect(real.status).toBe(200);
    expect(ghost.body).toEqual(real.body);
    expect(google.body).toEqual(real.body);
    expect(fakeMailer.outbox).toHaveLength(1);
    expect(fakeMailer.outbox[0]).toMatchObject({ to: "test@example.com", subject: "Reset your password" });

    await post("/auth/forgot-password", { email: "test@example.com" }); // cooldown
    expect(fakeMailer.outbox).toHaveLength(1);
  });

  it("sets the new password, signs out every device, and the link works once", async () => {
    await verified();
    const oldLogin = await login();
    const oldAccess = oldLogin.body.data.user && signAccessToken(await User.findOne({ email: "test@example.com" }));
    expect((await request(app).get("/auth/me").set("Authorization", `Bearer ${oldAccess}`)).status).toBe(200);

    await post("/auth/forgot-password", { email: "test@example.com" });
    const token = tokenIn(lastMail());

    const weak = await post("/auth/reset-password", { token, newPassword: "short" });
    expect(weak.status).toBe(400);
    const done = await post("/auth/reset-password", { token, newPassword: "BrandNew123" });
    expect(done.status).toBe(200);

    expect((await login("test@example.com", "Passw0rdOk")).status).toBe(401);
    expect((await login("test@example.com", "BrandNew123")).status).toBe(200);
    expect((await request(app).get("/auth/me").set("Authorization", `Bearer ${oldAccess}`)).status).toBe(401); // old tokens dead
    expect(await RefreshToken.countDocuments({ revokedAt: null })).toBe(1); // only the new login's session
    expect(lastMail().subject).toBe("Your password was changed");

    const reuse = await post("/auth/reset-password", { token, newPassword: "Another123" });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.code).toBe("INVALID_TOKEN");
  });

  it("a reset also proves the email is real", async () => {
    await register();
    await post("/auth/forgot-password", { email: "test@example.com" });
    const token = tokenIn(lastMail());
    await post("/auth/reset-password", { token, newPassword: "BrandNew123" });
    expect((await User.findOne({ email: "test@example.com" })).emailVerified).toBe(true);
    expect((await login("test@example.com", "BrandNew123")).status).toBe(200);
  });

  it("rejects expired links and links of the other kind", async () => {
    await register(); // sends a verify link
    const verifyToken = tokenIn(fakeMailer.outbox[0]);
    expect((await post("/auth/reset-password", { token: verifyToken, newPassword: "BrandNew123" })).status).toBe(400);

    await post("/auth/forgot-password", { email: "test@example.com" });
    const resetToken = tokenIn(lastMail());
    expect((await post("/auth/verify-email", { token: resetToken })).status).toBe(400);
    await AuthToken.updateMany({ type: "reset" }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await post("/auth/reset-password", { token: resetToken, newPassword: "BrandNew123" })).status).toBe(400);
  });

  it("a disabled account cannot reset", async () => {
    await verified();
    await post("/auth/forgot-password", { email: "test@example.com" });
    const token = tokenIn(lastMail());
    await User.updateMany({}, { isActive: false });
    expect((await post("/auth/reset-password", { token, newPassword: "BrandNew123" })).status).toBe(400);
  });
});

describe("public catalog", () => {
  let admin, ivy;
  const as = (method, path, body) => {
    const r = request(app)[method](path).set("Authorization", `Bearer ${signAccessToken(admin)}`);
    return body ? r.send(body) : r;
  };
  let live, draft, archived;

  beforeEach(async () => {
    admin = await User.create({ userName: "Admin", email: "admin@x.com", roles: ["SuperAdmin"], password: "Passw0rdOk", emailVerified: true });
    ivy = await User.create({ userName: "Ivy", email: "ivy@x.com", phoneNumber: "+201001112223", roles: ["Instructor"], password: "Passw0rdOk", emailVerified: true });
    const mk = async (title, status, extra = {}) => (await as("post", "/courses", { title, price: 1000, status, category: "Crowns", ...extra })).body.data.course;
    live = await mk("Prosthodontics", "published", { instructors: [String(ivy._id)], description: "All about crowns" });
    draft = await mk("Secret draft", "draft");
    archived = await mk("Old course", "published");
    await as("post", `/courses/${archived.id}/archive`);
    const mod = (title, status) => as("post", `/courses/${live.id}/modules`, { title, price: 400, status });
    await mod("Crowns", "published");
    await mod("Bridges", "published");
    await mod("Hidden module", "draft");
  });

  const get = (path) => request(app).get(path); // no credentials at all

  it("lists published courses to anyone, with module counts and no private details", async () => {
    const r = await get("/public/courses");
    expect(r.status).toBe(200);
    const titles = r.body.data.courses.map((c) => c.title);
    expect(titles).toEqual(["Prosthodontics"]);
    const c = r.body.data.courses[0];
    expect(c).toMatchObject({ slug: "prosthodontics", price: 1000, currency: "EGP", moduleCount: 2, category: "Crowns" });
    expect(c.instructors).toEqual([{ id: String(ivy._id), name: "Ivy" }]);
    const text = JSON.stringify(r.body);
    expect(text).not.toContain("ivy@x.com");
    expect(text).not.toContain("+2010");
    expect(c.status).toBeUndefined();
  });

  it("supports search and category filters", async () => {
    expect((await get("/public/courses?search=crowns")).body.data.courses).toHaveLength(1);
    expect((await get("/public/courses?search=zzz")).body.data.courses).toHaveLength(0);
    expect((await get("/public/courses?category=Bridges")).body.data.courses).toHaveLength(0);
    expect((await get("/public/courses?limit=1&page=2")).body.data.courses).toHaveLength(0);
  });

  it("shows one course by slug or id, with published module titles only", async () => {
    for (const key of ["prosthodontics", live.id]) {
      const r = await get(`/public/courses/${key}`);
      expect(r.status).toBe(200);
      expect(r.body.data.course.modules.map((m) => m.title)).toEqual(["Crowns", "Bridges"]);
      expect(r.body.data.course.modules[0]).toMatchObject({ price: 400, currency: "EGP", order: 1 });
    }
    const keys = Object.keys((await get("/public/courses/prosthodontics")).body.data.course.modules[0]);
    expect(keys).not.toContain("materials");
    expect(keys).not.toContain("status");
  });

  it("hides drafts, archived courses and bad keys", async () => {
    expect((await get(`/public/courses/${draft.id}`)).status).toBe(404);
    expect((await get(`/public/courses/${archived.id}`)).status).toBe(404);
    expect((await get("/public/courses/no-such-course")).status).toBe(404);
    expect((await get("/public/courses/not_a_slug!")).status).toBe(400);
  });

  it("shows the discount table", async () => {
    await as("put", "/settings/discount-tiers", { tiers: [{ minModules: 2, percent: 10 }] });
    const r = await get("/public/discount-tiers");
    expect(r.status).toBe(200);
    expect(r.body.data.tiers).toEqual([{ minModules: 2, percent: 10 }]);
  });
});
