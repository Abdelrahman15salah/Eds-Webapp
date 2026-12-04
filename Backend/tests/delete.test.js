import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { Course } from "../src/models/Course.model.js";
import { Module } from "../src/models/Module.model.js";
import { Session } from "../src/models/Session.model.js";
import { Assignment } from "../src/models/Assignment.model.js";
import { Enrollment } from "../src/models/Enrollment.model.js";
import { AuditLog } from "../src/models/AuditLog.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

let admin, ivy, student, tok;
beforeEach(async () => {
  await clearDb();
  const mk = (userName, email, role) => User.create({ userName, email, roles: [role], password: "Passw0rdOk" });
  admin = await mk("Admin", "admin@example.com", "SuperAdmin");
  ivy = await mk("Ivy Instructor", "ivy@example.com", "Instructor");
  student = await mk("Sara Student", "sara@example.com", "Student");
  tok = { admin: signAccessToken(admin), ivy: signAccessToken(ivy), student: signAccessToken(student) };
});

const api = (method, path, who, body) => {
  const r = request(app)[method](path).set("Authorization", `Bearer ${tok[who]}`);
  return body === undefined ? r : r.send(body);
};
const makeCourse = async () => (await api("post", "/courses", "admin", { title: "Anatomy 101", price: 150000 })).body.data.course;
const makeModule = async (courseId, title = "Module A") => (await api("post", `/courses/${courseId}/modules`, "admin", { title, price: 50000 })).body.data.module;

describe("deleting courses and modules", () => {
  it("only a SuperAdmin can delete", async () => {
    const c = await makeCourse();
    const m = await makeModule(c.id);
    expect((await api("delete", `/courses/${c.id}`, "ivy")).status).toBe(403);
    expect((await api("delete", `/modules/${m.id}`, "ivy")).status).toBe(403);
    expect((await api("delete", `/courses/${c.id}`, "student")).status).toBe(403);
  });

  it("deletes a module nobody has bought, with its sessions and assignments", async () => {
    const c = await makeCourse();
    const m = await makeModule(c.id);
    await Session.create({ course: c.id, module: m.id, title: "Live", startsAt: new Date(Date.now() + 864e5), durationMinutes: 60, createdBy: admin._id, meetingUrl: "https://example.com/x" }).catch(() => {});
    await Assignment.collection.insertOne({ course: c.id, module: m.id, title: "Quiz", type: "mcq", order: 1 });
    const res = await api("delete", `/modules/${m.id}`, "admin");
    expect(res.status).toBe(200);
    expect(await Module.countDocuments({ _id: m.id })).toBe(0);
    expect(await Assignment.countDocuments({ module: m.id })).toBe(0);
    expect(await Session.countDocuments({ module: m.id })).toBe(0);
    expect(await AuditLog.countDocuments({ action: "module.delete" })).toBe(1);
  });

  it("deletes an unsold course with all its modules", async () => {
    const c = await makeCourse();
    await makeModule(c.id, "One");
    await makeModule(c.id, "Two");
    const res = await api("delete", `/courses/${c.id}`, "admin");
    expect(res.status).toBe(200);
    expect(await Course.countDocuments()).toBe(0);
    expect(await Module.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ action: "course.delete" })).toBe(1);
  });

  it("refuses to delete a course or module a student has access to (archive instead)", async () => {
    const c = await makeCourse();
    const m = await makeModule(c.id);
    await Enrollment.create({ user: student._id, course: c.id, module: m.id, scope: "module", scopeKey: `module:${m.id}`, status: "active", source: "grant" });
    const a = await api("delete", `/modules/${m.id}`, "admin");
    expect(a.status).toBe(409);
    expect(a.body.error.code).toBe("HAS_HISTORY");
    const b = await api("delete", `/courses/${c.id}`, "admin");
    expect(b.status).toBe(409);
    expect(b.body.error.code).toBe("HAS_HISTORY");
    expect(await Module.countDocuments({ _id: m.id })).toBe(1);
    // archiving still works
    expect((await api("post", `/courses/${c.id}/archive`, "admin")).status).toBe(200);
  });

  it("answers 404 for a course that does not exist", async () => {
    expect((await api("delete", `/courses/${new Course()._id}`, "admin")).status).toBe(404);
  });
});
