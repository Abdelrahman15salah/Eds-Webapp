import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { Notification } from "../src/models/Notification.model.js";
import { Certificate } from "../src/models/Certificate.model.js";
import { AuditLog } from "../src/models/AuditLog.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { nextTier, tierFor } from "../src/services/certificate.service.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

let admin, ivy, bob, sara, sam;
let tok;
let course, mods;

const api = (method, path, who, body) => {
  const r = request(app)[method](path);
  if (who) r.set("Authorization", `Bearer ${tok[who]}`);
  return body === undefined ? r : r.send(body);
};

beforeEach(async () => {
  await clearDb();
  const mk = (userName, email, roles) => User.create({ userName, email, roles, password: "Passw0rdOk" });
  admin = await mk("Admin", "admin@x.com", ["SuperAdmin"]);
  ivy = await mk("Ivy", "ivy@x.com", ["Instructor"]);
  bob = await mk("Bob", "bob@x.com", ["Instructor"]);
  sara = await mk("Sara", "sara@x.com", ["Student"]);
  sam = await mk("Sam", "sam@x.com", ["Student"]);
  tok = {};
  for (const [k, u] of Object.entries({ admin, ivy, bob, sara, sam })) tok[k] = signAccessToken(u);

  course = (await api("post", "/courses", "admin", { title: "Prosthodontics", price: 1000, status: "published" })).body.data.course;
  mods = [];
  for (let i = 1; i <= 5; i++) {
    const body = { title: `Module ${i}`, price: 100, status: "published", ...(i === 1 ? { instructors: [String(ivy._id)] } : {}) };
    mods.push((await api("post", `/courses/${course.id}/modules`, "admin", body)).body.data.module);
  }
  await api("post", "/enrollments", "admin", { userId: String(sam._id), courseId: course.id }); // whole course
  await api("post", "/enrollments", "admin", { userId: String(sara._id), moduleId: mods[0].id }); // one module
});

const mark = (moduleIndex, student = sam, who = "admin", note) =>
  api("post", `/modules/${mods[moduleIndex].id}/completions`, who, { userId: String(student._id), ...(note ? { note } : {}) });
const markMany = async (n, student = sam) => {
  for (let i = 0; i < n; i++) expect((await mark(i, student)).status).toBeLessThan(300);
};
const myCerts = async (who = "sam") => (await api("get", "/certificates/me", who)).body.data.certificates;

describe("tiers", () => {
  it("maps completed modules to a tier", () => {
    expect(tierFor(0, 5)).toBeNull();
    expect([1, 2].map((n) => tierFor(n, 6))).toEqual(["bronze", "bronze"]);
    expect(tierFor(3, 6)).toBe("silver");
    expect(tierFor(4, 6)).toBe("gold");
    expect(tierFor(5, 6)).toBe("gold");
    expect(tierFor(6, 6)).toBe("platinum");
    expect(tierFor(2, 2)).toBe("platinum"); // all modules always wins
    expect(tierFor(1, 1)).toBe("platinum");
  });

  it("says what is needed for the next tier", () => {
    expect(nextTier(1, 5)).toEqual({ tier: "silver", modulesNeeded: 2 });
    expect(nextTier(4, 5)).toEqual({ tier: "platinum", modulesNeeded: 1 });
    expect(nextTier(5, 5)).toBeNull();
    expect(nextTier(0, 5)).toEqual({ tier: "bronze", modulesNeeded: 1 });
  });
});

