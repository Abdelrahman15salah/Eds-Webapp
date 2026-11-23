import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { Assignment } from "../src/models/Assignment.model.js";
import { Submission } from "../src/models/Submission.model.js";
import { Notification } from "../src/models/Notification.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { fakeStorage } from "../src/services/storage/fake.driver.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

const DAY = 24 * 3600 * 1000;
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
  fakeStorage.reset();
  const mk = (userName, email, roles) => User.create({ userName, email, roles, password: "Passw0rdOk" });
  admin = await mk("Admin", "admin@x.com", ["SuperAdmin"]);
  ivy = await mk("Ivy", "ivy@x.com", ["Instructor"]);
  bob = await mk("Bob", "bob@x.com", ["Instructor"]);
  sara = await mk("Sara", "sara@x.com", ["Student"]);
  sam = await mk("Sam", "sam@x.com", ["Student"]);
  kim = await mk("Kim", "kim@x.com", ["Student"]);
  tok = {};
  for (const [k, u] of Object.entries({ admin, ivy, bob, sara, sam, kim })) tok[k] = signAccessToken(u);

  course = (await api("post", "/courses", "admin", { title: "Prosthodontics", price: 1000, status: "published" })).body.data.course;
  mod = (await api("post", `/courses/${course.id}/modules`, "admin", { title: "Crowns", price: 500, status: "published", instructors: [String(ivy._id)] })).body.data.module;
  otherMod = (await api("post", `/courses/${course.id}/modules`, "admin", { title: "Bridges", price: 500, status: "published" })).body.data.module;
  await api("post", "/enrollments", "admin", { userId: String(sara._id), moduleId: mod.id }); // one module
  await api("post", "/enrollments", "admin", { userId: String(sam._id), courseId: course.id }); // whole course
});

// ---------- builders ----------
const questions = () => [
  { text: "Q1?", options: ["a", "b", "c"], correctIndex: 1, explanation: "because b" },
  { text: "Q2?", options: ["a", "b"], correctIndex: 0 },
  { text: "Q3?", options: ["a", "b", "c", "d"], correctIndex: 2 },
];
const mcq = (over = {}) => ({ title: "Crown quiz", type: "mcq", questions: questions(), status: "published", ...over });
const fileA = (over = {}) => ({ title: "Prepare a crown", type: "file", description: "Design a crown for tooth 36", status: "published", ...over });
const create = async (body, who = "ivy", moduleId = mod.id) => api("post", `/modules/${moduleId}/assignments`, who, body);
const notesOf = (userId, type) => Notification.find({ user: userId, ...(type ? { type } : {}) });

