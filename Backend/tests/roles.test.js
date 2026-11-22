import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

let admin, multi;
let tok;
beforeEach(async () => {
  await clearDb();
  admin = await User.create({ userName: "Admin", email: "a@example.com", roles: ["SuperAdmin"], password: "Passw0rdOk" });
  multi = await User.create({
    userName: "Multi",
    email: "m@example.com",
    roles: ["Student", "Instructor", "LabStaff"],
    password: "Passw0rdOk",
  });
  tok = { admin: signAccessToken(admin), multi: signAccessToken(multi) };
});

const api = (method, path, who, body) => {
  const r = request(app)[method](path).set("Authorization", `Bearer ${tok[who]}`);
  return body === undefined ? r : r.send(body);
};

describe("multiple roles", () => {
  it("defaults to Student and exposes roles in /auth/me", async () => {
    const u = await User.create({ userName: "New", email: "n@example.com", password: "Passw0rdOk" });
    expect(u.roles).toEqual(["Student"]);
    const me = await api("get", "/auth/me", "multi");
    expect(me.body.data.user.roles).toEqual(["Student", "Instructor", "LabStaff"]);
    expect(me.body.data.user.role).toBeUndefined();
  });

  it("model rejects empty, duplicate or unknown roles", async () => {
    const base = { userName: "X", email: "x@example.com", password: "Passw0rdOk" };
    await expect(User.create({ ...base, roles: [] })).rejects.toThrow();
    await expect(User.create({ ...base, roles: ["Student", "Student"] })).rejects.toThrow();
    await expect(User.create({ ...base, roles: ["Lab"] })).rejects.toThrow();
  });

  it("any role in the list grants access, and instructors can be assigned", async () => {
    // Instructor + other roles passes the instructor-only checks
    const course = await api("post", "/courses", "admin", { title: "Course one", price: 100, instructors: [String(multi._id)] });
    expect(course.status).toBe(201);
    const mod = await api("post", `/courses/${course.body.data.course.id}/modules`, "admin", { title: "Module one", price: 10, instructors: [String(multi._id)] });
    const edit = await api("patch", `/modules/${mod.body.data.module.id}`, "multi", { title: "Edited by multi" });
    expect(edit.status).toBe(200);
    // but being an Instructor does not make them SuperAdmin
    expect((await api("get", "/users", "multi")).status).toBe(403);
  });

  it("filters users holding any of the roles and counts each role in the dashboard", async () => {
    const res = await api("get", "/users?role=LabStaff", "admin");
    expect(res.body.data.users.map((u) => u.email)).toEqual(["m@example.com"]);
    const d = await api("get", "/admin/dashboard", "admin");
    expect(d.body.data.users.byRole).toMatchObject({ Student: 1, Instructor: 1, SuperAdmin: 1, LabStaff: 1 });
    expect(d.body.data.users.total).toBe(2);
  });
});

describe("migrate-roles pipeline", () => {
  it("converts role to roles and renames Lab to LabStaff, idempotently", async () => {
    const col = mongoose.connection.collection("users");
    await col.insertMany([
      { userName: "Old Admin", email: "oa@example.com", role: "SuperAdmin" },
      { userName: "Old Lab", email: "ol@example.com", role: "Lab" },
    ]);
    const pipeline = [
      {
        $set: {
          roles: {
            $cond: [{ $isArray: "$roles" }, "$roles", [{ $cond: [{ $eq: ["$role", "Lab"] }, "LabStaff", "$role"] }]],
          },
        },
      },
      { $unset: "role" },
    ];
    await col.updateMany({ role: { $exists: true } }, pipeline);
    await col.updateMany({ role: { $exists: true } }, pipeline);
    const rows = await col.find({ email: { $in: ["oa@example.com", "ol@example.com"] } }).sort({ email: 1 }).toArray();
    expect(rows.map((r) => r.roles)).toEqual([["SuperAdmin"], ["LabStaff"]]);
    expect(rows.every((r) => r.role === undefined)).toBe(true);
  });
});