describe("confirming a module by hand", () => {
  it("a module with no required assignments is not complete until an instructor confirms it", async () => {
    const before = await api("get", `/modules/${mods[0].id}/progress`, "sara");
    expect(before.body.data.progress.completed).toBe(false);

    const r = await mark(0, sara, "ivy", "Attended all sessions");
    expect(r.status).toBe(201);
    const after = await api("get", `/modules/${mods[0].id}/progress`, "sara");
    expect(after.body.data.progress.completed).toBe(true);
    expect(after.body.data.progress.markedComplete).toBe(true);
  });

  it("is idempotent and can be undone", async () => {
    expect((await mark(0, sara, "ivy")).status).toBe(201);
    expect((await mark(0, sara, "ivy")).status).toBe(200);
    expect(await AuditLog.countDocuments({ action: "module.mark-complete" })).toBe(1);

    const list = await api("get", `/modules/${mods[0].id}/completions`, "ivy");
    expect(list.body.data.completions).toHaveLength(1);
    expect(list.body.data.completions[0].student.name).toBe("Sara");

    expect((await api("delete", `/modules/${mods[0].id}/completions/${sara._id}`, "ivy")).status).toBe(200);
    expect((await api("delete", `/modules/${mods[0].id}/completions/${sara._id}`, "ivy")).status).toBe(404);
    const p = await api("get", `/modules/${mods[0].id}/progress`, "sara");
    expect(p.body.data.progress.completed).toBe(false);
  });

  it("only staff of the module may confirm, and only for students who own it", async () => {
    expect((await mark(0, sara, "sara")).status).toBe(403); // students cannot
    expect((await mark(0, sara, "bob")).status).toBe(403); // an instructor of another module cannot
    const notOwner = await mark(1, sara, "admin"); // sara does not own module 2
    expect(notOwner.status).toBe(409);
    expect(notOwner.body.error.code).toBe("STUDENT_NOT_ENROLLED");
    expect((await mark(0, sara, null)).status).toBe(401);
  });

  it("a passed required assignment completes the module without a manual step", async () => {
    const a = await api("post", `/modules/${mods[0].id}/assignments`, "ivy", {
      title: "Crown quiz",
      type: "mcq",
      status: "published",
      isRequired: true,
      maxAttempts: 2,
      questions: [{ text: "Q?", options: ["a", "b"], correctIndex: 1 }],
    });
    expect(a.status).toBe(201);
    const id = a.body.data.assignment.id;
    await api("post", `/assignments/${id}/attempts`, "sara", { answers: [0] }); // wrong
    expect((await api("get", `/modules/${mods[0].id}/progress`, "sara")).body.data.progress.completed).toBe(false);
    expect(await myCerts("sara")).toHaveLength(0);
    await api("post", `/assignments/${id}/attempts`, "sara", { answers: [1] }); // right
    expect((await api("get", `/modules/${mods[0].id}/progress`, "sara")).body.data.progress.completed).toBe(true);
    expect(await myCerts("sara")).toMatchObject([{ status: "issued", tier: "bronze" }]);
  });
});

describe("issuing", () => {
  it("issues automatically by default and tells the student", async () => {
    await mark(0);
    const certs = await myCerts();
    expect(certs).toHaveLength(1);
    expect(certs[0]).toMatchObject({ status: "issued", tier: "bronze", modulesCompleted: 1, modulesTotal: 5, courseTitle: "Prosthodontics", studentName: "Sam" });
    expect(certs[0].code).toMatch(/^EDS-[A-Z0-9]{5}-[A-Z0-9]{5}$/);
    expect(await Notification.countDocuments({ user: sam._id, type: "certificate.issued" })).toBe(1);
  });

  it("raises the tier as modules are completed, keeping one certificate and code", async () => {
    await markMany(1);
    const first = (await myCerts())[0];
    await markMany(3); // modules 1..3 (1 already marked)
    expect((await myCerts())[0]).toMatchObject({ tier: "silver", modulesCompleted: 3, code: first.code });
    await mark(3);
    expect((await myCerts())[0].tier).toBe("gold");
    await mark(4);
    const last = (await myCerts())[0];
    expect(last).toMatchObject({ tier: "platinum", modulesCompleted: 5, code: first.code });
    expect(await Certificate.countDocuments({ user: sam._id })).toBe(1);
    expect(await Notification.countDocuments({ user: sam._id, type: "certificate.upgraded" })).toBe(3);
  });

  it("never lowers a tier when a confirmation is withdrawn", async () => {
    await markMany(3);
    await api("delete", `/modules/${mods[2].id}/completions/${sam._id}`, "admin");
    expect((await myCerts())[0].tier).toBe("silver");
  });

  it("shows the student where they stand in a course", async () => {
    await markMany(2);
    const r = await api("get", `/courses/${course.id}/certificate`, "sam");
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ modulesCompleted: 2, modulesTotal: 5, tier: "bronze", next: { tier: "silver", modulesNeeded: 1 } });
    expect(r.body.data.certificate.status).toBe("issued");
  });

  it("a student who finished nothing has no certificate", async () => {
    const r = await api("get", `/courses/${course.id}/certificate`, "sam");
    expect(r.body.data).toMatchObject({ modulesCompleted: 0, tier: null, certificate: null });
    expect(await myCerts()).toHaveLength(0);
  });
});

describe("approval mode", () => {
  it("only SuperAdmin chooses the mode", async () => {
    expect((await api("get", "/settings/certificates", "admin")).body.data.mode).toBe("auto");
    expect((await api("put", "/settings/certificates", "ivy", { mode: "approval" })).status).toBe(403);
    expect((await api("put", "/settings/certificates", "admin", { mode: "sometimes" })).status).toBe(400);
    expect((await api("put", "/settings/certificates", "admin", { mode: "approval" })).status).toBe(200);
    expect((await api("get", "/settings/certificates", "admin")).body.data.mode).toBe("approval");
    expect(await AuditLog.countDocuments({ action: "setting.certificate-issuing" })).toBe(1);
  });

  it("holds the certificate until SuperAdmin approves it", async () => {
    await api("put", "/settings/certificates", "admin", { mode: "approval" });
    await mark(0);
    const [c] = await myCerts();
    expect(c.status).toBe("pending");
    expect(await Notification.countDocuments({ user: sam._id, type: "certificate.issued" })).toBe(0);

    const pdf = await api("get", `/certificates/${c.id}/pdf`, "sam");
    expect(pdf.status).toBe(409);
    expect(pdf.body.error.code).toBe("CERTIFICATE_NOT_ISSUED");
    expect((await api("get", `/certificates/verify/${c.code}`)).status).toBe(404); // invisible to outsiders

    expect((await api("post", `/certificates/${c.id}/approve`, "sam")).status).toBe(403);
    const ok = await api("post", `/certificates/${c.id}/approve`, "admin");
    expect(ok.status).toBe(200);
    expect(ok.body.data.certificate.status).toBe("issued");
    expect((await api("post", `/certificates/${c.id}/approve`, "admin")).status).toBe(409);
    expect(await Notification.countDocuments({ user: sam._id, type: "certificate.issued" })).toBe(1);
    expect((await api("get", `/certificates/${c.id}/pdf`, "sam")).status).toBe(200);
  });
});