const asciiStl = Buffer.from("solid crown\nfacet normal 0 0 1\nendfacet\nendsolid crown\n");
const binaryStl = (triangles = 2) => {
  const b = Buffer.alloc(84 + 50 * triangles);
  b.writeUInt32LE(triangles, 80);
  return b;
};
const ply = Buffer.from("ply\nformat ascii 1.0\nelement vertex 0\nend_header\n");
const dcm = Buffer.concat([Buffer.alloc(128), Buffer.from("DICM"), Buffer.from("....")]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const STL_MIME = "model/stl";

// adds a file to a submission and "uploads" it
const addFile = async (subId, who, { fileName = "crown.stl", mimeType = STL_MIME, content = asciiStl, upload = true, complete = true } = {}) => {
  const r = await api("post", `/submissions/${subId}/files`, who, { fileName, mimeType, size: content.length });
  if (r.status !== 201) return r;
  const sub = await Submission.findById(subId);
  const entry = sub.files.id(r.body.data.file.id);
  if (upload) fakeStorage.put(entry.key, content, mimeType);
  if (complete) r.complete = await api("post", `/submissions/${subId}/files/${r.body.data.file.id}/complete`, who);
  return r;
};
const startSub = (assignmentId, who) => api("post", `/assignments/${assignmentId}/submissions`, who);

// ===================== instructor side =====================

describe("creating and editing assignments", () => {
  it("assigned instructor and SuperAdmin create; others cannot; defaults apply", async () => {
    const r = await create(mcq({ status: undefined }));
    expect(r.status).toBe(201);
    expect(r.body.data.assignment).toMatchObject({ type: "mcq", status: "draft", passMark: 60, maxAttempts: 1, isRequired: true, order: 1, questionCount: 3 });
    expect(r.body.data.assignment.questions[0].correctIndex).toBe(1); // staff see the answer key
    expect((await create(fileA(), "admin")).status).toBe(201);
    expect((await create(fileA(), "bob")).body.error.code).toBe("NOT_ASSIGNED");
    expect((await create(fileA(), "sara")).status).toBe(403);
    expect((await create(fileA(), "ivy", otherMod.id)).status).toBe(403);
    expect((await create(fileA(), null)).status).toBe(401);
  });

  it("validates the shape of each type", async () => {
    expect((await create({ title: "No questions", type: "mcq" })).status).toBe(400);
    expect((await create({ title: "File with questions", type: "file", questions: questions() })).status).toBe(400);
    expect((await create(mcq({ questions: [{ text: "Q", options: ["only one"], correctIndex: 0 }] }))).status).toBe(400);
    expect((await create(mcq({ questions: [{ text: "Q", options: ["a", "b"], correctIndex: 2 }] }))).status).toBe(400);
    expect((await create(mcq({ passMark: 101 }))).status).toBe(400);
    expect((await create(mcq({ maxAttempts: 0 }))).status).toBe(400);
    expect((await create(mcq({ maxAttempts: 11 }))).status).toBe(400);
    expect((await create(fileA({ dueAt: "next week" }))).status).toBe(400);
    expect((await create({ title: "x", type: "essay" })).status).toBe(400);
  });

  it("the instructor sets pass mark, attempts, due date and whether it is required", async () => {
    const due = new Date(Date.now() + 7 * DAY).toISOString();
    const r = await create(fileA({ passMark: 75, maxAttempts: 3, dueAt: due, isRequired: false }));
    expect(r.body.data.assignment).toMatchObject({ passMark: 75, maxAttempts: 3, isRequired: false });
    expect(new Date(r.body.data.assignment.dueAt).toISOString()).toBe(due);
  });

  it("students see only published assignments, with questions but never the answer key", async () => {
    await create(mcq({ status: "draft", title: "Hidden draft" }));
    const live = (await create(mcq({ title: "Live quiz" }))).body.data.assignment;
    const list = await api("get", `/modules/${mod.id}/assignments`, "sara");
    expect(list.body.data.assignments.map((a) => a.title)).toEqual(["Live quiz"]);
    const one = await api("get", `/assignments/${live.id}`, "sara");
    expect(one.body.data.assignment.questions[0]).toEqual({ id: expect.any(String), text: "Q1?", options: ["a", "b", "c"] });
    expect(JSON.stringify(one.body)).not.toMatch(/correctIndex|because b/);
    expect(one.body.data.assignment.mine).toMatchObject({ attemptsUsed: 0, attemptsLeft: 1, passed: false });
    // staff list shows the draft too
    expect((await api("get", `/modules/${mod.id}/assignments`, "ivy")).body.data.assignments).toHaveLength(2);
  });

  it("people without access are refused", async () => {
    const a = (await create(mcq())).body.data.assignment;
    expect((await api("get", `/modules/${mod.id}/assignments`, "kim")).body.error.code).toBe("ACCESS_DENIED");
    expect((await api("get", `/assignments/${a.id}`, "kim")).status).toBe(403);
    expect((await api("get", `/assignments/${a.id}`, "bob")).status).toBe(403);
    const other = (await create(mcq(), "admin", otherMod.id)).body.data.assignment;
    expect((await api("get", `/assignments/${other.id}`, "sara")).status).toBe(403); // she owns only module one
    const draft = (await create(mcq({ status: "draft" }))).body.data.assignment;
    expect((await api("get", `/assignments/${draft.id}`, "sara")).status).toBe(404);
  });

  it("publishing notifies the module's students once, however often it is edited", async () => {
    const a = (await create(mcq({ status: "draft" }))).body.data.assignment;
    expect(await notesOf(sara._id)).toHaveLength(0);
    await api("patch", `/assignments/${a.id}`, "ivy", { status: "published" });
    expect((await notesOf(sara._id, "assignment.published"))).toHaveLength(1);
    expect((await notesOf(sam._id, "assignment.published"))).toHaveLength(1);
    expect((await notesOf(kim._id))).toHaveLength(0);
    expect((await notesOf(ivy._id))).toHaveLength(0);
    await api("patch", `/assignments/${a.id}`, "ivy", { status: "draft" });
    await api("patch", `/assignments/${a.id}`, "ivy", { status: "published" });
    expect((await notesOf(sara._id, "assignment.published"))).toHaveLength(1);
    const direct = await create(mcq({ title: "Published directly" }));
    expect(direct.status).toBe(201);
    expect((await notesOf(sara._id, "assignment.published"))).toHaveLength(2);
  });

  it("edits fields, but questions are locked once students have answered; the type never changes", async () => {
    const a = (await create(mcq())).body.data.assignment;
    const upd = await api("patch", `/assignments/${a.id}`, "ivy", { passMark: 80, maxAttempts: 2, title: "Renamed quiz", type: "file" });
    expect(upd.body.data.assignment).toMatchObject({ passMark: 80, maxAttempts: 2, title: "Renamed quiz", type: "mcq" });
    const newQs = [{ text: "New?", options: ["x", "y"], correctIndex: 0 }];
    expect((await api("patch", `/assignments/${a.id}`, "ivy", { questions: newQs })).status).toBe(200);
    await api("post", `/assignments/${a.id}/attempts`, "sara", { answers: [0] });
    expect((await api("patch", `/assignments/${a.id}`, "ivy", { questions: questions() })).body.error.code).toBe("HAS_SUBMISSIONS");
    expect((await api("patch", `/assignments/${a.id}`, "ivy", { passMark: 50 })).status).toBe(200); // other fields stay editable
    expect((await api("patch", `/assignments/${a.id}`, "bob", { passMark: 1 })).status).toBe(403);
    expect((await api("patch", `/assignments/${a.id}`, "ivy", {})).status).toBe(400);
    const file = (await create(fileA())).body.data.assignment;
    expect((await api("patch", `/assignments/${file.id}`, "ivy", { questions: newQs })).body.error.code).toBe("NOT_MCQ");
  });

  it("archive hides it from students; restore returns a draft; every change is audited", async () => {
    const a = (await create(mcq())).body.data.assignment;
    expect((await api("post", `/assignments/${a.id}/archive`, "sara")).status).toBe(403);
    expect((await api("post", `/assignments/${a.id}/archive`, "ivy")).body.data.assignment.status).toBe("archived");
    expect((await api("post", `/assignments/${a.id}/archive`, "ivy")).body.error.code).toBe("ALREADY_ARCHIVED");
    expect((await api("get", `/assignments/${a.id}`, "sara")).status).toBe(404);
    expect((await api("patch", `/assignments/${a.id}`, "ivy", { passMark: 70 })).body.error.code).toBe("ARCHIVED");
    expect((await api("post", `/assignments/${a.id}/restore`, "ivy")).body.data.assignment.status).toBe("draft");
    const actions = (await api("get", `/audit-logs?entityId=${a.id}`, "admin")).body.data.logs.map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(["assignment.create", "assignment.archive", "assignment.restore"]));
  });
});

