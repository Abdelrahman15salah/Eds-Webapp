import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { forgetUsers } from "../src/utils/userCache.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

// The signed-in user is remembered for a few seconds so requests do not ask the database who is calling every time.
// The remembering must never let a change (deactivated, new role, signed out everywhere) go unnoticed.
const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

let admin, sara, tok;
const api = (method, path, who, body) => {
  const r = request(app)[method](path).set("Authorization", `Bearer ${tok[who]}`);
  return body === undefined ? r : r.send(body);
};

beforeEach(async () => {
  process.env.AUTH_USER_CACHE_SECONDS = "60"; // switch the memory ON for these tests (it is off in the others)
  forgetUsers();
  await clearDb();
  admin = await User.create({ userName: "Admin", email: "admin@x.com", roles: ["SuperAdmin"], password: "Passw0rdOk" });
  sara = await User.create({ userName: "Sara", email: "sara@x.com", roles: ["Student"], password: "Passw0rdOk" });
  tok = { admin: signAccessToken(admin), sara: signAccessToken(sara) };
});
afterEach(() => {
  delete process.env.AUTH_USER_CACHE_SECONDS;
  forgetUsers();
});

describe("remembering the signed-in user", () => {
  it("serves repeated requests without asking the database for the user again", async () => {
    expect((await api("get", "/auth/me", "sara")).status).toBe(200);
    await User.collection.updateOne({ _id: sara._id }, { $set: { userName: "Changed behind the app's back" } }); // bypasses every hook on purpose
    const again = await api("get", "/auth/me", "sara");
    expect(again.body.data.user.name).toBe("Sara"); // still the remembered copy
  });

  it("a deactivated account is refused by the very next request", async () => {
    expect((await api("get", "/auth/me", "sara")).status).toBe(200);
    expect((await api("patch", `/users/${sara._id}`, "admin", { isActive: false })).status).toBe(200);
    expect((await api("get", "/auth/me", "sara")).status).toBe(401);
  });

  it("a new role takes effect at once", async () => {
    expect((await api("get", "/users", "sara")).status).toBe(403);
    await api("patch", `/users/${sara._id}`, "admin", { roles: ["Student", "SuperAdmin"] });
    expect((await api("get", "/users", "sara")).status).toBe(200);
  });

  it("signing out everywhere ends the old token at once", async () => {
    expect((await api("get", "/auth/me", "sara")).status).toBe(200);
    await User.updateOne({ _id: sara._id }, { $inc: { tokenVersion: 1 } });
    expect((await api("get", "/auth/me", "sara")).status).toBe(401);
  });

  it("a remembered user can still change their own details", async () => {
    await api("get", "/auth/me", "sara"); // now remembered
    const r = await api("patch", "/auth/me", "sara", { name: "Sara Nabil", phoneNumber: "+201001234567" });
    expect(r.status).toBe(200);
    expect((await User.findById(sara._id)).userName).toBe("Sara Nabil");
    expect((await api("get", "/auth/me", "sara")).body.data.user.name).toBe("Sara Nabil");
  });

  it("is off unless asked for, so other tests always see the database", async () => {
    delete process.env.AUTH_USER_CACHE_SECONDS;
    await api("get", "/auth/me", "sara");
    await User.collection.updateOne({ _id: sara._id }, { $set: { userName: "Changed" } });
    expect((await api("get", "/auth/me", "sara")).body.data.user.name).toBe("Changed");
  });
});
