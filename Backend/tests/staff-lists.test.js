import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { Submission } from "../src/models/Submission.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

let tok, ivy, bob, sara, mod, otherMod, asg, otherAsg;
const api = (method, path, who, body) => {
  const r = request(app)[method](path).set("Authorization", `Bearer ${tok[who]}`);
  return body === undefined ? r : r.send(body);
};

beforeEach(async () => {
  await clearDb();
  const mk = (userName, email, roles) => User.create({ userName, email, roles, password: "Passw0rdOk" });
  const admin = await mk("Admin", "admin@x.com", ["SuperAdmin"]);
  ivy = await mk("Ivy", "ivy@x.com", ["Instructor"]);
  bob = await mk("Bob", "bob@x.com", ["Instructor"]);
  sara = await mk("Sara", "sara@x.com", ["Student"]);
  tok = {};
  for (const [k, u] of Object.entries({ admin, ivy, bob, sara })) tok[k] = signAccessToken(u);
  const course = (await api("post", "/courses", "admin", { title: "Prosthodontics", price: 1000, status: "published" })).body.data.course;
  mod = (await api("post", `/courses/${course.id}/modules`, "admin", { title: "Crowns", price: 500, status: "published", instructors: [String(ivy._id)] })).body.data.module;
  otherMod = (await api("post", `/courses/${course.id}/modules`, "admin", { title: "Bridges", price: 500, status: "published", instructors: [String(bob._id)] })).body.data.module;
  asg = (await api("post", `/modules/${mod.id}/assignments`, "ivy", { title: "Crown", type: "file", status: "published" })).body.data.assignment;
  otherAsg = (await api("post", `/modules/${otherMod.id}/assignments`, "bob", { title: "Bridge", type: "file", status: "published" })).body.data.assignment;
});

describe("GET /modules (my modules)", () => {
  it("shows an instructor only their own modules, with the course", async () => {
    const r = await api("get", "/modules", "ivy");
    expect(r.status).toBe(200);
    expect(r.body.data.modules.map((m) => m.title)).toEqual(["Crowns"]);
    expect(r.body.data.modules[0].course.title).toBe("Prosthodontics");
  });
  it("shows SuperAdmin every module and refuses students", async () => {
    expect((await api("get", "/modules", "admin")).body.data.modules).toHaveLength(2);
    expect((await api("get", "/modules", "sara")).status).toBe(403);
  });
});

describe("GET /submissions (grading queue)", () => {
  const hand = (assignment, module) => Submission.create({ assignment, course: mod.courseId, module, user: sara._id, type: "file", attemptNo: 1, status: "submitted", submittedAt: new Date() });
  it("lists only submitted work from the instructor's own modules", async () => {
    await hand(asg.id, mod.id);
    await hand(otherAsg.id, otherMod.id);
    const r = await api("get", "/submissions", "ivy");
    expect(r.status).toBe(200);
    expect(r.body.data.submissions).toHaveLength(1);
    expect(r.body.data.submissions[0]).toMatchObject({ assignment: { title: "Crown" }, module: { title: "Crowns" }, student: { name: "Sara" } });
    expect((await api("get", "/submissions", "admin")).body.data.submissions).toHaveLength(2);
  });
  it("refuses students", async () => {
    expect((await api("get", "/submissions", "sara")).status).toBe(403);
  });
});

describe("GET /modules/:id/students", () => {
  it("lists the students who own the module, for its instructor only", async () => {
    await api("post", "/enrollments", "admin", { userId: String(sara._id), moduleId: mod.id });
    const r = await api("get", `/modules/${mod.id}/students`, "ivy");
    expect(r.status).toBe(200);
    expect(r.body.data.students).toHaveLength(1);
    expect(r.body.data.students[0]).toMatchObject({ student: { name: "Sara" }, completed: false });
    expect((await api("get", `/modules/${mod.id}/students`, "bob")).status).toBe(403);
  });
});

describe("GET /students/:id", () => {
  beforeEach(async () => {
    await api("post", "/enrollments", "admin", { userId: String(sara._id), moduleId: mod.id });
  });
  it("shows an instructor a student of their module, limited to what they teach", async () => {
    const r = await api("get", `/students/${sara._id}`, "ivy");
    expect(r.status).toBe(200);
    expect(r.body.data.student.name).toBe("Sara");
    expect(r.body.data.modules.map((m) => m.module.title)).toEqual(["Crowns"]);
    expect(r.body.data.orders).toBeUndefined();
  });
  it("hides the student from an instructor who does not teach them", async () => {
    expect((await api("get", `/students/${sara._id}`, "bob")).status).toBe(404);
  });
  it("shows SuperAdmin everything and refuses students", async () => {
    const r = await api("get", `/students/${sara._id}`, "admin");
    expect(r.status).toBe(200);
    expect(r.body.data.orders).toEqual([]);
    expect(r.body.data.labCases).toEqual([]);
    expect((await api("get", `/students/${sara._id}`, "sara")).status).toBe(403);
  });
});

describe("long quizzes", () => {
  it("accepts a quiz with many questions (more than 10 KB)", async () => {
    const questions = Array.from({ length: 60 }, (_, i) => ({ text: `Question ${i} ${"x".repeat(300)}`, options: ["a", "b", "c"], correctIndex: 1 }));
    const r = await api("post", `/modules/${mod.id}/assignments`, "ivy", { title: "Big quiz", type: "mcq", questions });
    expect(r.status).toBe(201);
    expect(r.body.data.assignment.questionCount).toBe(60);
  });
});
