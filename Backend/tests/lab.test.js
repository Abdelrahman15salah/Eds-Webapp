import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { LabCase, LabAddress } from "../src/models/LabCase.model.js";
import { Payment } from "../src/models/Payment.model.js";
import { Notification } from "../src/models/Notification.model.js";
import { AuditLog } from "../src/models/AuditLog.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { fakeStorage } from "../src/services/storage/fake.driver.js";
import { fakeProvider } from "../src/services/payments/index.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

let admin, dora, dan, carl, cleo, ivy;
let tok;

const api = (method, path, who, body) => {
  const r = request(app)[method](path);
  if (who) r.set("Authorization", `Bearer ${tok[who]}`);
  // The case currency follows the visitor's country: these tests say which one they mean in the body (USD = a visitor from the US).
  if (body?.currency === "USD") r.set("CF-IPCountry", "US");
  return body === undefined ? r : r.send(body);
};

beforeEach(async () => {
  await clearDb();
  fakeStorage.reset();
  const mk = (userName, email, roles) => User.create({ userName, email, roles, password: "Passw0rdOk" });
  admin = await mk("Admin", "admin@x.com", ["SuperAdmin"]);
  dora = await mk("Dora", "dora@x.com", ["LabStaff"]);
  dan = await mk("Dan", "dan@x.com", ["LabStaff"]);
  carl = await mk("Carl", "carl@x.com", ["Student"]);
  cleo = await mk("Cleo", "cleo@x.com", ["Student"]);
  ivy = await mk("Ivy", "ivy@x.com", ["Instructor"]);
  tok = {};
  for (const [k, u] of Object.entries({ admin, dora, dan, carl, cleo, ivy })) tok[k] = signAccessToken(u);
});

// ---------- builders ----------
const crown = (over = {}) => ({ restoration: "Crown", material: "Zircon", teeth: ["UR1", "UR2"], ...over });
const body = (over = {}) => ({ currency: "USD", patient: "Patient One", doctor: "Dr Carl", clinic: "Smile Clinic", groups: [crown()], ...over });
const create = async (over, who = "carl") => api("post", "/lab/cases", who, body(over));
const STL = Buffer.from("solid part\nendsolid part\n");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40)]);
const HEIC = Buffer.concat([Buffer.alloc(4), Buffer.from("ftypheic"), Buffer.alloc(20)]);

// adds a file the way the browser does: ask for a link, upload, then confirm
const addFile = async (caseId, who, category, { fileName = "scan.stl", mimeType = "model/stl", content = STL, complete = true } = {}) => {
  const r = await api("post", `/lab/cases/${caseId}/files`, who, { category, fileName, mimeType, size: content.length });
  if (r.status !== 201) return r;
  const c = await LabCase.findById(caseId);
  await fakeStorage.put(c.files.id(r.body.data.file.id).key, content, mimeType);
  if (complete) r.complete = await api("post", `/lab/cases/${caseId}/files/${r.body.data.file.id}/complete`, who);
  return r;
};
const sent = async (over, who = "carl") => {
  const id = (await create(over, who)).body.data.case.id;
  await addFile(id, who, "scan");
  const r = await api("post", `/lab/cases/${id}/submit`, who);
  expect(r.status).toBe(200);
  return r.body.data.case;
};
const approve = (id, amount) => api("post", `/lab/cases/${id}/price`, "admin", amount === undefined ? {} : { amount });
const assign = (id, who = "dora") => api("post", `/lab/cases/${id}/assign`, "admin", { userId: String({ dora, dan }[who]._id) });
const status = (id, to, who = "dora") => api("post", `/lab/cases/${id}/status`, who, { status: to });
const notes = (user, type) => Notification.find({ user: user._id, ...(type ? { type } : {}) });
const pay = async (id, who = "carl", method = "paypal") => {
  const co = await api("post", `/lab/cases/${id}/checkout`, who, { method });
  if (co.status !== 201) throw new Error("CHECKOUT " + co.status + " " + JSON.stringify(co.body));
  const p = co.body.data.payment;
  const r = await api("post", `/payments/${p.id}/simulate`, who, { outcome: "paid" });
  expect(r.status).toBe(200);
  return p;
};
const caseOf = async (id) => (await api("get", `/lab/cases/${id}`, "admin")).body.data.case;
// price approved, assigned and paid, so work can start
const ready = async (over) => {
  const c = await sent(over);
  await approve(c.id);
  await assign(c.id);
  await pay(c.id);
  return c;
};

