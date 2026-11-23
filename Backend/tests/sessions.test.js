import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { Job } from "../src/models/Job.model.js";
import { Session } from "../src/models/Session.model.js";
import { Notification } from "../src/models/Notification.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { fakeMailer } from "../src/services/mail/fake.driver.js";
import { runDueJobs, startScheduler, tick } from "../src/services/scheduler.service.js";
import { sendPendingEmails } from "../src/services/notification.service.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

const H = 3600 * 1000;
let admin, ivy, bob, sara, sam, kim;
let tok;
let course, mod, otherMod;

const api = (method, path, who, body) => {
  const r = request(app)[method](path);
  if (who) r.set("Authorization", `Bearer ${tok[who]}`);
  return body === undefined ? r : r.send(body);
};

beforeEach(async () => {
  await clearDb();
  fakeMailer.reset();
  const mk = (userName, email, roles, extra = {}) => User.create({ userName, email, roles, password: "Passw0rdOk", ...extra });
  admin = await mk("Admin", "admin@x.com", ["SuperAdmin"]);
  ivy = await mk("Ivy", "ivy@x.com", ["Instructor"]);
  bob = await mk("Bob", "bob@x.com", ["Instructor"]);
  sara = await mk("Sara", "sara@x.com", ["Student"]);
  sam = await mk("Sam", "sam@x.com", ["Student"]);
  kim = await mk("Kim", "kim@x.com", ["Student"]); // never enrolled
  tok = {};
  for (const [k, u] of Object.entries({ admin, ivy, bob, sara, sam, kim })) tok[k] = signAccessToken(u);

  course = (await api("post", "/courses", "admin", { title: "Perio", price: 1000, status: "published" })).body.data.course;
  mod = (await api("post", `/courses/${course.id}/modules`, "admin", { title: "Module one", price: 500, status: "published", instructors: [String(ivy._id)] })).body.data.module;
  otherMod = (await api("post", `/courses/${course.id}/modules`, "admin", { title: "Module two", price: 500, status: "published" })).body.data.module;
  await api("post", "/enrollments", "admin", { userId: String(sara._id), moduleId: mod.id }); // single module
  await api("post", "/enrollments", "admin", { userId: String(sam._id), courseId: course.id }); // whole course
});

const inFuture = (ms) => new Date(Date.now() + ms).toISOString();
const sessionBody = (over = {}) => ({ title: "Live Q&A", startsAt: inFuture(3 * 24 * H), durationMin: 60, meetUrl: "https://meet.google.com/abc-defg-hij", ...over });
const makeSession = async (over = {}, who = "ivy", moduleId = mod.id) => {
  const r = await api("post", `/modules/${moduleId}/sessions`, who, sessionBody(over));
  return r.body.data?.session ? r : r;
};
const notesOf = (userId) => Notification.find({ user: userId }).sort({ createdAt: 1 });

describe("scheduling sessions", () => {
  it("assigned instructor and SuperAdmin can schedule; others cannot", async () => {
    const ok = await makeSession();
    expect(ok.status).toBe(201);
    expect(ok.body.data.session).toMatchObject({ title: "Live Q&A", durationMin: 60, status: "scheduled", moduleId: mod.id, courseId: course.id });
    expect(new Date(ok.body.data.session.endsAt).getTime() - new Date(ok.body.data.session.startsAt).getTime()).toBe(60 * 60 * 1000);
    expect((await makeSession({}, "admin")).status).toBe(201);
    expect((await makeSession({}, "bob")).body.error.code).toBe("NOT_ASSIGNED");
    expect((await makeSession({}, "sara")).status).toBe(403);
    expect((await makeSession({}, "ivy", otherMod.id)).status).toBe(403);
    expect((await api("post", `/modules/${mod.id}/sessions`, undefined, sessionBody())).status).toBe(401);
  });

  it("validates time, duration and the meeting link", async () => {
    expect((await makeSession({ startsAt: inFuture(-H) })).body.error.code).toBe("SESSION_IN_PAST");
    expect((await makeSession({ startsAt: "tomorrow" })).status).toBe(400);
    expect((await makeSession({ durationMin: 5 })).status).toBe(400);
    expect((await makeSession({ durationMin: 481 })).status).toBe(400);
    expect((await makeSession({ meetUrl: "http://meet.google.com/x" })).status).toBe(400);
    expect((await makeSession({ meetUrl: "javascript:alert(1)" })).status).toBe(400);
    expect((await makeSession({ startsAt: "2030-01-01T20:00:00+02:00" })).status).toBe(201); // offsets are accepted
  });

  it("stores the start in UTC", async () => {
    const r = await makeSession({ startsAt: "2030-06-01T20:00:00+02:00" });
    expect(r.body.data.session.startsAt).toBe("2030-06-01T18:00:00.000Z");
  });
});