describe("PDF and public verification", () => {
  it("gives the owner a real PDF and hides it from others", async () => {
    await mark(0);
    const [c] = await myCerts();
    const r = await api("get", `/certificates/${c.id}/pdf`, "sam").buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on("data", (d) => chunks.push(d));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/application\/pdf/);
    expect(r.headers["content-disposition"]).toContain(c.code);
    expect(r.body.subarray(0, 5).toString()).toBe("%PDF-");
    expect(r.body.length).toBeGreaterThan(1000);

    expect((await api("get", `/certificates/${c.id}/pdf`, "sara")).status).toBe(404);
    expect((await api("get", `/certificates/${c.id}`, "sara")).status).toBe(404);
    expect((await api("get", `/certificates/${c.id}/pdf`, "admin")).status).toBe(200);
    expect((await api("get", `/certificates/${c.id}/pdf`)).status).toBe(401);
  });

  it("anyone can verify a code, and sees only what is printed on it", async () => {
    await mark(0);
    const [c] = await myCerts();
    const r = await api("get", `/certificates/verify/${c.code.toLowerCase()}`);
    expect(r.status).toBe(200);
    expect(r.body.data.certificate).toMatchObject({ valid: true, studentName: "Sam", courseTitle: "Prosthodontics", tier: "bronze" });
    expect(JSON.stringify(r.body)).not.toContain("sam@x.com");
    expect(r.body.data.certificate.id).toBeUndefined();
    expect((await api("get", "/certificates/verify/EDS-AAAAA-BBBBB")).status).toBe(404);
    expect((await api("get", "/certificates/verify/nonsense")).status).toBe(404);
  });
});

describe("revoking", () => {
  it("makes the code invalid and the certificate stays revoked", async () => {
    await mark(0);
    const [c] = await myCerts();
    expect((await api("post", `/certificates/${c.id}/revoke`, "ivy", { reason: "cheating" })).status).toBe(403);
    expect((await api("post", `/certificates/${c.id}/revoke`, "admin", {})).status).toBe(400);
    const r = await api("post", `/certificates/${c.id}/revoke`, "admin", { reason: "Plagiarised work" });
    expect(r.body.data.certificate).toMatchObject({ status: "revoked", revokedReason: "Plagiarised work" });
    expect((await api("post", `/certificates/${c.id}/revoke`, "admin", { reason: "again" })).status).toBe(409);

    const v = await api("get", `/certificates/verify/${c.code}`);
    expect(v.body.data.certificate).toMatchObject({ valid: false, status: "revoked" });
    expect((await api("get", `/certificates/${c.id}/pdf`, "sam")).status).toBe(409);

    await markMany(3); // more progress does not bring it back
    expect((await myCerts())[0]).toMatchObject({ status: "revoked", tier: "bronze" });

    expect((await api("post", `/certificates/${c.id}/reinstate`, "admin")).body.data.certificate.status).toBe("issued");
    expect(await AuditLog.countDocuments({ entityType: "certificate" })).toBe(2);
  });
});

describe("SuperAdmin overview", () => {
  it("lists certificates with counts and filters", async () => {
    await mark(0);
    await mark(0, sara, "admin");
    const all = await api("get", "/certificates", "admin");
    expect(all.body.data.certificates).toHaveLength(2);
    expect(all.body.data.counts).toMatchObject({ issued: 2, pending: 0, revoked: 0 });
    const one = await api("get", `/certificates?status=revoked`, "admin");
    expect(one.body.data.certificates).toHaveLength(0);
    expect((await api("get", "/certificates", "sam")).status).toBe(403);
  });

  it("shows certificate counts on the dashboard", async () => {
    await markMany(3);
    const r = await api("get", "/admin/dashboard", "admin");
    expect(r.body.data.catalog.certificates).toMatchObject({ issued: 1, pending: 0, revoked: 0 });
    expect(r.body.data.catalog.certificates.byTier.silver).toBe(1);
  });
});
