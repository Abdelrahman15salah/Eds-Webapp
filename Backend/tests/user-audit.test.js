import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { AuditLog } from "../src/models/AuditLog.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

let admin, sara, token;
const api = (method, path, body) => {
  const r = request(app)[method](path).set("Authorization", `Bearer ${token}`);
  return body === undefined ? r : r.send(body);
};

beforeEach(async () => {
  await clearDb();
  admin = await User.create({ userName: "Admin", email: "admin@x.com", roles: ["SuperAdmin"], password: "Passw0rdOk" });
  sara = await User.create({ userName: "Sara", email: "sara@x.com", roles: ["Student"], password: "Passw0rdOk" });
  token = signAccessToken(admin);
});

describe("changes to people are recorded", () => {
  it("logs role and access changes with before and after, and can be filtered by kind", async () => {
    await api("patch", `/users/${sara._id}`, { roles: ["Student", "LabStaff"] });
    await api("patch", `/users/${sara._id}`, { isActive: false });
    await api("patch", `/users/${sara._id}`, { name: "Sara" }); // nothing changed, nothing logged

    const logs = (await api("get", "/audit-logs?entityType=user")).body.data.logs;
    expect(logs).toHaveLength(2);
    expect(logs.map((l) => l.action)).toEqual(["user.update", "user.update"]);
    const fields = logs.flatMap((l) => l.changes.map((c) => c.field)).sort();
    expect(fields).toEqual(["isActive", "roles"]);
    const roles = logs.flatMap((l) => l.changes).find((c) => c.field === "roles");
    expect(roles).toMatchObject({ from: ["Student"], to: ["Student", "LabStaff"] });
  });

  it("logs a deletion", async () => {
    await api("delete", `/users/${sara._id}`);
    expect(await AuditLog.countDocuments({ action: "user.delete", entityId: sara._id })).toBe(1);
  });
});