describe("notices when a session is created, moved or cancelled", () => {
  it("notifies enrolled students and assigned instructors, nobody else", async () => {
    await makeSession();
    expect((await notesOf(sara._id)).map((n) => n.type)).toEqual(["session.created"]);
    expect((await notesOf(sam._id)).map((n) => n.type)).toEqual(["session.created"]); // full-course owner
    expect((await notesOf(ivy._id)).map((n) => n.type)).toEqual(["session.created"]); // assigned instructor
    expect(await notesOf(kim._id)).toHaveLength(0); // not enrolled
    expect(await notesOf(bob._id)).toHaveLength(0); // other instructor
    expect(await notesOf(admin._id)).toHaveLength(0);
  });

  it("sessions of another module do not reach single-module students", async () => {
    await makeSession({}, "admin", otherMod.id);
    expect(await notesOf(sara._id)).toHaveLength(0); // Sara owns only module one
    expect(await notesOf(sam._id)).toHaveLength(1);
  });

  it("sends emails in the background with the time in Cairo and the join link", async () => {
    await makeSession({ startsAt: "2030-06-01T18:00:00Z" });
    expect(fakeMailer.outbox).toHaveLength(0); // nothing is sent inside the request
    await sendPendingEmails();
    const to = fakeMailer.outbox.map((m) => m.to).sort();
    expect(to).toEqual(["ivy@x.com", "sam@x.com", "sara@x.com"]);
    const mail = fakeMailer.outbox.find((m) => m.to === "sara@x.com");
    expect(mail.subject).toBe("New live session: Live Q&A");
    expect(mail.text).toContain("https://meet.google.com/abc-defg-hij");
    expect(mail.text).toContain("21:00"); // 18:00 UTC is 21:00 in Cairo in June (EEST)
    expect(mail.html).toContain("Live Q&amp;A");
    await sendPendingEmails();
    expect(fakeMailer.outbox).toHaveLength(3); // never sent twice
  });

  it("respects the email preference but still creates the in-app notice", async () => {
    const me = await api("patch", "/auth/me", "sara", { emailNotifications: false });
    expect(me.body.data.user.emailNotifications).toBe(false);
    await makeSession();
    await sendPendingEmails();
    expect((await notesOf(sara._id))).toHaveLength(1);
    expect(fakeMailer.outbox.map((m) => m.to)).not.toContain("sara@x.com");
  });

  it("moving the time notifies again with the new time; changing only the title does not", async () => {
    const s = (await makeSession()).body.data.session;
    expect((await api("patch", `/sessions/${s.id}`, "ivy", { title: "Renamed Q&A" })).status).toBe(200);
    expect(await notesOf(sara._id)).toHaveLength(1);
    const newTime = inFuture(5 * 24 * H);
    const moved = await api("patch", `/sessions/${s.id}`, "ivy", { startsAt: newTime });
    expect(moved.body.data.session.startsAt).toBe(newTime);
    const types = (await notesOf(sara._id)).map((n) => n.type);
    expect(types).toEqual(["session.created", "session.rescheduled"]);
    expect((await Session.findById(s.id)).version).toBe(2);
    // a link change also triggers a notice
    await api("patch", `/sessions/${s.id}`, "ivy", { meetUrl: "https://meet.google.com/new-link" });
    expect(await notesOf(sara._id)).toHaveLength(3);
  });

  it("cancelling notifies and blocks further edits", async () => {
    const s = (await makeSession()).body.data.session;
    expect((await api("post", `/sessions/${s.id}/cancel`, "bob")).status).toBe(403);
    const c = await api("post", `/sessions/${s.id}/cancel`, "ivy");
    expect(c.body.data.session).toMatchObject({ status: "cancelled" });
    expect((await notesOf(sam._id)).map((n) => n.type)).toEqual(["session.created", "session.cancelled"]);
    expect((await api("post", `/sessions/${s.id}/cancel`, "ivy")).body.error.code).toBe("ALREADY_CANCELLED");
    expect((await api("patch", `/sessions/${s.id}`, "ivy", { title: "Too late" })).body.error.code).toBe("SESSION_CANCELLED");
  });
});

