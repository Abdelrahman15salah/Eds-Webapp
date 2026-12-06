import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { Material } from "../src/models/Material.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { fakeStorage } from "../src/services/storage/fake.driver.js";
import { fakeVideo } from "../src/services/video/fake.driver.js";
import { drainViewJobs } from "../src/services/pdfView.service.js";
import { makePdf } from "./pdf.fixture.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

let admin, ivy, bob, sara, sam;
let tok;
let course, mod, otherMod;

const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MB = 1024 * 1024;

const api = (method, path, who, body) => {
  const r = request(app)[method](path);
  if (who) r.set("Authorization", `Bearer ${tok[who]}`);
  return body === undefined ? r : r.send(body);
};

beforeEach(async () => {
  await clearDb();
  fakeStorage.reset();
  fakeVideo.reset();
  const mk = (userName, email, roles) => User.create({ userName, email, roles, password: "Passw0rdOk" });
  admin = await mk("Admin", "admin@example.com", ["SuperAdmin"]);
  ivy = await mk("Ivy", "ivy@example.com", ["Instructor"]);
  bob = await mk("Bob", "bob@example.com", ["Instructor"]);
  sara = await mk("Sara", "sara@example.com", ["Student"]);
  sam = await mk("Sam", "sam@example.com", ["Student"]);
  tok = {};
  for (const [k, u] of Object.entries({ admin, ivy, bob, sara, sam })) tok[k] = signAccessToken(u);

  course = (await api("post", "/courses", "admin", { title: "Anatomy", price: 1000, status: "published" })).body.data.course;
  mod = (await api("post", `/courses/${course.id}/modules`, "admin", { title: "Module one", price: 500, status: "published", instructors: [String(ivy._id)] })).body.data.module;
  otherMod = (await api("post", `/courses/${course.id}/modules`, "admin", { title: "Module two", price: 500, status: "published" })).body.data.module;
});

const grant = (userId, moduleId) => api("post", "/enrollments", "admin", { userId: String(userId), moduleId });

// Creates a material and performs the "browser upload" with the fake storage.
const fileBody = (over = {}) => ({ title: "Lecture notes", kind: "file", fileName: "notes.pdf", mimeType: "application/pdf", size: PDF.length, ...over });
const makeFile = async ({ who = "ivy", moduleId = mod.id, body = {}, content = PDF, complete = true, upload = complete, publish = false } = {}) => {
  const created = await api("post", `/modules/${moduleId}/materials`, who, fileBody(body));
  if (created.status !== 201) return created;
  const id = created.body.data.material.id;
  const m = await Material.findById(id);
  if (upload) fakeStorage.put(m.file.key, content, m.file.mimeType);
  if (complete) await api("post", `/materials/${id}/complete`, who);
  if (publish) await api("patch", `/materials/${id}`, who, { status: "published" });
  return created;
};