describe("catalog and price preview", () => {
  it("shows the tooth chart, restorations, materials and the starting price list without signing in", async () => {
    const r = await api("get", "/public/lab/catalog");
    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(d.teeth).toHaveLength(32);
    expect(d.teeth.find((t) => t.id === "UR1")).toMatchObject({ fdi: "11", universal: "8", arch: "upper" });
    expect(d.teeth.find((t) => t.id === "LR8")).toMatchObject({ fdi: "48", universal: "32", arch: "lower" });
    expect(d.teeth.find((t) => t.id === "LL8")).toMatchObject({ fdi: "38", universal: "17" });
    expect(d.restorations.map((x) => x.name)).toContain("Implant Bridge");
    expect(d.materials).toContain("Emax");
    expect(d.services).toHaveLength(10);
    expect(d.services.find((s) => s.name === "C&B")).toMatchObject({ usd: 400, egp: 20000, unit: "unit" });
    expect(d.rushPercent).toBe(10);
    expect(d.fileRules.scan.extensions).toContain("zip");
  });

  it("prices per service per unit, and the material never changes the price", async () => {
    const q = (b) => api("post", "/public/lab/quote", null, b);
    const a = await q({ currency: "USD", groups: [crown({ material: "Zircon" })] });
    const b = await q({ currency: "USD", groups: [crown({ material: "Emax" })] });
    expect(a.body.data.quote).toMatchObject({ subtotal: 800, estimate: 800, lines: [{ service: "C&B", units: 2, unitPrice: 400, amount: 800 }] });
    expect(b.body.data.quote.estimate).toBe(800);
    expect((await q({ currency: "EGP", groups: [crown()] })).body.data.quote.estimate).toBe(40000);
  });

  it("adds rush, pink porcelain, per-arch pricing and flags what has no published price", async () => {
    const q = (b) => api("post", "/public/lab/quote", null, b).then((r) => r.body.data.quote);
    expect((await q({ currency: "USD", groups: [crown()], rush: true })).rushAmount).toBe(80); // 10% of 800
    const pink = await q({ currency: "USD", groups: [crown()], pinkPorcelain: true });
    expect(pink.lines.find((l) => l.service === "Additional Gingival")).toMatchObject({ units: 2, amount: 400 });
    expect(pink.estimate).toBe(1200);
    const arch = await q({ currency: "USD", groups: [{ restoration: "Full Arch / All-on-X", material: "Zircon", teeth: ["UR1", "UL1", "LR1"] }] });
    expect(arch.lines[0]).toMatchObject({ service: "Full Arch / All-on-X", units: 2, amount: 10000 }); // upper and lower
    const manual = await q({ currency: "USD", groups: [crown(), { restoration: "Inlay / Onlay", material: "Emax", teeth: ["LR6"] }] });
    expect(manual).toMatchObject({ estimate: null, unpriced: ["Inlay / Onlay"] });
    expect((await api("post", "/public/lab/quote", null, { currency: "USD", groups: [crown({ teeth: ["XX9"] })] })).status).toBe(400);
  });
});

describe("building a case", () => {
  it("any signed-in user can start a draft, and numbers are sequential", async () => {
    const a = await create();
    expect(a.status).toBe(201);
    expect(a.body.data.case).toMatchObject({ number: "EDS-D-0001", status: "draft", currency: "USD", patient: "Patient One" });
    expect(a.body.data.case.pricing).toMatchObject({ estimate: 800, approvedTotal: null, priceApproved: false });
    expect((await create({}, "cleo")).body.data.case.number).toBe("EDS-D-0002");
    expect((await create({}, "dora")).status).toBe(201); // staff can also be clients
    expect((await api("post", "/lab/cases", null, body())).status).toBe(401);
  });

  it("refuses clinically impossible prescriptions", async () => {
    const bad = async (over) => (await create(over)).body.error;
    expect((await bad({ groups: [crown(), crown({ teeth: ["UR2", "UR3"] })] })).code).toBe("TOOTH_IN_TWO_GROUPS");
    expect((await bad({ groups: [crown({ teeth: ["UR1", "UR1"] })] })).code).toBe("DUPLICATE_TOOTH");
    expect((await bad({ groups: [crown({ restoration: "Implant Crown" })] })).code).toBe("IMPLANT_LIBRARY_REQUIRED");
    expect((await bad({ groups: [crown({ restoration: "Wax-up / Mock-up", material: "Digital Waxup" })] })).code).toBe("WAXUP_PURPOSE_REQUIRED");
    expect((await bad({ groups: [crown({ restoration: "Bridge" })] })).code).toBe("BRIDGE_DETAILS_REQUIRED");
    expect((await bad({ groups: [crown({ bridge: { connection: "Bridge", roles: [] } })] })).code).toBe("NOT_A_BRIDGE");
    const bridge = (roles, connection = "Bridge", teeth = ["UR1", "UR2", "UR3"]) => ({ restoration: "Bridge", material: "Zircon", teeth, bridge: { connection, roles: roles.map((role, i) => ({ tooth: teeth[i], role })) } });
    expect((await bad({ groups: [bridge(["Retainer", "Retainer", "Retainer"])] })).code).toBe("BRIDGE_NO_PONTIC");
    expect((await bad({ groups: [bridge(["Retainer", "Pontic", "Retainer"], "Splinted")] })).code).toBe("SPLINT_HAS_PONTIC");
    expect((await bad({ groups: [bridge(["Pontic", "Pontic", "Pontic"])] })).code).toBe("BRIDGE_NO_RETAINER");
    expect((await bad({ groups: [bridge(["Retainer", "Pontic"])] })).code).toBe("BRIDGE_ROLES_INCOMPLETE");
    expect((await bad({ groups: [bridge(["Implant Retainer", "Pontic", "Retainer"])] })).code).toBe("BRIDGE_ROLE_INVALID");
  });

  it("accepts a bridge, an implant case with its library, and several groups", async () => {
    const r = await create({
      implantLibrary: "Straumann BLX",
      scanbody: "Straumann scanbody",
      groups: [
        { restoration: "Bridge", material: "Zircon", teeth: ["UR4", "UR5", "UR6"], bridge: { connection: "Bridge", ponticDesign: "Ovate", roles: [{ tooth: "UR4", role: "Retainer" }, { tooth: "UR5", role: "Pontic" }, { tooth: "UR6", role: "Retainer" }] } },
        { restoration: "Implant Crown", material: "Zircon", teeth: ["LL6"] },
        { restoration: "Wax-up / Mock-up", material: "Digital Waxup", teeth: ["UL1", "UL2"], waxupPurpose: "Diagnostic" },
      ],
    });
    expect(r.status).toBe(201);
    expect(r.body.data.case.groups).toHaveLength(3);
    // 3 C&B units + 1 implant unit + 2 mockup units
    expect(r.body.data.case.pricing.estimate).toBe(3 * 400 + 500 + 2 * 600);
  });

  it("a draft can be edited by its owner only, and the price follows", async () => {
    const id = (await create()).body.data.case.id;
    const r = await api("patch", `/lab/cases/${id}`, "carl", { groups: [crown({ teeth: ["UR1", "UR2", "UR3"] })], rush: true });
    expect(r.body.data.case.pricing).toMatchObject({ subtotal: 1200, rushAmount: 120, estimate: 1320 });
    expect((await api("patch", `/lab/cases/${id}`, "cleo", { patient: "X" })).status).toBe(404);
    expect((await api("patch", `/lab/cases/${id}`, "carl", {})).status).toBe(400);
    expect((await api("get", `/lab/cases/${id}`, "admin")).status).toBe(404); // staff do not see drafts
  });
});