describe("reminders", () => {
  it("creates a 24-hour and a 1-hour reminder job", async () => {
    const s = (await makeSession()).body.data.session;
    const jobs = await Job.find({ "payload.session": s.id }).sort({ runAt: 1 });
    expect(jobs.map((j) => j.payload.hours)).toEqual([24, 1]);
    expect(jobs[0].runAt.getTime()).toBe(new Date(s.startsAt).getTime() - 24 * H);
    expect(jobs[1].runAt.getTime()).toBe(new Date(s.startsAt).getTime() - 1 * H);
  });

  it("skips reminders that would already be in the past", async () => {
    const soon = (await makeSession({ startsAt: inFuture(3 * H) })).body.data.session;
    expect((await Job.find({ "payload.session": soon.id })).map((j) => j.payload.hours)).toEqual([1]);
    const verySoon = (await makeSession({ startsAt: inFuture(30 * 60 * 1000) })).body.data.session;
    expect(await Job.countDocuments({ "payload.session": verySoon.id })).toBe(0);
  });

  it("sends each reminder exactly once, at its time", async () => {
    const s = (await makeSession()).body.data.session;
    const start = new Date(s.startsAt).getTime();

    expect(await runDueJobs({ now: new Date(start - 25 * H) })).toBe(0); // too early
    expect(await runDueJobs({ now: new Date(start - 23 * H) })).toBe(1); // 24h reminder due
    expect((await notesOf(sara._id)).map((n) => n.type)).toEqual(["session.created", "session.reminder"]);
    expect((await notesOf(sara._id))[1].title).toContain("tomorrow");
    expect(await runDueJobs({ now: new Date(start - 22 * H) })).toBe(0); // nothing left yet

    expect(await runDueJobs({ now: new Date(start - 30 * 60 * 1000) })).toBe(1); // 1h reminder due
    const notes = await notesOf(sam._id);
    expect(notes.map((n) => n.type)).toEqual(["session.created", "session.reminder", "session.reminder"]);
    expect(notes[2].title).toContain("in 1 hour");
    expect(await runDueJobs({ now: new Date(start - 10 * 60 * 1000) })).toBe(0);
    expect(await Job.countDocuments({ status: "done" })).toBe(2);
    expect((await notesOf(kim._id))).toHaveLength(0);
  });

  it("running the same due job twice (a retry) never duplicates notifications", async () => {
    const s = (await makeSession()).body.data.session;
    const start = new Date(s.startsAt).getTime();
    await runDueJobs({ now: new Date(start - 23 * H) });
    await Job.updateMany({}, { $set: { status: "pending" } }); // pretend every job is retried
    await runDueJobs({ now: new Date(start - 23 * H) });
    expect((await notesOf(sara._id)).filter((n) => n.type === "session.reminder")).toHaveLength(1);
  });

  it("reminder emails include the join link and are sent by the tick", async () => {
    const s = (await makeSession()).body.data.session;
    const start = new Date(s.startsAt).getTime();
    const result = await tick(new Date(start - 23 * H));
    expect(result.jobs).toBe(1);
    expect(result.emails).toBeGreaterThan(0);
    const reminder = fakeMailer.outbox.find((m) => m.subject.startsWith("Reminder"));
    expect(reminder.text).toContain("https://meet.google.com/abc-defg-hij");
  });

  it("moving a session cancels the old reminders and schedules new ones", async () => {
    const s = (await makeSession()).body.data.session;
    const oldStart = new Date(s.startsAt).getTime();
    const newStart = new Date(inFuture(6 * 24 * H));
    await api("patch", `/sessions/${s.id}`, "ivy", { startsAt: newStart.toISOString() });
    const jobs = await Job.find({ "payload.session": s.id }).sort({ runAt: 1 });
    expect(jobs.filter((j) => j.status === "cancelled")).toHaveLength(2);
    expect(jobs.filter((j) => j.status === "pending").map((j) => j.payload.version)).toEqual([2, 2]);
    // the old time passes: nothing is sent
    expect(await runDueJobs({ now: new Date(oldStart - 23 * H) })).toBe(0);
    // the new 24h reminder works
    expect(await runDueJobs({ now: new Date(newStart.getTime() - 23 * H) })).toBe(1);
    expect((await notesOf(sara._id)).filter((n) => n.type === "session.reminder")).toHaveLength(1);
  });

  it("a cancelled session sends no reminders", async () => {
    const s = (await makeSession()).body.data.session;
    await api("post", `/sessions/${s.id}/cancel`, "ivy");
    expect(await runDueJobs({ now: new Date(new Date(s.startsAt).getTime() - 23 * H) })).toBe(0);
    expect((await notesOf(sara._id)).filter((n) => n.type === "session.reminder")).toHaveLength(0);
  });

  it("a stuck job (server died while running it) is picked up again", async () => {
    const s = (await makeSession()).body.data.session;
    const start = new Date(s.startsAt).getTime();
    await Job.updateOne({ "payload.hours": 24 }, { $set: { status: "processing", lockedUntil: new Date(start - 40 * H) } });
    expect(await runDueJobs({ now: new Date(start - 23 * H) })).toBe(1);
    expect((await notesOf(sara._id)).filter((n) => n.type === "session.reminder")).toHaveLength(1);
  });

  it("does not send a reminder after the session has started", async () => {
    const s = (await makeSession()).body.data.session;
    const start = new Date(s.startsAt).getTime();
    await runDueJobs({ now: new Date(start + 5 * 60 * 1000) }); // server was down until after the start
    expect((await notesOf(sara._id)).filter((n) => n.type === "session.reminder")).toHaveLength(0);
  });

  it("the background loop never starts during tests", () => {
    expect(startScheduler()).toBe(false);
  });
});

