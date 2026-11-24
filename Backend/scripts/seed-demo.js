// Usage (with `npm run dev:memory` running): node scripts/seed-demo.js
// Fills the throwaway dev database with one course so the student screens have something to show:
// 2 modules, a PDF, a live session, a quiz, a dental-file assignment and an announcement.
// The student (student@eds.test) gets the first module only, so the "locked module" state can be seen too.
import PDFDocument from "pdfkit";

const API = process.env.API || "http://localhost:4000";
const PASSWORD = "Passw0rdOk";

class Client {
  jar = {};
  csrf = "";
  async call(method, path, body) {
    const res = await fetch(API + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        Cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join("; "),
        ...(this.csrf ? { "X-CSRF-Token": this.csrf } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      this.jar[pair.slice(0, i)] = pair.slice(i + 1);
    }
    if (this.jar.csrf_token) this.csrf = this.jar.csrf_token;
    const json = await res.json().catch(() => ({}));
    if (!json.success) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json.error ?? json)}`);
    return json.data;
  }
  get = (p) => this.call("GET", p);
  post = (p, b) => this.call("POST", p, b ?? {});
  login = (email) => this.post("/auth/login", { email, password: PASSWORD });
}

const pdf = () =>
  new Promise((resolve) => {
    const doc = new PDFDocument({ size: "A4" });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    for (let i = 1; i <= 3; i++) {
      if (i > 1) doc.addPage();
      doc.fontSize(26).text(`Crown preparation - page ${i}`, 60, 80);
      doc.fontSize(14).text("Reduce occlusally 1.5 to 2 mm. Keep a rounded shoulder margin and smooth all line angles.", 60, 140, { width: 470 });
    }
    doc.end();
  });

const admin = new Client();
await admin.login("admin@eds.test");
const instructor = new Client();
const ivy = (await instructor.login("instructor@eds.test")).user;
const student = new Client();
const sara = (await student.login("student@eds.test")).user;

const course = (await admin.post("/courses", { title: "Fixed Prosthodontics Essentials", category: "Prosthodontics", description: "From preparation to final restoration, step by step.", currency: "EGP", price: 600000, instructors: [ivy.id], status: "published" })).course;
const m1 = (await admin.post(`/courses/${course.id}/modules`, { title: "Tooth preparation", description: "Principles of crown and bridge preparation.", price: 250000, instructors: [ivy.id], status: "published" })).module;
const m2 = (await admin.post(`/courses/${course.id}/modules`, { title: "Impressions and temporaries", description: "Digital and conventional impressions, provisional restorations.", price: 250000, instructors: [ivy.id], status: "published" })).module;
await admin.post(`/courses/${course.id}/modules`, { title: "Cementation and finishing", description: "Choosing cements and finishing the margins.", price: 250000, instructors: [ivy.id], status: "published" });

// A PDF material (uploaded straight to the in-memory storage, then verified).
const file = await pdf();
const made = await instructor.post(`/modules/${m1.id}/materials`, { title: "Preparation guide", description: "Read this before the live session.", kind: "file", fileName: "preparation-guide.pdf", mimeType: "application/pdf", size: file.length, status: "published" });
const up = made.upload;
const put = await fetch(up.url.startsWith("http") ? up.url : API + up.url, { method: up.method || "PUT", headers: up.headers, body: file });
if (!put.ok) throw new Error(`upload failed ${put.status}`);
await instructor.post(`/materials/${made.material.id}/complete`);

const startsAt = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
await instructor.post(`/modules/${m1.id}/sessions`, { title: "Live: preparation Q&A", description: "Bring your questions.", startsAt, durationMin: 60, meetUrl: "https://meet.example.com/eds-prep" });

await instructor.post(`/modules/${m1.id}/assignments`, {
  title: "Preparation quiz", type: "mcq", passMark: 60, maxAttempts: 3, isRequired: true, status: "published",
  questions: [
    { text: "How much occlusal reduction does a full-ceramic crown usually need?", options: ["0.5 mm", "1.5 to 2 mm", "4 mm"], correctIndex: 1, explanation: "Less than 1.5 mm risks fracture; much more removes too much tooth." },
    { text: "Which margin design suits most all-ceramic crowns?", options: ["Feather edge", "Rounded shoulder", "Knife edge"], correctIndex: 1, explanation: "A rounded shoulder gives bulk of material without sharp stress points." },
  ],
});
await instructor.post(`/modules/${m1.id}/assignments`, { title: "Prepare a molar on the typodont", type: "file", description: "Upload a scan or photos of your finished preparation.", passMark: 60, maxAttempts: 3, isRequired: false, status: "published" });
await instructor.post(`/courses/${course.id}/announcements`, { title: "Welcome", body: "Welcome to the course! Start with the preparation guide and join the live Q&A." });

await admin.post("/enrollments", { userId: sara.id, moduleId: m1.id });
console.log(`Demo ready: course ${course.id}, module 1 ${m1.id} (student owns it), module 2 ${m2.id} (locked).`);