// ===================== MCQ =====================

describe("multiple-choice assignments", () => {
  const attempt = (id, who, answers) => api("post", `/assignments/${id}/attempts`, who, { answers });

  it("grades instantly and shows score; a full pass reveals the answers", async () => {
    const a = (await create(mcq())).body.data.assignment;
    const r = await attempt(a.id, "sara", [1, 0, 2]);
    expect(r.status).toBe(201);
    expect(r.body.data.submission).toMatchObject({ status: "graded", score: 100, passed: true, attemptNo: 1, autoGraded: true, late: false });
    expect(r.body.data.submission.review).toHaveLength(3);
    expect(r.body.data.submission.review[0]).toMatchObject({ yourAnswer: 1, correctIndex: 1, correct: true, explanation: "because b" });
    expect((await attempt(a.id, "sara", [1, 0, 2])).body.error.code).toBe("ALREADY_PASSED");
  });

  it("scores by percentage and respects the instructor's pass mark", async () => {
    const a = (await create(mcq({ passMark: 70, maxAttempts: 2 }))).body.data.assignment;
    const first = await attempt(a.id, "sara", [1, 0, 0]); // 2 of 3 = 66.7
    expect(first.body.data.submission).toMatchObject({ score: 66.7, passed: false });
    expect(first.body.data.attemptsLeft).toBe(1);
    expect(first.body.data.submission.review).toBeUndefined(); // answers stay hidden while attempts remain
    const second = await attempt(a.id, "sara", [1, 0, 2]);
    expect(second.body.data.submission).toMatchObject({ score: 100, passed: true, attemptNo: 2 });
    expect(second.body.data.submission.review).toBeDefined();
  });

  it("counts unanswered as wrong; failing the last attempt reveals the answers", async () => {
    const a = (await create(mcq({ maxAttempts: 1 }))).body.data.assignment;
    const r = await attempt(a.id, "sara", [-1, -1, -1]);
    expect(r.body.data.submission).toMatchObject({ score: 0, passed: false });
    expect(r.body.data.attemptsLeft).toBe(0);
    expect(r.body.data.submission.review[0]).toMatchObject({ yourAnswer: -1, correct: false });
    expect((await attempt(a.id, "sara", [1, 0, 2])).body.error.code).toBe("NO_ATTEMPTS_LEFT");
  });

  it("rejects malformed answers and people who may not attempt", async () => {
    const a = (await create(mcq())).body.data.assignment;
    expect((await attempt(a.id, "sara", [1, 0])).body.error.code).toBe("WRONG_ANSWER_COUNT");
    expect((await attempt(a.id, "sara", [1, 5, 2])).body.error.code).toBe("INVALID_ANSWER");
    expect((await attempt(a.id, "sara", [1, 0, 9])).status).toBe(400);
    expect((await attempt(a.id, "kim", [1, 0, 2])).status).toBe(403);
    expect((await attempt(a.id, "ivy", [1, 0, 2])).body.error.code).toBe("STAFF_CANNOT_SUBMIT");
    expect((await attempt(a.id, undefined, [1, 0, 2])).status).toBe(401);
    expect((await Submission.countDocuments())).toBe(0);
    const file = (await create(fileA())).body.data.assignment;
    expect((await attempt(file.id, "sara", [1])).body.error.code).toBe("NOT_MCQ");
  });

  it("flags late attempts but still accepts them", async () => {
    const a = (await create(mcq({ dueAt: new Date(Date.now() + DAY).toISOString() }))).body.data.assignment;
    await Assignment.updateOne({ _id: a.id }, { dueAt: new Date(Date.now() - DAY) });
    const r = await attempt(a.id, "sara", [1, 0, 2]);
    expect(r.status).toBe(201);
    expect(r.body.data.submission.late).toBe(true);
  });

  it("students read their own attempts; reveal rules apply; others cannot read them", async () => {
    const a = (await create(mcq({ maxAttempts: 2 }))).body.data.assignment;
    const first = (await attempt(a.id, "sara", [0, 1, 0])).body.data.submission;
    const mine = await api("get", `/assignments/${a.id}/my-submissions`, "sara");
    expect(mine.body.data.submissions).toHaveLength(1);
    expect(mine.body.data.submissions[0].review).toBeUndefined();
    expect(mine.body.data.standing).toMatchObject({ attemptsUsed: 1, attemptsLeft: 1, passed: false, bestScore: 0 });
    expect((await api("get", `/submissions/${first.id}`, "sara")).body.data.submission.review).toBeUndefined();
    expect((await api("get", `/submissions/${first.id}`, "sam")).status).toBe(404);
    // staff can always review answers and see who the student is
    const staff = await api("get", `/submissions/${first.id}`, "ivy");
    expect(staff.body.data.submission.review).toHaveLength(3);
    expect(staff.body.data.submission.student).toMatchObject({ name: "Sara", email: "sara@x.com" });
    expect((await api("get", `/submissions/${first.id}`, "bob")).status).toBe(404);
  });

  it("each student has their own attempts", async () => {
    const a = (await create(mcq())).body.data.assignment;
    await attempt(a.id, "sara", [1, 0, 2]);
    expect((await attempt(a.id, "sam", [1, 0, 2])).status).toBe(201);
    const list = await api("get", `/assignments/${a.id}/submissions`, "ivy");
    expect(list.body.data.submissions).toHaveLength(2);
  });

  it("MCQ scores cannot be changed by hand", async () => {
    const a = (await create(mcq())).body.data.assignment;
    const s = (await attempt(a.id, "sara", [0, 0, 0])).body.data.submission;
    expect((await api("post", `/submissions/${s.id}/grade`, "ivy", { score: 100 })).body.error.code).toBe("MCQ_AUTO_GRADED");
  });
});