describe("email delivery", () => {
  it("retries failures and gives up after 5 attempts", async () => {
    await makeSession();
    fakeMailer.failNext(100);
    const t0 = Date.now();
    for (let i = 0; i < 6; i++) await sendPendingEmails({ now: new Date(t0 + i * 61 * 1000) });
    expect(fakeMailer.outbox).toHaveLength(0);
    const n = await Notification.findOne({ user: sara._id });
    expect(n.emailStatus).toBe("failed");
    expect(n.emailAttempts).toBe(5);
  });

  it("a failed email is retried later and then delivered", async () => {
    await makeSession();
    fakeMailer.failNext(3); // the first three sends fail (one for each recipient)
    const t0 = Date.now();
    await sendPendingEmails({ now: new Date(t0) });
    expect(fakeMailer.outbox).toHaveLength(0);
    await sendPendingEmails({ now: new Date(t0 + 30 * 1000) }); // too soon to retry
    expect(fakeMailer.outbox).toHaveLength(0);
    await sendPendingEmails({ now: new Date(t0 + 61 * 1000) });
    expect(fakeMailer.outbox).toHaveLength(3);
  });

  it("emails stuck in 'sending' after a crash are retried", async () => {
    await makeSession();
    await Notification.updateMany({}, { $set: { emailStatus: "sending", emailClaimedAt: new Date(Date.now() - 20 * 60 * 1000) } });
    await sendPendingEmails();
    expect(fakeMailer.outbox).toHaveLength(3);
  });

  it("does not email deactivated users", async () => {
    await makeSession();
    await User.updateOne({ _id: sara._id }, { isActive: false });
    await sendPendingEmails();
    expect(fakeMailer.outbox.map((m) => m.to)).not.toContain("sara@x.com");
  });
});