describe("files", () => {
  it("takes scans, photos, X-rays, zip and heic, and checks what is really inside", async () => {
    const id = (await create()).body.data.case.id;
    expect((await addFile(id, "carl", "scan")).complete.status).toBe(200);
    expect((await addFile(id, "carl", "scan", { fileName: "all.zip", mimeType: "application/zip", content: ZIP })).complete.status).toBe(200);
    expect((await addFile(id, "carl", "photo", { fileName: "smile.heic", mimeType: "image/heic", content: HEIC })).complete.status).toBe(200);
    expect((await addFile(id, "carl", "xray", { fileName: "xray.png", mimeType: "image/png", content: PNG })).complete.status).toBe(200);
    const c = (await api("get", `/lab/cases/${id}`, "carl")).body.data.case;
    expect(c.files.map((f) => f.category).sort()).toEqual(["photo", "scan", "scan", "xray"]);
    expect(JSON.stringify(c)).not.toContain("lab/"); // storage keys never leave the server
  });

  it("refuses the wrong kinds, wrong content types, disguised files and oversized files", async () => {
    const id = (await create()).body.data.case.id;
    const ask = (b) => api("post", `/lab/cases/${id}/files`, "carl", b);
    expect((await ask({ category: "scan", fileName: "virus.exe", mimeType: "application/octet-stream", size: 10 })).body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect((await ask({ category: "scan", fileName: "photo.png", mimeType: "image/png", size: 10 })).status).toBe(400); // a photo is not a scan
    expect((await ask({ category: "photo", fileName: "a.png", mimeType: "image/jpeg", size: 10 })).body.error.code).toBe("MIME_MISMATCH");
    expect((await ask({ category: "scan", fileName: "big.stl", mimeType: "model/stl", size: 101 * 1024 * 1024 })).body.error.code).toBe("FILE_TOO_LARGE");
    expect((await ask({ category: "bogus", fileName: "a.stl", mimeType: "model/stl", size: 10 })).status).toBe(400);

    const fake = await addFile(id, "carl", "photo", { fileName: "pic.png", mimeType: "image/png", content: Buffer.from("<html>pretending</html>") });
    expect(fake.complete.status).toBe(422);
    expect(fake.complete.body.error.code).toBe("FILE_TYPE_MISMATCH");
    expect(fakeStorage.keys()).toHaveLength(0);
  });

  it("a customer cannot upload designer files, strangers see nothing, and files can be removed", async () => {
    const id = (await create()).body.data.case.id;
    expect((await addFile(id, "carl", "final", { fileName: "design.stl" })).status).toBe(403);
    expect((await addFile(id, "cleo", "scan")).status).toBe(404);
    const up = await addFile(id, "carl", "scan");
    const fileId = up.body.data.file.id;
    expect((await api("delete", `/lab/cases/${id}/files/${fileId}`, "cleo")).status).toBe(404);
    expect((await api("delete", `/lab/cases/${id}/files/${fileId}`, "carl")).status).toBe(200);
    expect(fakeStorage.keys()).toHaveLength(0);
  });

  it("gives short-lived download links to the owner and the staff on the case", async () => {
    const c = await sent();
    const fileId = c.files[0].id;
    const own = await api("get", `/lab/cases/${c.id}/files/${fileId}/access`, "carl");
    expect(own.status).toBe(200);
    expect(own.body.data.url).toContain("fake-storage.local");
    expect((await api("get", `/lab/cases/${c.id}/files/${fileId}/access`, "cleo")).status).toBe(404);
    expect((await api("get", `/lab/cases/${c.id}/files/${fileId}/access`, "dora")).status).toBe(404); // not assigned yet
    await assign(c.id);
    expect((await api("get", `/lab/cases/${c.id}/files/${fileId}/access`, "dora")).status).toBe(200);
    expect((await api("get", `/lab/cases/${c.id}/files/${fileId}/access`, "dan")).status).toBe(404);
  });
});

describe("sending a case", () => {
  it("needs a scan, then goes to the admins", async () => {
    const id = (await create()).body.data.case.id;
    const none = await api("post", `/lab/cases/${id}/submit`, "carl");
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe("SCAN_REQUIRED");
    await addFile(id, "carl", "photo", { fileName: "p.png", mimeType: "image/png", content: PNG });
    expect((await api("post", `/lab/cases/${id}/submit`, "carl")).status).toBe(400); // a photo is not a scan
    await addFile(id, "carl", "scan");
    expect((await api("post", `/lab/cases/${id}/submit`, "cleo")).status).toBe(404);
    const ok = await api("post", `/lab/cases/${id}/submit`, "carl");
    expect(ok.body.data.case).toMatchObject({ status: "submitted" });
    expect(await notes(admin, "lab.submitted")).toHaveLength(1);
    expect((await api("post", `/lab/cases/${id}/submit`, "carl")).status).toBe(409);
    expect((await api("patch", `/lab/cases/${id}`, "carl", { patient: "Changed" })).body.error.code).toBe("NOT_DRAFT");
    expect((await api("get", `/lab/cases/${id}`, "admin")).status).toBe(200); // staff see it now
  });

  it("recomputes the estimate when sent, in case prices changed in between", async () => {
    const id = (await create()).body.data.case.id;
    const list = (await api("get", "/lab/services", "admin")).body.data.services;
    await api("patch", `/lab/services/${list.find((s) => s.name === "C&B").id}`, "admin", { usd: 500 });
    await addFile(id, "carl", "scan");
    expect((await api("post", `/lab/cases/${id}/submit`, "carl")).body.data.case.pricing.estimate).toBe(1000);
  });

  it("physical delivery needs a saved address, which is copied onto the case", async () => {
    const id = (await create({ physicalDelivery: true })).body.data.case.id;
    await addFile(id, "carl", "scan");
    const no = await api("post", `/lab/cases/${id}/submit`, "carl");
    expect(no.status).toBe(409);
    expect(no.body.error.code).toBe("ADDRESS_REQUIRED");
    const addr = { organization: "Smile Clinic", recipient: "Dr Carl", phone: "+20 100 111 2222", governorate: "Cairo", city: "Nasr City", street: "1 Main St", maps: "https://maps.app.goo.gl/abc" };
    expect((await api("put", "/lab/address", "carl", { ...addr, phone: "abc" })).status).toBe(400);
    expect((await api("put", "/lab/address", "carl", { ...addr, maps: "https://evil.example/x" })).status).toBe(400);
    expect((await api("put", "/lab/address", "carl", addr)).status).toBe(200);
    expect((await api("get", "/lab/address", "carl")).body.data.address.city).toBe("Nasr City");
    expect((await api("get", "/lab/address", "cleo")).body.data.address).toBeNull();
    const ok = await api("post", `/lab/cases/${id}/submit`, "carl");
    expect(ok.body.data.case.delivery.address).toMatchObject({ recipient: "Dr Carl", governorate: "Cairo" });
    await api("put", "/lab/address", "carl", { ...addr, city: "Giza" });
    expect((await caseOf(id)).delivery.address.city).toBe("Nasr City"); // the case keeps the address it was sent with
  });
});

describe("price approval", () => {
  it("only SuperAdmin approves, defaulting to the estimate, and the customer is told", async () => {
    const c = await sent();
    expect((await api("post", `/lab/cases/${c.id}/price`, "carl", {})).status).toBe(403);
    expect((await api("post", `/lab/cases/${c.id}/price`, "dora", {})).status).toBe(403);
    const r = await approve(c.id);
    expect(r.body.data.case.pricing).toMatchObject({ approvedTotal: 800, priceApproved: true, paymentTiming: "before_work" });
    expect(r.body.data.case.payment).toMatchObject({ paid: false, payable: true });
    expect(await notes(carl, "lab.price_approved")).toHaveLength(1);
    expect((await approve(c.id, 700)).body.data.case.pricing.approvedTotal).toBe(700); // changed before payment
    expect(await AuditLog.countDocuments({ action: "labcase.price" })).toBe(2);
  });

  it("an item with no published price needs the amount typed in", async () => {
    const c = await sent({ groups: [crown(), { restoration: "Inlay / Onlay", material: "Emax", teeth: ["LR6"] }] });
    expect(c.pricing).toMatchObject({ estimate: null, unpriced: ["Inlay / Onlay"] });
    const no = await approve(c.id);
    expect(no.status).toBe(400);
    expect(no.body.error.code).toBe("AMOUNT_REQUIRED");
    expect((await approve(c.id, 1500)).body.data.case.pricing.approvedTotal).toBe(1500);
  });

  it("a price of zero means no charge and counts as paid", async () => {
    const c = await sent();
    const r = await approve(c.id, 0);
    expect(r.body.data.case.payment.paid).toBe(true);
    const late = await api("post", `/lab/cases/${c.id}/checkout`, "carl", { method: "paypal" });
    expect(late.status).toBe(409);
  });

  it("cannot be paid before approval, and the price is fixed once paid", async () => {
    const c = await sent();
    const early = await api("post", `/lab/cases/${c.id}/checkout`, "carl", { method: "paypal" });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("PRICE_NOT_APPROVED");
    await approve(c.id);
    await pay(c.id);
    const again = await approve(c.id, 100);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("ALREADY_PAID");
  });
});

describe("assigning and the designer's view", () => {
  it("only lab staff can be assigned, the designer is told, and designers see only their own cases", async () => {
    const c = await sent();
    const other = await sent({ patient: "Patient Two" }, "cleo");
    expect((await api("post", `/lab/cases/${c.id}/assign`, "admin", { userId: String(carl._id) })).body.error.code).toBe("NOT_LAB_STAFF");
    expect((await api("post", `/lab/cases/${c.id}/assign`, "dora", { userId: String(dora._id) })).status).toBe(403);
    const r = await assign(c.id, "dora");
    expect(r.body.data.case).toMatchObject({ status: "assigned", assignedTo: { name: "Dora" } });
    expect(await notes(dora, "lab.assigned")).toHaveLength(1);

    const mine = await api("get", "/lab/cases?scope=all", "dora");
    expect(mine.body.data.cases.map((x) => x.id)).toEqual([c.id]);
    expect(mine.body.data.cases[0].customer.email).toBe("carl@x.com");
    expect((await api("get", `/lab/cases/${other.id}`, "dora")).status).toBe(404);
    expect((await api("get", "/lab/cases?scope=all", "carl")).status).toBe(403);
    expect((await api("get", "/lab/cases?scope=all", "ivy")).status).toBe(403);
    const everything = await api("get", "/lab/cases?scope=all", "admin");
    expect(everything.body.data.cases).toHaveLength(2);
    expect(everything.body.data.counts).toMatchObject({ assigned: 1, submitted: 1 });
  });

  it("admin can find what needs attention, and sees the staff with their workload", async () => {
    const a = await sent();
    await sent({ patient: "Two" }, "cleo");
    await approve(a.id);
    await assign(a.id);
    const ids = async (q) => (await api("get", `/lab/cases?scope=all&attention=${q}`, "admin")).body.data.cases.map((c) => c.id);
    expect(await ids("unassigned")).toHaveLength(1);
    expect(await ids("awaiting_price")).toHaveLength(1);
    expect(await ids("awaiting_payment")).toEqual([a.id]);
    expect((await api("get", "/lab/cases?scope=all&search=two", "admin")).body.data.cases).toHaveLength(1);
    const staff = (await api("get", "/lab/staff", "admin")).body.data.staff;
    expect(staff.find((s) => s.name === "Dora").openCases).toBe(1);
    expect((await api("get", "/lab/staff", "dora")).status).toBe(403);
  });

  it("the customer never sees internal history or other people's emails", async () => {
    const c = await sent();
    await assign(c.id);
    const own = (await api("get", `/lab/cases/${c.id}`, "carl")).body.data.case;
    expect(own.events).toBeUndefined();
    expect(own.customer).toBeUndefined();
    expect((await caseOf(c.id)).events.length).toBeGreaterThan(1);
  });
});

describe("the work, with payment before work starts (the default)", () => {
  it("blocks work until the case is paid, then follows the designer's flow", async () => {
    const c = await sent();
    expect((await status(c.id, "in_progress")).status).toBe(404); // not assigned to Dora yet
    await assign(c.id);
    const noPrice = await status(c.id, "in_progress");
    expect(noPrice.body.error.code).toBe("PRICE_NOT_APPROVED");
    await approve(c.id);
    const unpaid = await status(c.id, "in_progress");
    expect(unpaid.status).toBe(409);
    expect(unpaid.body.error.code).toBe("PAYMENT_REQUIRED");
    await pay(c.id);
    expect((await status(c.id, "in_progress")).body.data.case.status).toBe("in_progress");
    expect(await notes(carl, "lab.status")).toHaveLength(1); // work started (the payment confirmation is a separate notification)
    expect((await status(c.id, "quality_check")).status).toBe(200);
    expect((await status(c.id, "in_progress")).status).toBe(200);
  });

  it("only the assigned designer or SuperAdmin can move a case, and only along allowed steps", async () => {
    const c = await ready();
    expect((await status(c.id, "in_progress", "carl")).status).toBe(403);
    expect((await status(c.id, "in_progress", "dan")).status).toBe(404);
    expect((await status(c.id, "completed")).body.error.code).toBe("INVALID_TRANSITION");
    expect((await api("post", `/lab/cases/${c.id}/status`, "dora", { status: "cancelled" })).status).toBe(400);
    expect((await status(c.id, "in_progress")).status).toBe(200);
    const early = await status(c.id, "design_ready");
    expect(early.body.error.code).toBe("NO_DESIGN_FILES");
  });

  it("a design needing the customer's approval goes through review, revision and approval", async () => {
    const c = await ready({ requireDesignApproval: true });
    await status(c.id, "in_progress");
    expect((await addFile(c.id, "dora", "preview", { fileName: "preview.stl" })).complete.status).toBe(200);
    expect((await addFile(c.id, "carl", "preview", { fileName: "x.stl" })).status).toBe(403);
    const dr = await status(c.id, "design_ready");
    expect(dr.body.data.case.designApproval.status).toBe("pending");
    expect(await notes(carl, "lab.design_ready")).toHaveLength(1);
    expect((await status(c.id, "completed")).body.error.code).toBe("DESIGN_NOT_APPROVED");

    // the customer asks for changes
    expect((await api("post", `/lab/cases/${c.id}/design/revision`, "cleo", { note: "More contact" })).status).toBe(404);
    expect((await api("post", `/lab/cases/${c.id}/design/revision`, "carl", { note: "" })).status).toBe(400);
    const rev = await api("post", `/lab/cases/${c.id}/design/revision`, "carl", { note: "More contact on the mesial side" });
    expect(rev.body.data.case).toMatchObject({ status: "revision_requested", designApproval: { status: "revision_requested" } });
    expect(rev.body.data.case.revisions).toEqual([expect.objectContaining({ note: "More contact on the mesial side", resolved: false })]);
    expect(await notes(dora, "lab.revision_requested")).toHaveLength(1);
    expect(await notes(admin, "lab.revision_requested")).toHaveLength(1);

    // the designer fixes it and sends it again
    expect((await status(c.id, "in_progress")).body.data.case.revisions[0].resolved).toBe(true);
    expect((await status(c.id, "design_ready")).body.data.case.designApproval.status).toBe("pending");

    // approved before the final files exist: stays open, the designer finishes it
    const ok = await api("post", `/lab/cases/${c.id}/design/approve`, "carl");
    expect(ok.body.data.case).toMatchObject({ status: "design_ready", designApproval: { status: "approved" } });
    expect(await notes(dora, "lab.design_approved")).toHaveLength(1);
    expect((await status(c.id, "completed")).body.error.code).toBe("NO_FINAL_FILES");
    await addFile(c.id, "dora", "final", { fileName: "final.stl" });
    const done = await status(c.id, "completed");
    expect(done.body.data.case.status).toBe("completed");
    expect(done.body.data.case.completedAt).toBeTruthy();
    expect((await api("post", `/lab/cases/${c.id}/design/approve`, "carl")).status).toBe(409);
  });

  it("approving when the final files are already there completes the case at once", async () => {
    const c = await ready({ requireDesignApproval: true });
    await status(c.id, "in_progress");
    await addFile(c.id, "dora", "preview", { fileName: "p.stl" });
    await addFile(c.id, "dora", "final", { fileName: "f.stl" });
    await status(c.id, "design_ready");
    expect((await api("post", `/lab/cases/${c.id}/design/approve`, "carl")).body.data.case.status).toBe("completed");
  });

  it("without the approval checkbox the designer completes it once the final files are in", async () => {
    const c = await ready();
    await status(c.id, "in_progress");
    await addFile(c.id, "dora", "preview", { fileName: "p.stl" });
    const dr = await status(c.id, "design_ready");
    expect(dr.body.data.case.designApproval.status).toBe("none");
    expect((await api("post", `/lab/cases/${c.id}/design/approve`, "carl")).status).toBe(409);
    expect((await status(c.id, "completed")).body.error.code).toBe("NO_FINAL_FILES");
    await addFile(c.id, "dora", "final", { fileName: "f.stl" });
    expect((await status(c.id, "completed")).status).toBe(200);
    expect(await notes(carl, "lab.status")).not.toHaveLength(0);
  });

  it("a customer can still ask for changes on a design that did not need approval", async () => {
    const c = await ready();
    await status(c.id, "in_progress");
    await addFile(c.id, "dora", "preview", { fileName: "p.stl" });
    await status(c.id, "design_ready");
    const rev = await api("post", `/lab/cases/${c.id}/design/revision`, "carl", { note: "Shorter please" });
    expect(rev.body.data.case.status).toBe("revision_requested");
  });
});

describe("paying at delivery", () => {
  const setTiming = (paymentTiming) => api("put", "/lab/settings", "admin", { rushPercent: 10, paymentTiming });

  it("work starts unpaid, but the final files stay locked until the case is paid", async () => {
    expect((await setTiming("on_delivery")).status).toBe(200);
    const c = await sent();
    await approve(c.id);
    await assign(c.id);
    expect((await status(c.id, "in_progress")).status).toBe(200); // no payment needed to start
    await addFile(c.id, "dora", "preview", { fileName: "p.stl" });
    await addFile(c.id, "dora", "final", { fileName: "f.stl" });
    await status(c.id, "design_ready");
    await status(c.id, "completed");

    const view = (await api("get", `/lab/cases/${c.id}`, "carl")).body.data.case;
    const preview = view.files.find((f) => f.category === "preview");
    const final = view.files.find((f) => f.category === "final");
    expect(final.locked).toBe(true);
    expect((await api("get", `/lab/cases/${c.id}/files/${preview.id}/access`, "carl")).status).toBe(200);
    const locked = await api("get", `/lab/cases/${c.id}/files/${final.id}/access`, "carl");
    expect(locked.status).toBe(402);
    expect(locked.body.error.code).toBe("PAYMENT_REQUIRED");
    expect((await api("get", `/lab/cases/${c.id}/files/${final.id}/access`, "dora")).status).toBe(200); // staff always

    await pay(c.id);
    expect((await api("get", `/lab/cases/${c.id}/files/${final.id}/access`, "carl")).status).toBe(200);
    expect((await api("get", `/lab/cases/${c.id}`, "carl")).body.data.case.files.find((f) => f.category === "final").locked).toBe(false);
  });
});

describe("paying with the payment layer", () => {
  it("creates a payment for the case at the approved price and settles it", async () => {
    const c = await sent();
    await approve(c.id, 1234);
    const p = (await api("post", `/lab/cases/${c.id}/checkout`, "carl", { method: "paypal", amount: 1 })).body.data.payment; // a tampered amount is ignored
    expect(p).toMatchObject({ labCaseId: c.id, orderId: null, amount: 1234, currency: "USD", status: "created" });
    expect((await api("post", `/lab/cases/${c.id}/checkout`, "cleo", { method: "paypal" })).status).toBe(404);
    expect((await api("post", `/lab/cases/${c.id}/checkout`, "carl", { method: "fawry" })).status).toBe(400); // Fawry is EGP only
    expect((await api("post", `/payments/${p.id}/simulate`, "carl", { outcome: "paid" })).body.data.payment.status).toBe("succeeded");
    const after = await caseOf(c.id);
    expect(after.payment).toMatchObject({ paid: true, method: "paypal" });
    expect((await notes(carl, "payment.confirmed"))[0].body).toContain("case");
    expect((await api("post", `/lab/cases/${c.id}/checkout`, "carl", { method: "paypal" })).body.error.code).toBe("ALREADY_PAID");
    expect((await api("get", `/lab/cases/${c.id}/payments`, "carl")).body.data.payments).toHaveLength(1);
    expect((await api("get", `/lab/cases/${c.id}/payments`, "cleo")).status).toBe(404);
  });

  it("changing the price closes the old attempt, and a late payment at the old price is flagged", async () => {
    const c = await sent();
    await approve(c.id, 1000);
    const p = (await api("post", `/lab/cases/${c.id}/checkout`, "carl", { method: "paypal" })).body.data.payment;
    await approve(c.id, 1100);
    expect((await Payment.findById(p.id)).status).toBe("cancelled");
    const row = await Payment.findById(p.id);
    const ev = { providerRef: row.providerRef, outcome: "paid", amount: 1000, currency: "USD" };
    await request(app).post("/payments/webhook/fake").set("x-fake-signature", fakeProvider.sign(ev)).send(ev);
    expect((await Payment.findById(p.id)).attention.code).toBe("CASE_PRICE_CHANGED");
    expect((await caseOf(c.id)).payment.paid).toBe(false);
    expect(await notes(admin, "payment.attention")).toHaveLength(1);
  });

  it("a transfer is reviewed and approved by SuperAdmin like any other payment", async () => {
    await api("put", "/settings/payment-methods", "admin", { methods: { instapay: { enabled: true, account: "lab@instapay" } } });
    const c = await sent({ currency: "EGP" });
    await approve(c.id);
    const p = (await api("post", `/lab/cases/${c.id}/checkout`, "carl", { method: "instapay" })).body.data.payment;
    expect(p).toMatchObject({ status: "awaiting_proof", amount: 40000, labCaseId: c.id });
    await api("post", `/payments/${p.id}/proof`, "carl", { fileName: "t.png", mimeType: "image/png", size: PNG.length });
    const row = await Payment.findById(p.id);
    await fakeStorage.put(row.proof.key, PNG, "image/png");
    expect((await api("post", `/payments/${p.id}/proof/complete`, "carl")).body.data.payment.status).toBe("under_review");
    expect((await notes(admin, "payment.review"))[0].body).toContain("case");
    expect((await approve(c.id, 100)).body.error.code).toBe("PAYMENT_UNDER_REVIEW");
    expect((await api("post", `/payments/${p.id}/approve`, "admin")).status).toBe(200);
    expect((await caseOf(c.id)).payment).toMatchObject({ paid: true, method: "instapay" });
  });

  it("SuperAdmin can record money received outside the website", async () => {
    const c = await sent();
    expect((await api("post", `/lab/cases/${c.id}/mark-paid`, "admin", { method: "cash" })).body.error.code).toBe("PRICE_NOT_APPROVED");
    await approve(c.id);
    expect((await api("post", `/lab/cases/${c.id}/mark-paid`, "carl", { method: "cash" })).status).toBe(403);
    expect((await api("post", `/lab/cases/${c.id}/mark-paid`, "admin", { method: "bitcoin" })).status).toBe(400);
    const r = await api("post", `/lab/cases/${c.id}/mark-paid`, "admin", { method: "cash", reference: "receipt 14" });
    expect(r.body.data.case.payment).toMatchObject({ paid: true, method: "cash" });
    expect((await api("post", `/lab/cases/${c.id}/mark-paid`, "admin", { method: "cash" })).body.error.code).toBe("ALREADY_PAID");
    expect(await AuditLog.countDocuments({ action: "labcase.mark-paid" })).toBe(1);
  });
});

describe("cancelling", () => {
  it("the customer can cancel before work starts, which closes open payments", async () => {
    const c = await sent();
    await approve(c.id);
    const p = (await api("post", `/lab/cases/${c.id}/checkout`, "carl", { method: "paypal" })).body.data.payment;
    expect((await api("post", `/lab/cases/${c.id}/cancel`, "cleo", {})).status).toBe(404);
    const r = await api("post", `/lab/cases/${c.id}/cancel`, "carl", { reason: "Changed my mind" });
    expect(r.body.data.case).toMatchObject({ status: "cancelled", cancelReason: "Changed my mind" });
    expect((await Payment.findById(p.id)).status).toBe("cancelled");
    expect(await notes(admin, "lab.status")).not.toHaveLength(0);
    expect((await api("post", `/lab/cases/${c.id}/cancel`, "carl", {})).status).toBe(409);
  });

  it("a paid case or one in work needs SuperAdmin, who is told when money must be refunded", async () => {
    const c = await ready();
    const paid = await api("post", `/lab/cases/${c.id}/cancel`, "carl", {});
    expect(paid.status).toBe(409);
    expect(paid.body.error.code).toBe("ALREADY_PAID");
    await status(c.id, "in_progress");
    expect((await api("post", `/lab/cases/${c.id}/cancel`, "carl", {})).body.error.code).toBe("WORK_STARTED");
    const r = await api("post", `/lab/cases/${c.id}/cancel`, "admin", { reason: "Duplicate" });
    expect(r.body.data).toMatchObject({ refundNeeded: true });
    expect(await notes(carl, "lab.status")).not.toHaveLength(0);
    expect(await AuditLog.countDocuments({ action: "labcase.cancel" })).toBe(1);
  });

  it("money arriving for a cancelled case is flagged and the case stays cancelled", async () => {
    const c = await sent();
    await approve(c.id);
    const p = (await api("post", `/lab/cases/${c.id}/checkout`, "carl", { method: "paypal" })).body.data.payment;
    await api("post", `/lab/cases/${c.id}/cancel`, "carl", {});
    const row = await Payment.findById(p.id);
    const ev = { providerRef: row.providerRef, outcome: "paid", amount: row.amount, currency: row.currency };
    await request(app).post("/payments/webhook/fake").set("x-fake-signature", fakeProvider.sign(ev)).send(ev);
    expect((await Payment.findById(p.id)).attention.code).toBe("CASE_CANCELLED");
    expect((await caseOf(c.id)).payment.paid).toBe(false);
  });
});

describe("physical delivery", () => {
  const addr = { organization: "Smile Clinic", recipient: "Dr Carl", phone: "+20 100 111 2222", governorate: "Cairo", city: "Nasr City", street: "1 Main St" };
  const finished = async () => {
    await api("put", "/lab/address", "carl", addr);
    const c = await ready({ physicalDelivery: true });
    await status(c.id, "in_progress");
    await addFile(c.id, "dora", "preview", { fileName: "p.stl" });
    await addFile(c.id, "dora", "final", { fileName: "f.stl" });
    await status(c.id, "design_ready");
    await status(c.id, "completed");
    return c;
  };

  it("moves forward through ready, out and delivered with a tracking reference", async () => {
    const c = await finished();
    const d = (s, extra = {}) => api("post", `/lab/cases/${c.id}/delivery`, "admin", { status: s, ...extra });
    expect((await api("post", `/lab/cases/${c.id}/delivery`, "dora", { status: "ready_for_delivery" })).status).toBe(403);
    expect((await d("ready_for_delivery")).body.data.case.delivery.status).toBe("ready_for_delivery");
    const out = await d("out_for_delivery", { tracking: "BOSTA-12345" });
    expect(out.body.data.case.delivery).toMatchObject({ status: "out_for_delivery", tracking: "BOSTA-12345" });
    expect((await notes(carl, "lab.status")).some((n) => n.body.includes("BOSTA-12345"))).toBe(true);
    expect((await d("ready_for_delivery")).body.error.code).toBe("INVALID_TRANSITION");
    expect((await d("delivered")).body.data.case.delivery.status).toBe("delivered");
    expect((await api("get", `/lab/cases/${c.id}`, "carl")).body.data.case.delivery).toMatchObject({ status: "delivered", tracking: "BOSTA-12345" });
  });

  it("is refused for digital-only cases and before the case is completed", async () => {
    const digital = await ready();
    expect((await api("post", `/lab/cases/${digital.id}/delivery`, "admin", { status: "ready_for_delivery" })).body.error.code).toBe("NO_PHYSICAL_DELIVERY");
    await api("put", "/lab/address", "carl", addr);
    const early = await ready({ physicalDelivery: true, patient: "Early" });
    expect((await api("post", `/lab/cases/${early.id}/delivery`, "admin", { status: "ready_for_delivery" })).body.error.code).toBe("NOT_COMPLETED");
    expect(await LabAddress.countDocuments()).toBe(1);
  });
});

describe("SuperAdmin settings and price list", () => {
  it("rush percentage and payment timing are SuperAdmin settings", async () => {
    expect((await api("get", "/lab/settings", "admin")).body.data.settings).toEqual({ rushPercent: 10, paymentTiming: "before_work" });
    expect((await api("put", "/lab/settings", "dora", { rushPercent: 5, paymentTiming: "on_delivery" })).status).toBe(403);
    expect((await api("put", "/lab/settings", "admin", { rushPercent: 150, paymentTiming: "on_delivery" })).status).toBe(400);
    expect((await api("put", "/lab/settings", "admin", { rushPercent: 20, paymentTiming: "on_delivery" })).status).toBe(200);
    const q = await api("post", "/public/lab/quote", null, { currency: "USD", groups: [crown()], rush: true });
    expect(q.body.data.quote).toMatchObject({ rushPercent: 20, rushAmount: 160 });
    expect(await AuditLog.countDocuments({ action: "setting.lab" })).toBe(1);
  });

  it("the payment timing in force when the price was approved sticks to that case", async () => {
    const c = await sent();
    await approve(c.id);
    await api("put", "/lab/settings", "admin", { rushPercent: 10, paymentTiming: "on_delivery" });
    expect((await caseOf(c.id)).pricing.paymentTiming).toBe("before_work");
  });

  it("services can be repriced, switched off and added, with every change recorded", async () => {
    expect((await api("get", "/lab/services", "carl")).status).toBe(403);
    const list = (await api("get", "/lab/services", "admin")).body.data.services;
    expect(list).toHaveLength(10);
    const cb = list.find((s) => s.name === "C&B");
    expect((await api("patch", `/lab/services/${cb.id}`, "admin", { usd: 450, egp: 25000 })).body.data.service).toMatchObject({ usd: 450, egp: 25000 });
    expect((await api("post", "/public/lab/quote", null, { currency: "EGP", groups: [crown()] })).body.data.quote.estimate).toBe(50000);
    await api("patch", `/lab/services/${cb.id}`, "admin", { active: false });
    expect((await api("post", "/public/lab/quote", null, { currency: "USD", groups: [crown()] })).body.data.quote.unpriced).toEqual(["Crown"]);
    expect((await api("post", "/lab/services", "admin", { name: "C&B", usd: 1, egp: 1 })).status).toBe(409);
    expect((await api("post", "/lab/services", "admin", { name: "Nightguard", usd: 800, egp: 40000, unit: "arch" })).status).toBe(201);
    expect((await api("patch", `/lab/services/${cb.id}`, "admin", {})).status).toBe(400);
    expect(await AuditLog.countDocuments({ entityType: "labservice" })).toBe(3);
  });
});

describe("dashboard", () => {
  it("shows where cases are stuck and what was earned", async () => {
    const a = await sent();
    await sent({ patient: "Two" }, "cleo");
    await approve(a.id);
    await assign(a.id);
    let lab = (await api("get", "/admin/dashboard", "admin")).body.data.lab;
    expect(lab.byStatus).toMatchObject({ assigned: 1, submitted: 1 });
    expect(lab.needsAttention).toMatchObject({ unassigned: 1, awaitingPrice: 1, awaitingPayment: 1, awaitingDesignApproval: 0 });
    await pay(a.id);
    lab = (await api("get", "/admin/dashboard", "admin")).body.data.lab;
    expect(lab.paidLast30Days.USD).toEqual({ amount: 800, cases: 1 });
    expect(lab.openCasesPerDesigner).toEqual([expect.objectContaining({ name: "Dora", open: 1 })]);
    expect(lab.needsAttention.awaitingPayment).toBe(0);
  });
});