describe("uploading files", () => {
  it("returns a signed upload link; key and storage details never leak", async () => {
    const res = await api("post", `/modules/${mod.id}/materials`, "ivy", fileBody());
    expect(res.status).toBe(201);
    const { material, upload } = res.body.data;
    expect(material).toMatchObject({ title: "Lecture notes", kind: "document", status: "draft", uploadStatus: "pending", order: 1 });
    expect(upload).toMatchObject({ method: "PUT", headers: { "Content-Type": "application/pdf" } });
    expect(upload.url).toContain("materials/");
    expect(JSON.stringify(res.body.data.material)).not.toMatch(/materials\//);
    expect(material.file).toEqual({ originalName: "notes.pdf", mimeType: "application/pdf", size: PDF.length });
  });

  it("enforces the type whitelist, matching content type, and size limits", async () => {
    const bad = (body) => api("post", `/modules/${mod.id}/materials`, "ivy", fileBody(body));
    expect((await bad({ fileName: "run.exe", mimeType: "application/octet-stream" })).body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect((await bad({ fileName: "x.svg", mimeType: "image/svg+xml" })).body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect((await bad({ fileName: "page.html", mimeType: "text/html" })).body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect((await bad({ fileName: "noext", mimeType: "application/pdf" })).body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect((await bad({ mimeType: "image/png" })).body.error.code).toBe("MIME_MISMATCH");
    expect((await bad({ size: 50 * MB + 1 })).body.error.code).toBe("FILE_TOO_LARGE");
    expect((await bad({ size: 50 * MB })).status).toBe(201);
    expect((await bad({ size: 0 })).status).toBe(400);
    expect((await bad({ kind: "audio" })).status).toBe(400);
  });

  it("complete verifies size and content, then the material is ready", async () => {
    const created = await makeFile({ complete: false });
    const id = created.body.data.material.id;
    expect((await api("post", `/materials/${id}/complete`, "ivy")).body.error.code).toBe("UPLOAD_NOT_FOUND"); // nothing uploaded yet
    const m = await Material.findById(id);
    fakeStorage.put(m.file.key, PDF, "application/pdf");
    const ok = await api("post", `/materials/${id}/complete`, "ivy");
    expect(ok.status).toBe(200);
    expect(ok.body.data.material.uploadStatus).toBe("ready");
    expect((await api("post", `/materials/${id}/complete`, "ivy")).status).toBe(200); // idempotent
  });

  it("rejects and deletes uploads whose size or content do not match", async () => {
    const wrongSize = await makeFile({ complete: false });
    const m1 = await Material.findById(wrongSize.body.data.material.id);
    fakeStorage.put(m1.file.key, Buffer.concat([PDF, Buffer.from("extra")]), "application/pdf");
    const r1 = await api("post", `/materials/${m1.id}/complete`, "ivy");
    expect(r1.status).toBe(422);
    expect(r1.body.error.code).toBe("UPLOAD_SIZE_MISMATCH");
    expect(fakeStorage.has(m1.file.key)).toBe(false);
    expect((await Material.findById(m1.id)).uploadStatus).toBe("failed");

    // HTML disguised as a PDF
    const html = Buffer.from("<html>pwn</htm");
    const disguised = await api("post", `/modules/${mod.id}/materials`, "ivy", fileBody({ size: html.length }));
    const m2 = await Material.findById(disguised.body.data.material.id);
    fakeStorage.put(m2.file.key, html, "application/pdf");
    const r2 = await api("post", `/materials/${m2.id}/complete`, "ivy");
    expect(r2.body.error.code).toBe("FILE_TYPE_MISMATCH");
    expect(fakeStorage.has(m2.file.key)).toBe(false);
  });

  it("a failed upload can be retried with a new link", async () => {
    const created = await makeFile({ complete: false });
    const m = await Material.findById(created.body.data.material.id);
    fakeStorage.put(m.file.key, Buffer.from("not a pdf at all"), "application/pdf");
    await api("post", `/materials/${m.id}/complete`, "ivy");
    const again = await api("post", `/materials/${m.id}/upload-url`, "ivy");
    expect(again.status).toBe(200);
    expect(again.body.data.material.uploadStatus).toBe("pending");
    const fresh = await Material.findById(m.id);
    expect(fresh.file.key).not.toBe(m.file.key);
    fakeStorage.put(fresh.file.key, PDF, "application/pdf");
    expect((await api("post", `/materials/${m.id}/complete`, "ivy")).body.data.material.uploadStatus).toBe("ready");
    expect((await api("post", `/materials/${m.id}/upload-url`, "ivy")).body.error.code).toBe("ALREADY_READY");
  });

  it("accepts a PNG image and reports the kind", async () => {
    const res = await makeFile({ body: { fileName: "diagram.png", mimeType: "image/png", size: PNG.length }, content: PNG });
    expect(res.body.data.material.kind).toBe("image");
    const id = res.body.data.material.id;
    expect((await api("get", `/materials/${id}`, "ivy")).body.data.material.uploadStatus).toBe("ready");
  });

  it("only unverified uploads can be discarded", async () => {
    const pending = await makeFile({ complete: false });
    const pid = pending.body.data.material.id;
    const key = (await Material.findById(pid)).file.key;
    fakeStorage.put(key, PDF);
    expect((await api("delete", `/materials/${pid}`, "ivy")).status).toBe(200);
    expect(fakeStorage.has(key)).toBe(false);
    expect(await Material.countDocuments()).toBe(0);
    const ready = await makeFile();
    expect((await api("delete", `/materials/${ready.body.data.material.id}`, "ivy")).body.error.code).toBe("ALREADY_READY");
  });
});

describe("who can manage", () => {
  it("SuperAdmin and the assigned instructor can add; other instructors and students cannot", async () => {
    expect((await api("post", `/modules/${mod.id}/materials`, "admin", fileBody())).status).toBe(201);
    expect((await api("post", `/modules/${mod.id}/materials`, "ivy", fileBody())).status).toBe(201);
    expect((await api("post", `/modules/${mod.id}/materials`, "bob", fileBody())).body.error.code).toBe("NOT_ASSIGNED");
    expect((await api("post", `/modules/${mod.id}/materials`, "sara", fileBody())).status).toBe(403);
    expect((await api("post", `/modules/${otherMod.id}/materials`, "ivy", fileBody())).status).toBe(403); // not assigned there
    expect((await api("post", `/modules/${mod.id}/materials`, undefined, fileBody())).status).toBe(401);
  });

  it("instructors cannot read or change materials of modules they are not assigned to", async () => {
    const m = await makeFile({ who: "admin", moduleId: otherMod.id, publish: false });
    const id = m.body.data.material.id;
    for (const [method, path, body] of [
      ["get", `/materials/${id}`],
      ["get", `/materials/${id}/access`],
      ["get", `/modules/${otherMod.id}/materials`],
      ["patch", `/materials/${id}`, { title: "Hacked" }],
      ["post", `/materials/${id}/archive`],
    ]) {
      expect((await api(method, path, "ivy", body)).status).toBe(403);
    }
  });

  it("assigned instructor edits, publishes, archives and restores; changes are audited", async () => {
    const m = await makeFile();
    const id = m.body.data.material.id;
    const upd = await api("patch", `/materials/${id}`, "ivy", { title: "Renamed notes", status: "published" });
    expect(upd.body.data.material).toMatchObject({ title: "Renamed notes", status: "published" });
    expect((await api("post", `/materials/${id}/archive`, "ivy")).body.data.material.status).toBe("archived");
    expect((await api("post", `/materials/${id}/archive`, "ivy")).body.error.code).toBe("ALREADY_ARCHIVED");
    expect((await api("patch", `/materials/${id}`, "ivy", { title: "No edit" })).body.error.code).toBe("ARCHIVED");
    expect((await api("post", `/materials/${id}/restore`, "ivy")).body.data.material.status).toBe("draft");
    const logs = (await api("get", `/audit-logs?entityId=${id}`, "admin")).body.data.logs.map((l) => l.action);
    expect(logs).toEqual(expect.arrayContaining(["material.create", "material.update", "material.archive", "material.restore", "material.upload-verified"]));
  });

  it("cannot publish an unverified upload", async () => {
    const m = await makeFile({ complete: false });
    expect((await api("patch", `/materials/${m.body.data.material.id}`, "ivy", { status: "published" })).body.error.code).toBe("UPLOAD_NOT_READY");
  });

  it("reorders materials; must list every material once", async () => {
    const a = (await makeFile({ body: { title: "AAA" } })).body.data.material.id;
    const b = (await makeFile({ body: { title: "BBB" } })).body.data.material.id;
    expect((await api("put", `/modules/${mod.id}/materials/order`, "ivy", { materialIds: [a] })).body.error.code).toBe("INVALID_ORDER");
    const ok = await api("put", `/modules/${mod.id}/materials/order`, "ivy", { materialIds: [b, a] });
    expect(ok.body.data.materials.map((m) => m.title)).toEqual(["BBB", "AAA"]);
  });
});

describe("student access", () => {
  it("students without enrollment get 403; with enrollment they see only published, verified materials", async () => {
    const draft = await makeFile({ body: { title: "Draft doc" } });
    const live = await makeFile({ body: { title: "Live doc" }, publish: true });
    const unverified = await makeFile({ body: { title: "Unverified" }, complete: false });
    expect(draft.status).toBe(201);
    expect(unverified.status).toBe(201);

    expect((await api("get", `/modules/${mod.id}/materials`, "sara")).body.error.code).toBe("ACCESS_DENIED");
    await grant(sara._id, mod.id);
    const list = await api("get", `/modules/${mod.id}/materials`, "sara");
    expect(list.body.data.materials.map((m) => m.title)).toEqual(["Live doc"]);
    // instructor sees everything including drafts and pending uploads
    expect((await api("get", `/modules/${mod.id}/materials`, "ivy")).body.data.materials).toHaveLength(3);
    // a draft is invisible even by id
    expect((await api("get", `/materials/${draft.body.data.material.id}`, "sara")).status).toBe(404);
    expect((await api("get", `/materials/${live.body.data.material.id}`, "sara")).status).toBe(200);
    // another student without enrollment is refused
    expect((await api("get", `/materials/${live.body.data.material.id}`, "sam")).status).toBe(403);
  });

  it("a full-course enrollment covers every module; a single-module enrollment covers only that module", async () => {
    const a = await makeFile({ publish: true });
    const b = await makeFile({ who: "admin", moduleId: otherMod.id, publish: true });
    await grant(sara._id, mod.id);
    expect((await api("get", `/materials/${a.body.data.material.id}`, "sara")).status).toBe(200);
    expect((await api("get", `/materials/${b.body.data.material.id}`, "sara")).status).toBe(403);
    await api("post", "/enrollments", "admin", { userId: String(sam._id), courseId: course.id });
    expect((await api("get", `/materials/${a.body.data.material.id}`, "sam")).status).toBe(200);
    expect((await api("get", `/materials/${b.body.data.material.id}`, "sam")).status).toBe(200);
  });

  it("revoking an enrollment removes access", async () => {
    const m = await makeFile({ body: { allowDownload: true }, publish: true });
    const g = await grant(sara._id, mod.id);
    expect((await api("get", `/materials/${m.body.data.material.id}/access`, "sara")).status).toBe(200);
    await api("post", `/enrollments/${g.body.data.enrollment.id}/revoke`, "admin");
    expect((await api("get", `/materials/${m.body.data.material.id}/access`, "sara")).status).toBe(403);
  });

  it("archived materials disappear for students", async () => {
    const m = await makeFile({ publish: true });
    await grant(sara._id, mod.id);
    await api("post", `/materials/${m.body.data.material.id}/archive`, "ivy");
    expect((await api("get", `/modules/${mod.id}/materials`, "sara")).body.data.materials).toHaveLength(0);
    expect((await api("get", `/materials/${m.body.data.material.id}/access`, "sara")).status).toBe(404);
  });

  it("an instructor who is also an enrolled student reads published materials of other modules", async () => {
    const both = await User.create({ userName: "Dual", email: "dual@example.com", roles: ["Instructor", "Student"], password: "Passw0rdOk" });
    tok.dual = signAccessToken(both);
    const m = await makeFile({ publish: true });
    expect((await api("get", `/materials/${m.body.data.material.id}`, "dual")).status).toBe(403);
    await grant(both._id, mod.id);
    expect((await api("get", `/materials/${m.body.data.material.id}`, "dual")).status).toBe(200);
  });
});

describe("secure access links", () => {
  it("returns a short-lived download link with the original file name; inline only for pdf and images", async () => {
    const m = await makeFile({ body: { allowDownload: true }, publish: true });
    const id = m.body.data.material.id;
    await grant(sara._id, mod.id);
    const dl = await api("get", `/materials/${id}/access`, "sara");
    expect(dl.status).toBe(200);
    expect(dl.body.data).toMatchObject({ type: "file", fileName: "notes.pdf", mimeType: "application/pdf" });
    expect(dl.body.data.url).toBe(`/materials/${id}/download`); // students get a copy stamped with their mark
    expect(new Date(dl.body.data.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(new Date(dl.body.data.expiresAt).getTime()).toBeLessThanOrEqual(Date.now() + 5 * 60 * 1000 + 1000);
    expect((await api("get", `/materials/${id}/access?inline=true`, "sara")).body.data.url).toBe(`/materials/${id}/download?inline=true`);
    expect((await api("get", `/materials/${id}/access`, "ivy")).body.data.url).toContain("disposition=attachment"); // staff get the original

    const doc = await makeFile({ body: { fileName: "slides.txt", mimeType: "text/plain", size: 5, allowDownload: true }, content: Buffer.from("hello"), publish: true });
    expect((await api("get", `/materials/${doc.body.data.material.id}/access?inline=true`, "ivy")).body.data.url).toContain("disposition=attachment"); // txt is neither pdf nor image
  });

  it("never allows inline for office documents", async () => {
    const docx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
    const m = await makeFile({
      body: { fileName: "plan.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: docx.length, allowDownload: true },
      content: docx,
    });
    const res = await api("get", `/materials/${m.body.data.material.id}/access?inline=true`, "ivy");
    expect(res.body.data.url).toContain("disposition=attachment");
  });

  it("refuses links for unverified uploads", async () => {
    const m = await makeFile({ complete: false });
    expect((await api("get", `/materials/${m.body.data.material.id}/access`, "ivy")).body.error.code).toBe("UPLOAD_NOT_READY");
  });
});

describe("videos", () => {
  const videoBody = (over = {}) => ({ title: "Lecture one", kind: "video", fileName: "lecture.mp4", mimeType: "video/mp4", size: 100 * MB, ...over });

  it("creates a video on the host and returns TUS upload credentials", async () => {
    const res = await api("post", `/modules/${mod.id}/materials`, "ivy", videoBody());
    expect(res.status).toBe(201);
    expect(res.body.data.material).toMatchObject({ kind: "video", video: { status: "pending", durationSec: 0 } });
    expect(res.body.data.upload).toMatchObject({ type: "tus" });
    expect(res.body.data.upload.headers.VideoId).toBeTruthy();
    expect(res.body.data.material.file).toBeUndefined();
  });

  it("limits video type and size (500 MB)", async () => {
    const bad = (b) => api("post", `/modules/${mod.id}/materials`, "ivy", videoBody(b));
    expect((await bad({ size: 500 * MB + 1 })).body.error.code).toBe("FILE_TOO_LARGE");
    expect((await bad({ size: 500 * MB })).status).toBe(201);
    expect((await bad({ fileName: "a.avi", mimeType: "video/x-msvideo" })).body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect((await bad({ mimeType: "video/webm" })).body.error.code).toBe("MIME_MISMATCH");
  });

  it("the list of materials notices when the host has finished processing a video", async () => {
    const res = await api("post", `/modules/${mod.id}/materials`, "ivy", videoBody());
    const id = res.body.data.material.id;
    const videoId = res.body.data.upload.headers.VideoId;
    fakeVideo.setStatus(videoId, "processing");
    await api("post", `/materials/${id}/complete`, "ivy");
    await api("patch", `/materials/${id}`, "ivy", { status: "published" });
    await grant(sara._id, mod.id);

    // the student sees a video that is still being prepared...
    const early = await api("get", `/modules/${mod.id}/materials`, "sara");
    expect(early.body.data.materials[0].video.status).toBe("processing");
    // ...and as soon as the host is done, simply opening the list shows it as ready (no one has to press anything)
    fakeVideo.setStatus(videoId, "ready", 90);
    const later = await api("get", `/modules/${mod.id}/materials`, "sara");
    expect(later.body.data.materials[0].video).toEqual({ status: "ready", durationSec: 90 });
  });

  it("complete needs the host to have the file; playback waits for processing, then returns a signed embed", async () => {
    const res = await api("post", `/modules/${mod.id}/materials`, "ivy", videoBody());
    const id = res.body.data.material.id;
    const videoId = res.body.data.upload.headers.VideoId;

    expect((await api("post", `/materials/${id}/complete`, "ivy")).body.error.code).toBe("UPLOAD_NOT_FOUND");
    fakeVideo.setStatus(videoId, "processing");
    expect((await api("post", `/materials/${id}/complete`, "ivy")).body.data.material).toMatchObject({ uploadStatus: "ready", video: { status: "processing" } });
    await api("patch", `/materials/${id}`, "ivy", { status: "published" });
    await grant(sara._id, mod.id);

    const early = await api("get", `/materials/${id}/access`, "sara");
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("VIDEO_PROCESSING");

    fakeVideo.setStatus(videoId, "ready", 754);
    const ready = await api("get", `/materials/${id}/access`, "sara");
    expect(ready.status).toBe(200);
    expect(ready.body.data).toMatchObject({ type: "video" });
    expect(ready.body.data.embedUrl).toContain(videoId);
    expect(ready.body.data.embedUrl).toContain("token=");
    expect((await api("get", `/materials/${id}`, "sara")).body.data.material.video).toEqual({ status: "ready", durationSec: 754 });
  });

  it("a video that fails at the host is marked failed and can be re-uploaded", async () => {
    const res = await api("post", `/modules/${mod.id}/materials`, "ivy", videoBody());
    const id = res.body.data.material.id;
    fakeVideo.setStatus(res.body.data.upload.headers.VideoId, "failed");
    const r = await api("post", `/materials/${id}/complete`, "ivy");
    expect(r.body.error.code).toBe("VIDEO_FAILED");
    const again = await api("post", `/materials/${id}/upload-url`, "ivy");
    expect(again.body.data.upload.headers.VideoId).not.toBe(res.body.data.upload.headers.VideoId);
    expect(again.body.data.material.uploadStatus).toBe("pending");
  });

  it("students cannot get playback for a video they do not own", async () => {
    const res = await api("post", `/modules/${mod.id}/materials`, "ivy", videoBody());
    const id = res.body.data.material.id;
    fakeVideo.setStatus(res.body.data.upload.headers.VideoId, "ready");
    await api("post", `/materials/${id}/complete`, "ivy");
    await api("patch", `/materials/${id}`, "ivy", { status: "published" });
    expect((await api("get", `/materials/${id}/access`, "sam")).status).toBe(403);
  });
});

describe("course thumbnail", () => {
  const body = (o = {}) => ({ fileName: "cover.png", mimeType: "image/png", size: PNG.length, ...o });

  it("SuperAdmin uploads, verifies and replaces a thumbnail; the URL is signed and the key hidden", async () => {
    expect((await api("post", `/courses/${course.id}/thumbnail`, "ivy", body())).status).toBe(403);
    const up = await api("post", `/courses/${course.id}/thumbnail`, "admin", body());
    expect(up.status).toBe(200);
    expect(up.body.data.upload.url).toContain("thumbnails/");
    expect((await api("post", `/courses/${course.id}/thumbnail/complete`, "admin")).body.error.code).toBe("UPLOAD_NOT_FOUND");
    const key1 = fakeStorage.keys().length; // nothing uploaded yet
    expect(key1).toBe(0);

    const { Course } = await import("../src/models/Course.model.js");
    let c = await Course.findById(course.id);
    fakeStorage.put(c.thumbnailPending.key, PNG, "image/png");
    const done = await api("post", `/courses/${course.id}/thumbnail/complete`, "admin");
    expect(done.status).toBe(200);
    expect(done.body.data.course.hasThumbnail).toBe(true);
    expect(done.body.data.course.thumbnailUrl).toContain("thumbnails/");

    const shown = await api("get", `/courses/${course.id}`, "sara");
    expect(shown.body.data.course.thumbnailUrl).toContain("disposition=inline");
    expect(JSON.stringify(shown.body)).not.toMatch(/"key"/);
    expect((await api("get", "/courses", "sara")).body.data.courses[0].thumbnailUrl).toBeTruthy();

    // replace: old object is deleted
    c = await Course.findById(course.id);
    const oldKey = c.thumbnail.key;
    await api("post", `/courses/${course.id}/thumbnail`, "admin", body({ fileName: "new.png" }));
    c = await Course.findById(course.id);
    fakeStorage.put(c.thumbnailPending.key, PNG, "image/png");
    await api("post", `/courses/${course.id}/thumbnail/complete`, "admin");
    expect(fakeStorage.has(oldKey)).toBe(false);

    expect((await api("delete", `/courses/${course.id}/thumbnail`, "admin")).body.data.course.thumbnailUrl).toBeNull();
    expect((await api("delete", `/courses/${course.id}/thumbnail`, "admin")).status).toBe(404);
    expect((await api("get", `/courses/${course.id}`, "sara")).body.data.course.thumbnailUrl).toBeNull();
  });

  it("only small images with matching content are accepted", async () => {
    expect((await api("post", `/courses/${course.id}/thumbnail`, "admin", body({ fileName: "a.pdf", mimeType: "application/pdf" }))).body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect((await api("post", `/courses/${course.id}/thumbnail`, "admin", body({ size: 5 * MB + 1 }))).body.error.code).toBe("FILE_TOO_LARGE");
    await api("post", `/courses/${course.id}/thumbnail`, "admin", body());
    const { Course } = await import("../src/models/Course.model.js");
    const c = await Course.findById(course.id);
    fakeStorage.put(c.thumbnailPending.key, Buffer.from("PK\u0003\u0004zzzz"), "image/png");
    const r = await api("post", `/courses/${course.id}/thumbnail/complete`, "admin");
    expect(r.body.error.code).toBe("FILE_TYPE_MISMATCH");
  });
});

describe("view-only mode", () => {
  const real = makePdf(["Page one", "Page two", "Page three"]);
  const pdfBody = (o = {}) => ({ fileName: "slides.pdf", size: real.length, ...o });
  // creates + verifies a real PDF and waits for the page images
  const protectedPdf = async (over = {}) => {
    const res = await makeFile({ body: pdfBody(over.body), content: real, publish: true });
    await drainViewJobs();
    return res.body.data.material;
  };

  it("a protected PDF is turned into page images after it is verified", async () => {
    const created = await makeFile({ body: pdfBody(), content: real });
    const id = created.body.data.material.id;
    expect(created.body.data.material.allowDownload).toBe(false);
    await drainViewJobs();
    const m = (await api("get", `/materials/${id}`, "ivy")).body.data.material;
    expect(m.view).toEqual({ status: "ready", pageCount: 3 });
    expect(fakeStorage.keys().filter((k) => k.includes("/pages/"))).toHaveLength(3);
  });

  it("students get page images and a watermark, never the PDF file", async () => {
    const m = await protectedPdf();
    await grant(sara._id, mod.id);
    const access = await api("get", `/materials/${m.id}/access`, "sara");
    expect(access.status).toBe(200);
    expect(access.body.data).toMatchObject({ type: "pages", pageCount: 3, watermark: { text: expect.stringMatching(/^Sara.*EDS-[0-9A-F]{6}$/) } });
    expect(access.body.data.url).toBeUndefined();
    expect(JSON.stringify(access.body)).not.toMatch(/slides\.pdf|\.pdf/);

    const pages = await api("get", `/materials/${m.id}/pages`, "sara");
    expect(pages.status).toBe(200);
    expect(pages.body.data.pages.map((p) => p.n)).toEqual([1, 2, 3]);
    expect(pages.body.data.pages[0].url).toBe(`/materials/${m.id}/pages/1/image`);
    expect(pages.body.data.watermark.text).not.toContain("sara@example.com");
    expect(JSON.stringify(pages.body)).not.toMatch(/\.pdf/);
    const part = await api("get", `/materials/${m.id}/pages?from=2&to=2`, "sara");
    expect(part.body.data.pages.map((p) => p.n)).toEqual([2]);
    expect((await api("get", `/materials/${m.id}/pages?from=4`, "sara")).body.error.code).toBe("PAGE_OUT_OF_RANGE");
    // the material info itself carries no file location either
    expect(JSON.stringify((await api("get", `/materials/${m.id}`, "sara")).body)).not.toMatch(/materials\//);
  });

  it("students who do not own the module cannot see pages or access", async () => {
    const m = await protectedPdf();
    expect((await api("get", `/materials/${m.id}/pages`, "sam")).status).toBe(403);
    expect((await api("get", `/materials/${m.id}/access`, "sam")).status).toBe(403);
  });

  it("instructors and admins can still download the original (no watermark)", async () => {
    const m = await protectedPdf();
    const dl = await api("get", `/materials/${m.id}/access`, "ivy");
    expect(dl.body.data).toMatchObject({ type: "file", fileName: "slides.pdf" });
    expect(dl.body.data.url).toContain("disposition=attachment");
    expect(dl.body.data.watermark).toBeUndefined();
    expect((await api("get", `/materials/${m.id}/pages`, "admin")).body.data.pages).toHaveLength(3);
  });

  it("allowDownload lets students download the original; turning it off builds page images", async () => {
    const m = await makeFile({ body: pdfBody({ allowDownload: true }), content: real, publish: true });
    const id = m.body.data.material.id;
    await drainViewJobs();
    expect(m.body.data.material.view).toBeUndefined(); // no page images needed
    await grant(sara._id, mod.id);
    expect((await api("get", `/materials/${id}/access`, "sara")).body.data).toMatchObject({ type: "file" });

    const off = await api("patch", `/materials/${id}`, "ivy", { allowDownload: false });
    expect(off.body.data.material.allowDownload).toBe(false);
    await drainViewJobs();
    const after = await api("get", `/materials/${id}/access`, "sara");
    expect(after.body.data).toMatchObject({ type: "pages", pageCount: 3 });
    expect((await api("get", `/materials/${id}`, "ivy")).body.data.material.view.status).toBe("ready");
  });

  it("an unreadable PDF is marked failed, students see a clear message, and retrying works", async () => {
    const bad = Buffer.from("%PDF-1.7 this is not really a pdf at all");
    const created = await makeFile({ body: pdfBody({ size: bad.length }), content: bad, publish: true });
    const id = created.body.data.material.id;
    await drainViewJobs();
    expect((await api("get", `/materials/${id}`, "ivy")).body.data.material.view.status).toBe("failed");
    await grant(sara._id, mod.id);
    expect((await api("get", `/materials/${id}/access`, "sara")).body.error.code).toBe("VIEW_FAILED");
    expect((await api("get", `/materials/${id}/pages`, "sara")).body.error.code).toBe("NO_PAGES");
    // instructor retries with the same file: conversion restarts (and fails again for this file)
    await api("post", `/materials/${id}/complete`, "ivy");
    await drainViewJobs();
    expect((await api("get", `/materials/${id}`, "ivy")).body.data.material.view.status).toBe("failed");
  });

  it("only PDF, image and video can be view-only; other documents must allow download", async () => {
    const docx = { fileName: "plan.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 10 };
    expect((await api("post", `/modules/${mod.id}/materials`, "ivy", fileBody(docx))).body.error.code).toBe("VIEW_ONLY_NEEDS_PDF");
    expect((await api("post", `/modules/${mod.id}/materials`, "ivy", fileBody({ ...docx, allowDownload: true }))).status).toBe(201);
    const txt = await api("post", `/modules/${mod.id}/materials`, "ivy", fileBody({ fileName: "a.txt", mimeType: "text/plain", size: 5, allowDownload: true }));
    expect((await api("patch", `/materials/${txt.body.data.material.id}`, "ivy", { allowDownload: false })).body.error.code).toBe("VIEW_ONLY_NEEDS_PDF");
    const vid = { title: "Vid", kind: "video", fileName: "a.mp4", mimeType: "video/mp4", size: MB };
    const dv = await api("post", `/modules/${mod.id}/materials`, "ivy", { ...vid, allowDownload: true });
    expect(dv.status).toBe(201);
    expect(dv.body.data.material.allowDownload).toBe(true);
    expect((await api("post", `/modules/${mod.id}/materials`, "ivy", vid)).body.data.material.allowDownload).toBe(false);
  });

  it("view-only images come as an inline link with a watermark; downloadable ones as a file", async () => {
    const img = await makeFile({ body: { fileName: "x.png", mimeType: "image/png", size: PNG.length }, content: PNG, publish: true });
    await grant(sara._id, mod.id);
    const v = await api("get", `/materials/${img.body.data.material.id}/access`, "sara");
    expect(v.body.data).toMatchObject({ type: "image", watermark: { text: expect.stringContaining("Sara") } });
    expect(v.body.data.url).toBe(`/materials/${img.body.data.material.id}/image`);
  });

  it("videos always carry the student's watermark", async () => {
    const res = await api("post", `/modules/${mod.id}/materials`, "ivy", { title: "Vid", kind: "video", fileName: "a.mp4", mimeType: "video/mp4", size: MB });
    const id = res.body.data.material.id;
    fakeVideo.setStatus(res.body.data.upload.headers.VideoId, "ready");
    await api("post", `/materials/${id}/complete`, "ivy");
    await api("patch", `/materials/${id}`, "ivy", { status: "published" });
    await grant(sara._id, mod.id);
    const a = await api("get", `/materials/${id}/access`, "sara");
    expect(a.body.data.watermark.text).toMatch(/^Sara.*EDS-[0-9A-F]{6}$/);
  });

  it("limits how fast one student can fetch viewing links", async () => {
    const m = await protectedPdf();
    await grant(sara._id, mod.id);
    process.env.MATERIAL_VIEW_RATE_LIMIT_MAX = "3";
    try {
      const codes = [];
      for (let i = 0; i < 5; i++) codes.push((await api("get", `/materials/${m.id}/pages`, "sara")).status);
      expect(codes).toEqual([200, 200, 200, 429, 429]);
    } finally {
      delete process.env.MATERIAL_VIEW_RATE_LIMIT_MAX;
    }
  });

  it("deleting stored assets also removes page images", async () => {
    const m = await protectedPdf();
    expect(fakeStorage.keys().some((k) => k.includes("/pages/"))).toBe(true);
    const { removeStoredAsset } = await import("../src/services/material.service.js");
    await removeStoredAsset(await Material.findById(m.id));
    expect(fakeStorage.keys()).toHaveLength(0);
  });
});

describe("dashboard", () => {
  it("counts materials by kind and status", async () => {
    await makeFile({ publish: true });
    await api("post", `/modules/${mod.id}/materials`, "ivy", { title: "Vid", kind: "video", fileName: "a.mp4", mimeType: "video/mp4", size: MB });
    const d = (await api("get", "/admin/dashboard", "admin")).body.data.catalog;
    expect(d.materials).toMatchObject({ total: 2, video: 1, document: 1, image: 0, published: 1, draft: 1, archived: 0 });
  });
});

describe("personal watermark and downloads", () => {
  const real = makePdf(["Page one", "Page two"]);
  const dlRaw = (path, who) => api("get", path, who).buffer(true).parse((res, cb) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
  const pageBody = { fileName: "slides.pdf", size: real.length };

  it("a student's page image is stamped, private and different from the stored one", async () => {
    const m = (await makeFile({ body: pageBody, content: real, publish: true })).body.data.material;
    await drainViewJobs();
    await grant(sara._id, mod.id);
    const res = await dlRaw(`/materials/${m.id}/pages/1/image`, "sara");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/image\/png/);
    expect(res.headers["cache-control"]).toContain("no-store");
    const stored = fakeStorage.keys().find((k) => k.includes("/pages/"));
    expect(res.body.equals(fakeStorage.get ? await fakeStorage.get(stored) : res.body)).toBe(false);
    expect((await dlRaw(`/materials/${m.id}/pages/1/image`, "sam")).status).toBe(403);
    expect((await dlRaw(`/materials/${m.id}/pages/9/image`, "sara")).status).toBe(404);
  });

  it("a downloadable PDF is stamped for students, original for staff; view-only is refused", async () => {
    const m = (await makeFile({ body: { ...pageBody, allowDownload: true }, content: real, publish: true })).body.data.material;
    await grant(sara._id, mod.id);
    const stu = await dlRaw(`/materials/${m.id}/download`, "sara");
    expect(stu.status).toBe(200);
    expect(stu.headers["content-disposition"]).toContain("attachment");
    expect(stu.body.subarray(0, 5).toString()).toBe("%PDF-");
    expect(stu.body.equals(real)).toBe(false);
    const staff = await dlRaw(`/materials/${m.id}/download`, "ivy");
    expect(staff.body.equals(real)).toBe(true);

    await api("patch", `/materials/${m.id}`, "ivy", { allowDownload: false });
    expect((await dlRaw(`/materials/${m.id}/download`, "sara")).body.toString()).toContain("DOWNLOAD_DISABLED");
    expect((await dlRaw(`/materials/${m.id}/download`, "sam")).status).toBe(403);
  });

  it("images are stamped on view and on download", async () => {
    const sharp = (await import("sharp")).default;
    const png = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#ffffff" } }).png().toBuffer();
    const body = { fileName: "x.png", mimeType: "image/png", size: png.length };
    const view = (await makeFile({ body, content: png, publish: true })).body.data.material;
    await grant(sara._id, mod.id);
    const v = await dlRaw(`/materials/${view.id}/image`, "sara");
    expect(v.status).toBe(200);
    expect(v.body.equals(png)).toBe(false);
    const dl = (await makeFile({ body: { ...body, allowDownload: true }, content: png, publish: true })).body.data.material;
    expect((await dlRaw(`/materials/${dl.id}/download`, "sara")).body.equals(png)).toBe(false);
    expect((await dlRaw(`/materials/${dl.id}/image`, "ivy")).body.equals(png)).toBe(true);
  });

  it("videos give a download link only when the instructor allowed it", async () => {
    const make = async (allowDownload) => {
      const res = await api("post", `/modules/${mod.id}/materials`, "ivy", { title: "Vid", kind: "video", fileName: "a.mp4", mimeType: "video/mp4", size: MB, allowDownload });
      const id = res.body.data.material.id;
      fakeVideo.setStatus(res.body.data.upload.headers.VideoId, "ready");
      await api("post", `/materials/${id}/complete`, "ivy");
      await api("patch", `/materials/${id}`, "ivy", { status: "published" });
      return id;
    };
    const closed = await make(false);
    const open = await make(true);
    await grant(sara._id, mod.id);
    expect((await api("get", `/materials/${closed}/access`, "sara")).body.data.downloadUrl).toBeUndefined();
    const a = await api("get", `/materials/${open}/access`, "sara");
    expect(a.body.data.downloadUrl).toContain("download");
  });
});