describe("viewing sessions", () => {
  it("only people with access see sessions and the meeting link", async () => {
    const s = (await makeSession()).body.data.session;
    expect((await api("get", `/modules/${mod.id}/sessions`, "kim")).body.error.code).toBe("ACCESS_DENIED");
    expect((await api("get", `/sessions/${s.id}`, "kim")).status).toBe(403);
    expect((await api("get", `/sessions/${s.id}`, "bob")).status).toBe(403);
    const mine = await api("get", `/sessions/${s.id}`, "sara");
    expect(mine.body.data.session.meetUrl).toBe("https://meet.google.com/abc-defg-hij");
    expect((await api("get", `/modules/${mod.id}/sessions`, "ivy")).body.data.sessions).toHaveLength(1);
    expect((await api("get", `/modules/${otherMod.id}/sessions`, "sara")).status).toBe(403); // she owns only module one
  });

  it("lists upcoming vs past sessions", async () => {
    await makeSession({ title: "Future one" });
    const past = await Session.create({ course: course.id, module: mod.id, title: "Old class", startsAt: new Date(Date.now() - 5 * 24 * H), durationMin: 60, meetUrl: "https://meet.google.com/x", createdBy: ivy._id });
    expect(past.title).toBe("Old class");
    const up = await api("get", `/modules/${mod.id}/sessions`, "sara");
    expect(up.body.data.sessions.map((s) => s.title)).toEqual(["Future one"]);
    const pastList = await api("get", `/modules/${mod.id}/sessions?when=past`, "sara");
    expect(pastList.body.data.sessions.map((s) => s.title)).toEqual(["Old class"]);
    expect((await api("get", `/modules/${mod.id}/sessions?when=all`, "sara")).body.data.sessions).toHaveLength(2);
  });

  it("a hidden (draft) module's sessions are invisible to students", async () => {
    await makeSession();
    await api("patch", `/modules/${mod.id}`, "admin", { status: "draft" });
    expect((await api("get", `/modules/${mod.id}/sessions`, "sara")).status).toBe(404);
  });

  it("'my calendar' shows what each person can attend or run", async () => {
    await makeSession({ title: "Module one live" });
    await makeSession({ title: "Module two live" }, "admin", otherMod.id);
    const titles = async (who) => (await api("get", "/sessions", who)).body.data.sessions.map((s) => s.title).sort();
    expect(await titles("sara")).toEqual(["Module one live"]); // only her module
    expect(await titles("sam")).toEqual(["Module one live", "Module two live"]); // whole course
    expect(await titles("ivy")).toEqual(["Module one live"]); // her module
    expect(await titles("admin")).toEqual(["Module one live", "Module two live"]);
    expect(await titles("kim")).toEqual([]);
    expect(await titles("bob")).toEqual([]);
  });
});

describe("announcements", () => {
  const post = (who, body, courseId = course.id) => api("post", `/courses/${courseId}/announcements`, who, body);

  beforeEach(async () => {
    await api("put", `/courses/${course.id}/instructors`, "admin", { instructors: [String(ivy._id)] });
  });

  it("the course instructor or SuperAdmin posts; others cannot", async () => {
    const ok = await post("ivy", { title: "Welcome", body: "Read chapter 1 first." });
    expect(ok.status).toBe(201);
    expect(ok.body.data.announcement).toMatchObject({ title: "Welcome", moduleId: null, author: { name: "Ivy" } });
    expect((await post("admin", { title: "From admin", body: "Hello" })).status).toBe(201);
    expect((await post("bob", { title: "Not mine", body: "x" })).body.error.code).toBe("NOT_ASSIGNED");
    expect((await post("sara", { title: "Student post", body: "x" })).status).toBe(403);
    expect((await post("ivy", { title: "Hi", body: "" })).status).toBe(400);
    expect((await post("ivy", { title: "Bad module", body: "x", moduleId: "64b000000000000000000000" })).body.error.code).toBe("INVALID_MODULE");
  });

  it("a course announcement reaches everyone enrolled in the course, nobody else", async () => {
    const r = await post("ivy", { title: "Exam date", body: "The exam is on Monday." });
    expect(r.body.data.recipients).toBe(2);
    expect((await notesOf(sara._id)).map((n) => n.type)).toEqual(["announcement.created"]);
    expect((await notesOf(sam._id))[0].title).toBe("Perio: Exam date");
    expect(await notesOf(kim._id)).toHaveLength(0);
    await sendPendingEmails();
    expect(fakeMailer.outbox.map((m) => m.to).sort()).toEqual(["sam@x.com", "sara@x.com"]);
    expect(fakeMailer.outbox[0].text).toContain("The exam is on Monday.");
  });

  it("a module announcement reaches only the owners of that module", async () => {
    await post("admin", { title: "Module two news", body: "Bring your kit", moduleId: otherMod.id });
    expect(await notesOf(sara._id)).toHaveLength(0); // owns module one only
    expect(await notesOf(sam._id)).toHaveLength(1); // owns the course
    // an instructor assigned to a module may post for it
    expect((await post("ivy", { title: "Mod one", body: "x", moduleId: mod.id })).status).toBe(201);
  });

  it("students read course-wide announcements and those of modules they own", async () => {
    await post("ivy", { title: "For everyone", body: "a" });
    await post("admin", { title: "Module one only", body: "b", moduleId: mod.id });
    await post("admin", { title: "Module two only", body: "c", moduleId: otherMod.id });
    const titles = async (who) => (await api("get", `/courses/${course.id}/announcements`, who)).body.data.announcements.map((a) => a.title).sort();
    expect(await titles("sara")).toEqual(["For everyone", "Module one only"]);
    expect(await titles("sam")).toEqual(["For everyone", "Module one only", "Module two only"]);
    expect(await titles("ivy")).toEqual(["For everyone", "Module one only", "Module two only"]);
    expect((await api("get", `/courses/${course.id}/announcements`, "kim")).body.error.code).toBe("ACCESS_DENIED");
    const filtered = await api("get", `/courses/${course.id}/announcements?moduleId=${mod.id}`, "sara");
    expect(filtered.body.data.announcements.map((a) => a.title)).toEqual(["Module one only"]);
  });

  it("edit and archive follow the same rights; archived ones disappear for students", async () => {
    const a = (await post("ivy", { title: "Original", body: "text" })).body.data.announcement;
    expect((await api("patch", `/announcements/${a.id}`, "bob", { title: "Hack" })).status).toBe(403);
    expect((await api("patch", `/announcements/${a.id}`, "ivy", { title: "Edited title" })).body.data.announcement.title).toBe("Edited title");
    expect(await notesOf(sara._id)).toHaveLength(1); // editing does not notify again
    expect((await api("post", `/announcements/${a.id}/archive`, "sara")).status).toBe(403);
    expect((await api("post", `/announcements/${a.id}/archive`, "ivy")).body.data.announcement.status).toBe("archived");
    expect((await api("post", `/announcements/${a.id}/archive`, "ivy")).body.error.code).toBe("ALREADY_ARCHIVED");
    expect((await api("patch", `/announcements/${a.id}`, "ivy", { title: "x y z" })).body.error.code).toBe("ARCHIVED");
    expect((await api("get", `/courses/${course.id}/announcements`, "sara")).body.data.announcements).toHaveLength(0);
    expect((await api("get", `/courses/${course.id}/announcements?status=archived`, "ivy")).body.data.announcements).toHaveLength(1);
    expect((await api("get", `/courses/${course.id}/announcements?status=archived`, "sara")).status).toBe(403);
  });

  it("unpublished courses stay hidden from students", async () => {
    await api("patch", `/courses/${course.id}`, "admin", { status: "draft" });
    expect((await api("get", `/courses/${course.id}/announcements`, "sara")).status).toBe(404);
  });
});

