// Usage: npm run perf:api            (PERF_DELAY=40 by default: a database 80 ms away, like Atlas over the internet)
// Times the calls the website makes most, against a throwaway database that is "far away" (every message to it is delayed).
// On a database on the same machine every call looks fast and slow code hides; a remote one shows how many round trips a call
// really costs. Change PERF_DELAY (milliseconds each way) to try another distance; 0 measures with no delay.
process.env.NODE_ENV = "test";
await import("../tests/setup.env.js"); // secrets and switches for a throwaway server
process.env.AUTH_USER_CACHE_SECONDS ??= "10"; // as in real use
import net from "node:net";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

const mongod = await MongoMemoryServer.create();
const { hostname, port } = new URL(mongod.getUri());
let delay = 0;
let n = 0;
const proxy = net.createServer((c) => {
  const up = net.connect(Number(port), hostname);
  const pipe = (a, b) => a.on("data", (d) => (delay ? setTimeout(() => b.writable && b.write(d), delay) : b.write(d)));
  pipe(c, up);
  pipe(up, c);
  c.on("close", () => up.destroy());
  up.on("close", () => c.destroy());
  c.on("error", () => {});
  up.on("error", () => {});
});
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
await mongoose.connect(`mongodb://127.0.0.1:${proxy.address().port}/perf`);
mongoose.set("debug", () => { n++; });

const { createApp } = await import("../src/app.js");
const { User } = await import("../src/models/User.model.js");
const { signAccessToken } = await import("../src/utils/tokens.js");
const app = createApp();
{
    const mk = (userName, email, roles) => User.create({ userName, email, roles, password: "Passw0rdOk" });
    const admin = await mk("Admin", "admin@x.com", ["SuperAdmin"]);
    const ivy = await mk("Ivy", "ivy@x.com", ["Instructor"]);
    const sara = await mk("Sara", "sara@x.com", ["Student"]);
    const tok = { admin: signAccessToken(admin), ivy: signAccessToken(ivy), sara: signAccessToken(sara) };
    const call = (m, p, who, body) => { const r = request(app)[m](p).set("Authorization", `Bearer ${tok[who]}`); return body ? r.send(body) : r; };

    const course = (await call("post", "/courses", "admin", { title: "Prostho", price: 100000, status: "published", instructors: [String(ivy._id)] })).body.data.course;
    const mods = [];
    for (let i = 1; i <= 6; i++) {
      const m = (await call("post", `/courses/${course.id}/modules`, "admin", { title: `Module ${i}`, price: 50000, status: "published", instructors: [String(ivy._id)] })).body.data.module;
      mods.push(m);
      await call("post", `/modules/${m.id}/assignments`, "ivy", { title: `Quiz ${i}`, type: "mcq", status: "published", isRequired: true, questions: [{ text: "Q?", options: ["a", "b"], correctIndex: 0 }] });
    }
    await call("post", "/enrollments", "admin", { userId: String(sara._id), courseId: course.id });

    delay = Number(process.env.PERF_DELAY ?? 40); // one way, so 80 ms round trip
    const rows = [];
    const probe = async (label, m, path, who) => {
      n = 0;
      const t = Date.now();
      const r = await call(m, path, who);
      rows.push([label, r.status, n, Date.now() - t]);
    };
    await probe("/auth/me", "get", "/auth/me", "sara");
    await probe("/notifications/unread-count", "get", "/notifications/unread-count", "sara");
    await probe("/enrollments/me (student)", "get", "/enrollments/me?limit=100", "sara");
    await probe("/courses?limit=100", "get", "/courses?limit=100&sort=title", "sara");
    await probe("/courses/:id (student)", "get", `/courses/${course.id}`, "sara");
    await probe("/courses/:id/progress (6 modules)", "get", `/courses/${course.id}/progress`, "sara");
    await probe("/courses/:id/certificate", "get", `/courses/${course.id}/certificate`, "sara");
    await probe("/courses/:id/announcements", "get", `/courses/${course.id}/announcements`, "sara");
    await probe("/modules/:id (student)", "get", `/modules/${mods[0].id}`, "sara");
    await probe("/modules/:id/materials", "get", `/modules/${mods[0].id}/materials`, "sara");
    await probe("/modules/:id/assignments", "get", `/modules/${mods[0].id}/assignments`, "sara");
    await probe("/modules/:id/sessions", "get", `/modules/${mods[0].id}/sessions`, "sara");
    await probe("/modules/:id/progress", "get", `/modules/${mods[0].id}/progress`, "sara");
    await probe("/sessions?when=upcoming", "get", "/sessions?when=upcoming&limit=3", "sara");
    await probe("/orders?status=pending", "get", "/orders?status=pending&limit=3", "sara");
    await probe("/notifications?limit=5", "get", "/notifications?limit=5", "sara");
    await probe("/certificates/me", "get", "/certificates/me", "sara");
    await probe("/lab/cases?limit=30", "get", "/lab/cases?limit=30", "sara");
    await probe("/modules (instructor)", "get", "/modules", "ivy");
    await probe("/submissions queue", "get", "/submissions?status=submitted&limit=1", "ivy");
    await probe("/modules/:id/students", "get", `/modules/${mods[0].id}/students`, "ivy");
    await probe("/admin/dashboard", "get", "/admin/dashboard?days=7", "admin");
    await probe("/users?limit=15", "get", "/users?page=1&limit=15", "admin");
    await probe("/orders?limit=15 (admin)", "get", "/orders?page=1&limit=15", "admin");
    delay = 0;
    console.log(`
API call times with the database ${Number(process.env.PERF_DELAY ?? 40) * 2} ms away (round trip). A fresh server, so the first call of each kind includes loading.
`);
    console.log("Call".padEnd(40), "status".padStart(6), "queries".padStart(8), "time".padStart(8));
    for (const [l, s, q, ms] of rows) console.log(String(l).padEnd(40), String(s).padStart(6), String(q).padStart(8), `${ms} ms`.padStart(8));
    console.log("");
}
await mongoose.disconnect();
proxy.close();
await mongod.stop();
process.exit(0);