// ===================== dental files =====================

describe("dental file assignments", () => {
  let a;
  beforeEach(async () => {
    a = (await create(fileA({ maxAttempts: 2 }))).body.data.assignment;
  });

  it("starts a draft (idempotent) and lists the student's attempts", async () => {
    const s1 = await startSub(a.id, "sara");
    expect(s1.status).toBe(201);
    expect(s1.body.data.submission).toMatchObject({ status: "draft", attemptNo: 1, files: [] });
    const again = await startSub(a.id, "sara");
    expect(again.status).toBe(200);
    expect(again.body.data.submission.id).toBe(s1.body.data.submission.id);
    expect((await startSub(a.id, "kim")).status).toBe(403);
    expect((await startSub(a.id, "ivy")).body.error.code).toBe("STAFF_CANNOT_SUBMIT");
    const mcqA = (await create(mcq())).body.data.assignment;
    expect((await startSub(mcqA.id, "sara")).body.error.code).toBe("NOT_FILE");
  });

  it("accepts STL, PLY, DICOM and images and verifies their content", async () => {
    const id = (await startSub(a.id, "sara")).body.data.submission.id;
    for (const f of [
      { fileName: "a.stl", mimeType: "model/stl", content: asciiStl },
      { fileName: "b.stl", mimeType: "application/octet-stream", content: binaryStl(3) },
      { fileName: "c.ply", mimeType: "text/plain", content: ply },
      { fileName: "d.dcm", mimeType: "application/dicom", content: dcm },
      { fileName: "e.png", mimeType: "image/png", content: PNG },
    ]) {
      const r = await addFile(id, "sara", f);
      expect(r.status, f.fileName).toBe(201);
      expect(r.complete.status, f.fileName).toBe(200);
    }
    const sub = await api("get", `/submissions/${id}`, "sara");
    expect(sub.body.data.submission.files).toHaveLength(5);
    expect(sub.body.data.submission.files.every((f) => f.ready)).toBe(true);
    expect(JSON.stringify(sub.body)).not.toMatch(/submissions\//); // storage keys never leak
  });

  it("refuses unsafe or unsupported files before upload", async () => {
    const id = (await startSub(a.id, "sara")).body.data.submission.id;
    const bad = (body) => api("post", `/submissions/${id}/files`, "sara", { size: 100, ...body });
    expect((await bad({ fileName: "x.exe", mimeType: "application/octet-stream" })).body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect((await bad({ fileName: "x.zip", mimeType: "application/zip" })).body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect((await bad({ fileName: "x.html", mimeType: "text/html" })).body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect((await bad({ fileName: "x.stl", mimeType: "text/html" })).body.error.code).toBe("MIME_MISMATCH");
    expect((await bad({ fileName: "x.stl", mimeType: STL_MIME, size: 100 * 1024 * 1024 + 1 })).body.error.code).toBe("FILE_TOO_LARGE");
    expect((await bad({ fileName: "x.png", mimeType: "image/png", size: 20 * 1024 * 1024 + 1 })).body.error.code).toBe("FILE_TOO_LARGE");
    expect((await bad({ fileName: "x.stl", mimeType: STL_MIME, size: 100 * 1024 * 1024 })).status).toBe(201);
  });

  it("rejects and removes files whose content does not match their type", async () => {
    const id = (await startSub(a.id, "sara")).body.data.submission.id;
    // text pretending to be a binary STL (wrong triangle count)
    const fake = await addFile(id, "sara", { fileName: "fake.stl", content: Buffer.from("this is not an stl file, just words".repeat(5)) });
    expect(fake.complete.status).toBe(422);
    expect(fake.complete.body.error.code).toBe("FILE_TYPE_MISMATCH");
    // a PLY without the magic word, a DICOM without DICM
    expect((await addFile(id, "sara", { fileName: "x.ply", mimeType: "text/plain", content: Buffer.from("not a ply file at all") })).complete.status).toBe(422);
    expect((await addFile(id, "sara", { fileName: "x.dcm", mimeType: "application/dicom", content: Buffer.alloc(200) })).complete.status).toBe(422);
    // size differs from the declared size
    const r = await api("post", `/submissions/${id}/files`, "sara", { fileName: "s.stl", mimeType: STL_MIME, size: 10 });
    const entry = (await Submission.findById(id)).files.id(r.body.data.file.id);
    fakeStorage.put(entry.key, asciiStl);
    expect((await api("post", `/submissions/${id}/files/${r.body.data.file.id}/complete`, "sara")).body.error.code).toBe("UPLOAD_SIZE_MISMATCH");
    // nothing was uploaded yet
    const r2 = await api("post", `/submissions/${id}/files`, "sara", { fileName: "n.stl", mimeType: STL_MIME, size: 10 });
    expect((await api("post", `/submissions/${id}/files/${r2.body.data.file.id}/complete`, "sara")).body.error.code).toBe("UPLOAD_NOT_FOUND");
    // rejected files are gone from the submission and from storage
    const sub = await Submission.findById(id);
    expect(sub.files).toHaveLength(1); // only the "n.stl" waiting for its upload
    expect(fakeStorage.keys().filter((k) => k.startsWith("submissions/"))).toHaveLength(0);
  });

  it("limits the number of files per submission", async () => {
    const id = (await startSub(a.id, "sara")).body.data.submission.id;
    for (let i = 0; i < 10; i++) expect((await addFile(id, "sara", { fileName: `f${i}.stl`, complete: false })).status).toBe(201);
    expect((await addFile(id, "sara", { fileName: "one-too-many.stl", complete: false })).body.error.code).toBe("TOO_MANY_FILES");
  });

  it("a submission needs verified files; handing it in flags late work", async () => {
    const id = (await startSub(a.id, "sara")).body.data.submission.id;
    expect((await api("post", `/submissions/${id}/submit`, "sara")).body.error.code).toBe("NO_FILES");
    const pending = await addFile(id, "sara", { upload: false, complete: false });
    expect((await api("post", `/submissions/${id}/submit`, "sara")).body.error.code).toBe("FILES_NOT_READY");
    expect((await api("delete", `/submissions/${id}/files/${pending.body.data.file.id}`, "sara")).status).toBe(200);
    await addFile(id, "sara", {});
    await Assignment.updateOne({ _id: a.id }, { dueAt: new Date(Date.now() - DAY) });
    const done = await api("post", `/submissions/${id}/submit`, "sara");
    expect(done.body.data.submission).toMatchObject({ status: "submitted", late: true });
    expect((await api("post", `/submissions/${id}/submit`, "sara")).body.error.code).toBe("NOT_DRAFT");
    expect((await addFile(id, "sara", { fileName: "late-add.stl", complete: false })).body.error.code).toBe("NOT_DRAFT");
  });

  it("work can be reopened and resubmitted until it is graded; others cannot touch it", async () => {
    const id = (await startSub(a.id, "sara")).body.data.submission.id;
    await addFile(id, "sara", {});
    await api("post", `/submissions/${id}/submit`, "sara");
    expect((await startSub(a.id, "sara")).body.error.code).toBe("ALREADY_SUBMITTED");
    expect((await api("post", `/submissions/${id}/reopen`, "sam")).status).toBe(404);
    expect((await api("post", `/submissions/${id}/reopen`, "ivy")).status).toBe(403);
    const re = await api("post", `/submissions/${id}/reopen`, "sara");
    expect(re.body.data.submission.status).toBe("draft");
    await addFile(id, "sara", { fileName: "better.stl", content: binaryStl(4) });
    const again = await api("post", `/submissions/${id}/submit`, "sara");
    expect(again.body.data.submission.files).toHaveLength(2);
    expect((await Submission.countDocuments({ user: sara._id }))).toBe(1); // still the same attempt
    await api("post", `/submissions/${id}/grade`, "ivy", { score: 80 });
    expect((await api("post", `/submissions/${id}/reopen`, "sara")).body.error.code).toBe("ALREADY_GRADED");
  });

  it("the instructor sees the queue, downloads the files and grades with feedback", async () => {
    const id = (await startSub(a.id, "sara")).body.data.submission.id;
    await addFile(id, "sara", {});
    await api("post", `/submissions/${id}/submit`, "sara");
    const sam1 = (await startSub(a.id, "sam")).body.data.submission.id;
    await addFile(sam1, "sam", {});
    await api("post", `/submissions/${sam1}/submit`, "sam");
    await startSub(a.id, "kim"); // forbidden, creates nothing

    expect((await api("get", `/assignments/${a.id}/submissions`, "sara")).status).toBe(403);
    expect((await api("get", `/assignments/${a.id}/submissions`, "bob")).status).toBe(403);
    const queue = await api("get", `/assignments/${a.id}/submissions?status=submitted`, "ivy");
    expect(queue.body.data.waitingForGrading).toBe(2);
    expect(queue.body.data.submissions[0].student.name).toBe("Sara"); // oldest first
    expect(queue.body.data.submissions[0].files[0].originalName).toBe("crown.stl");

    const fileId = queue.body.data.submissions[0].files[0].id;
    const dl = await api("get", `/submissions/${id}/files/${fileId}/access`, "ivy");
    expect(dl.body.data.url).toContain("disposition=attachment");
    expect((await api("get", `/submissions/${id}/files/${fileId}/access`, "sara")).status).toBe(200); // owner
    expect((await api("get", `/submissions/${id}/files/${fileId}/access`, "sam")).status).toBe(404);

    const graded = await api("post", `/submissions/${id}/grade`, "ivy", { score: 85.5, feedback: "Good margins, adjust the occlusal contact." });
    expect(graded.body.data.submission).toMatchObject({ status: "graded", score: 85.5, passed: true, feedback: "Good margins, adjust the occlusal contact." });
    expect((await api("get", `/assignments/${a.id}/submissions`, "ivy")).body.data.waitingForGrading).toBe(1);

    const note = (await notesOf(sara._id, "assignment.graded"))[0];
    expect(note.title).toBe("Graded: Prepare a crown");
    expect(note.body).toContain("85.5/100");
    expect(note.emailText).toContain("Good margins");

    const mine = await api("get", `/submissions/${id}`, "sara");
    expect(mine.body.data.submission).toMatchObject({ score: 85.5, passed: true, feedback: expect.stringContaining("margins") });
  });

  it("regrading updates the result and notifies again; bad scores and wrong people are refused", async () => {
    const id = (await startSub(a.id, "sara")).body.data.submission.id;
    expect((await api("post", `/submissions/${id}/grade`, "ivy", { score: 50 })).body.error.code).toBe("NOT_SUBMITTED");
    await addFile(id, "sara", {});
    await api("post", `/submissions/${id}/submit`, "sara");
    expect((await api("post", `/submissions/${id}/grade`, "sara", { score: 100 })).status).toBe(403);
    expect((await api("post", `/submissions/${id}/grade`, "bob", { score: 100 })).status).toBe(404); // not their module
    expect((await api("post", `/submissions/${id}/grade`, "ivy", { score: 101 })).status).toBe(400);
    expect((await api("post", `/submissions/${id}/grade`, "ivy", { score: -1 })).status).toBe(400);
    expect((await api("post", `/submissions/${id}/grade`, "ivy", { score: 70.3 })).status).toBe(400);
    expect((await api("post", `/submissions/${id}/grade`, "ivy", { score: 50 })).body.data.submission.passed).toBe(false);
    await new Promise((r) => setTimeout(r, 5));
    expect((await api("post", `/submissions/${id}/grade`, "admin", { score: 90 })).body.data.submission).toMatchObject({ score: 90, passed: true });
    expect(await notesOf(sara._id, "assignment.graded")).toHaveLength(2);
    const logs = (await api("get", `/audit-logs?entityId=${id}`, "admin")).body.data.logs;
    expect(logs.map((l) => l.action).sort()).toEqual(["submission.grade", "submission.regrade"]);
    expect(logs.find((l) => l.action === "submission.regrade").changes).toEqual(expect.arrayContaining([{ field: "score", from: 50, to: 90 }]));
  });

  it("the pass mark decides pass or fail; a failed attempt allows a retry until attempts run out", async () => {
    await api("patch", `/assignments/${a.id}`, "ivy", { passMark: 75 });
    const first = (await startSub(a.id, "sara")).body.data.submission.id;
    await addFile(first, "sara", {});
    await api("post", `/submissions/${first}/submit`, "sara");
    expect((await api("post", `/submissions/${first}/grade`, "ivy", { score: 74.5 })).body.data.submission.passed).toBe(false);

    const second = await startSub(a.id, "sara");
    expect(second.status).toBe(201);
    expect(second.body.data.submission.attemptNo).toBe(2);
    await addFile(second.body.data.submission.id, "sara", { fileName: "v2.stl" });
    await api("post", `/submissions/${second.body.data.submission.id}/submit`, "sara");
    await api("post", `/submissions/${second.body.data.submission.id}/grade`, "ivy", { score: 60 });
    expect((await startSub(a.id, "sara")).body.error.code).toBe("NO_ATTEMPTS_LEFT");
    const st = (await api("get", `/assignments/${a.id}/my-submissions`, "sara")).body.data.standing;
    expect(st).toMatchObject({ attemptsUsed: 2, attemptsLeft: 0, passed: false, bestScore: 74.5 });
  });

  it("after passing, no further attempts are accepted", async () => {
    const id = (await startSub(a.id, "sara")).body.data.submission.id;
    await addFile(id, "sara", {});
    await api("post", `/submissions/${id}/submit`, "sara");
    await api("post", `/submissions/${id}/grade`, "ivy", { score: 95 });
    expect((await startSub(a.id, "sara")).body.error.code).toBe("ALREADY_PASSED");
  });

  it("an archived assignment accepts no more work", async () => {
    const id = (await startSub(a.id, "sara")).body.data.submission.id;
    await api("post", `/assignments/${a.id}/archive`, "ivy");
    expect((await addFile(id, "sara", { complete: false })).status).toBe(404);
    expect((await startSub(a.id, "sam")).status).toBe(404);
  });
});

describe("instructor case files", () => {
  it("instructors attach case files; verified ones can be downloaded by students who own the module", async () => {
    const a = (await create(fileA())).body.data.assignment;
    const add = await api("post", `/assignments/${a.id}/attachments`, "ivy", { fileName: "case-scan.stl", mimeType: STL_MIME, size: binaryStl(2).length });
    expect(add.status).toBe(201);
    const fid = add.body.data.file.id;
    const entry = (await Assignment.findById(a.id)).attachments.id(fid);
    // not uploaded yet: hidden from students, unverified
    expect((await api("get", `/assignments/${a.id}`, "sara")).body.data.assignment.attachments).toHaveLength(0);
    expect((await api("post", `/assignments/${a.id}/attachments/${fid}/complete`, "ivy")).body.error.code).toBe("UPLOAD_NOT_FOUND");
    fakeStorage.put(entry.key, binaryStl(2), STL_MIME);
    const done = await api("post", `/assignments/${a.id}/attachments/${fid}/complete`, "ivy");
    expect(done.body.data.assignment.attachments[0]).toMatchObject({ originalName: "case-scan.stl", ready: true });

    const seen = await api("get", `/assignments/${a.id}`, "sara");
    expect(seen.body.data.assignment.attachments).toHaveLength(1);
    expect(JSON.stringify(seen.body)).not.toMatch(/assignments\//);
    const link = await api("get", `/assignments/${a.id}/attachments/${fid}/access`, "sara");
    expect(link.body.data.url).toContain("disposition=attachment");
    expect((await api("get", `/assignments/${a.id}/attachments/${fid}/access`, "kim")).status).toBe(403);
    expect((await api("post", `/assignments/${a.id}/attachments`, "sara", { fileName: "x.stl", mimeType: STL_MIME, size: 100 })).status).toBe(403);
    expect((await api("post", `/assignments/${a.id}/attachments`, "ivy", { fileName: "x.exe", mimeType: "application/octet-stream", size: 5 })).body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
  });

  it("a wrong-content case file is rejected and removed; instructors can delete attachments", async () => {
    const a = (await create(fileA())).body.data.assignment;
    const add = await api("post", `/assignments/${a.id}/attachments`, "ivy", { fileName: "bad.stl", mimeType: STL_MIME, size: 40 });
    const fid = add.body.data.file.id;
    fakeStorage.put((await Assignment.findById(a.id)).attachments.id(fid).key, Buffer.alloc(40, 7), STL_MIME);
    expect((await api("post", `/assignments/${a.id}/attachments/${fid}/complete`, "ivy")).body.error.code).toBe("FILE_TYPE_MISMATCH");
    expect((await Assignment.findById(a.id)).attachments).toHaveLength(0);
    expect(fakeStorage.keys()).toHaveLength(0);

    const ok = await api("post", `/assignments/${a.id}/attachments`, "ivy", { fileName: "ok.stl", mimeType: STL_MIME, size: asciiStl.length });
    fakeStorage.put((await Assignment.findById(a.id)).attachments.id(ok.body.data.file.id).key, asciiStl);
    expect((await api("delete", `/assignments/${a.id}/attachments/${ok.body.data.file.id}`, "bob")).status).toBe(403);
    expect((await api("delete", `/assignments/${a.id}/attachments/${ok.body.data.file.id}`, "ivy")).status).toBe(200);
    expect(fakeStorage.keys()).toHaveLength(0);
  });
});

// ===================== progress =====================

describe("dashboard", () => {
  it("shows assignments by type and how many are waiting for grading", async () => {
    const f = (await create(fileA())).body.data.assignment;
    await create(mcq({ status: "draft" }));
    const id = (await startSub(f.id, "sara")).body.data.submission.id;
    await addFile(id, "sara", {});
    await api("post", `/submissions/${id}/submit`, "sara");
    const d = (await api("get", "/admin/dashboard", "admin")).body.data.catalog.assignments;
    expect(d).toMatchObject({ total: 2, mcq: 1, file: 1, published: 1, draft: 1, waitingForGrading: 1 });
    await api("post", `/submissions/${id}/grade`, "ivy", { score: 90 });
    expect((await api("get", "/admin/dashboard", "admin")).body.data.catalog.assignments.waitingForGrading).toBe(0);
  });
});

describe("progress", () => {
  const pass = async (assignmentId, who) => (await api("post", `/assignments/${assignmentId}/attempts`, who, { answers: [1, 0, 2] })).body.data.submission;

  it("a module is complete when every required assignment is passed (optional ones do not count)", async () => {
    const q1 = (await create(mcq({ title: "Quiz 1" }))).body.data.assignment;
    const q2 = (await create(mcq({ title: "Quiz 2" }))).body.data.assignment;
    const bonus = (await create(mcq({ title: "Bonus", isRequired: false }))).body.data.assignment;
    await create(mcq({ title: "Draft quiz", status: "draft" })); // unpublished work does not count

    let p = (await api("get", `/modules/${mod.id}/progress`, "sara")).body.data.progress;
    expect(p).toMatchObject({ required: 2, passed: 0, completed: false });
    expect(p.items.map((i) => i.title)).toEqual(["Quiz 1", "Quiz 2", "Bonus"]);

    await pass(q1.id, "sara");
    await pass(bonus.id, "sara");
    p = (await api("get", `/modules/${mod.id}/progress`, "sara")).body.data.progress;
    expect(p).toMatchObject({ required: 2, passed: 1, completed: false });
    expect(p.items.find((i) => i.title === "Quiz 1")).toMatchObject({ status: "passed", bestScore: 100, attemptsUsed: 1 });

    await pass(q2.id, "sara");
    expect((await api("get", `/modules/${mod.id}/progress`, "sara")).body.data.progress).toMatchObject({ passed: 2, completed: true });
    // Sam has done nothing
    expect((await api("get", `/modules/${mod.id}/progress`, "sam")).body.data.progress).toMatchObject({ passed: 0, completed: false });
  });

  it("shows failed and waiting states", async () => {
    const q = (await create(mcq({ title: "Quiz" }))).body.data.assignment;
    const f = (await create(fileA({ title: "Case" }))).body.data.assignment;
    await api("post", `/assignments/${q.id}/attempts`, "sara", { answers: [0, 1, 0] });
    const id = (await startSub(f.id, "sara")).body.data.submission.id;
    await addFile(id, "sara", {});
    await api("post", `/submissions/${id}/submit`, "sara");
    const p = (await api("get", `/modules/${mod.id}/progress`, "sara")).body.data.progress;
    expect(p.items.find((i) => i.title === "Quiz").status).toBe("failed");
    expect(p.items.find((i) => i.title === "Case").status).toBe("submitted");
  });

  it("a module with no required assignments is not 'complete' yet", async () => {
    const p = (await api("get", `/modules/${mod.id}/progress`, "sara")).body.data.progress;
    expect(p).toMatchObject({ required: 0, completed: false });
  });

  it("staff can look at a student's progress; students cannot look at each other's", async () => {
    const q = (await create(mcq())).body.data.assignment;
    await pass(q.id, "sara");
    const asIvy = await api("get", `/modules/${mod.id}/progress?userId=${sara._id}`, "ivy");
    expect(asIvy.body.data.progress.completed).toBe(true);
    expect((await api("get", `/modules/${mod.id}/progress?userId=${sara._id}`, "admin")).body.data.progress.completed).toBe(true);
    expect((await api("get", `/modules/${mod.id}/progress?userId=${sara._id}`, "sam")).status).toBe(403);
    expect((await api("get", `/modules/${mod.id}/progress?userId=${sara._id}`, "bob")).status).toBe(403);
    expect((await api("get", `/modules/${mod.id}/progress`, "kim")).status).toBe(403);
  });

  it("course progress counts completed modules, only for modules the student owns", async () => {
    const q1 = (await create(mcq(), "ivy", mod.id)).body.data.assignment;
    const q2 = (await create(mcq(), "admin", otherMod.id)).body.data.assignment;
    await pass(q1.id, "sam");
    let c = (await api("get", `/courses/${course.id}/progress`, "sam")).body.data;
    expect(c).toMatchObject({ modulesCompleted: 1 });
    expect(c.modules).toHaveLength(2);
    await pass(q2.id, "sam");
    c = (await api("get", `/courses/${course.id}/progress`, "sam")).body.data;
    expect(c.modulesCompleted).toBe(2);
    // Sara owns only module one
    const s = (await api("get", `/courses/${course.id}/progress`, "sara")).body.data;
    expect(s.modules.map((m) => m.title)).toEqual(["Crowns"]);
    // staff look at a student's course progress
    expect((await api("get", `/courses/${course.id}/progress?userId=${sam._id}`, "admin")).body.data.modulesCompleted).toBe(2);
    expect((await api("get", `/courses/${course.id}/progress?userId=${sam._id}`, "sara")).status).toBe(403);
  });
});