describe("notification inbox", () => {
  it("lists, counts, and marks notifications read; users only see their own", async () => {
    await makeSession({ title: "First" });
    await makeSession({ title: "Second" });
    const list = await api("get", "/notifications", "sara");
    expect(list.body.data.notifications).toHaveLength(2);
    expect(list.body.data.unreadCount).toBe(2);
    expect(list.body.data.notifications[0].title).toContain("Second"); // newest first
    expect(list.body.data.notifications[0].link).toMatchObject({ courseId: course.id, moduleId: mod.id });
    expect((await api("get", "/notifications/unread-count", "sara")).body.data.unreadCount).toBe(2);

    const id = list.body.data.notifications[0].id;
    expect((await api("post", `/notifications/${id}/read`, "sam")).status).toBe(404); // not hers
    expect((await api("post", `/notifications/${id}/read`, "sara")).body.data.notification.read).toBe(true);
    expect((await api("get", "/notifications/unread-count", "sara")).body.data.unreadCount).toBe(1);
    expect((await api("get", "/notifications?unread=true", "sara")).body.data.notifications).toHaveLength(1);
    expect((await api("post", "/notifications/read-all", "sara")).body.data.updated).toBe(1);
    expect((await api("get", "/notifications/unread-count", "sara")).body.data.unreadCount).toBe(0);
    expect((await api("get", "/notifications", undefined)).status).toBe(401);
    expect((await api("get", "/notifications?limit=1&page=2", "sara")).body.data.notifications).toHaveLength(1);
  });
});

describe("audit", () => {
  it("records session and announcement actions", async () => {
    await api("put", `/courses/${course.id}/instructors`, "admin", { instructors: [String(ivy._id)] });
    const s = (await makeSession()).body.data.session;
    await api("patch", `/sessions/${s.id}`, "ivy", { startsAt: inFuture(6 * 24 * H) });
    await api("post", `/sessions/${s.id}/cancel`, "ivy");
    await api("post", `/courses/${course.id}/announcements`, "ivy", { title: "Hello all", body: "x" });
    const actions = (await api("get", "/audit-logs?limit=50", "admin")).body.data.logs.map((l) => l.action);
    for (const a of ["session.create", "session.update", "session.cancel", "announcement.create"]) expect(actions).toContain(a);
  });
});
