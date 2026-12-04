import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { Order } from "../src/models/Order.model.js";
import { Payment } from "../src/models/Payment.model.js";
import { Enrollment } from "../src/models/Enrollment.model.js";
import { Notification } from "../src/models/Notification.model.js";
import { AuditLog } from "../src/models/AuditLog.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { fakeStorage } from "../src/services/storage/fake.driver.js";
import { fakeProvider } from "../src/services/payments/index.js";
import { expireStalePayments } from "../src/services/payment.service.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

let admin, sara, sam;
let tok;
let course, usdCourse;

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
  sara = await mk("Sara", "sara@x.com", ["Student"]);
  sam = await mk("Sam", "sam@x.com", ["Student"]);
  tok = { admin: signAccessToken(admin), sara: signAccessToken(sara), sam: signAccessToken(sam) };
  course = (await api("post", "/courses", "admin", { title: "Prosthodontics", price: 25000, status: "published" })).body.data.course;
  usdCourse = (await api("post", "/courses", "admin", { title: "Dollar course", price: 9900, currency: "USD", status: "published" })).body.data.course;
});

// ---------- builders ----------
const newOrder = async (who = "sara", c = course) => (await api("post", "/orders", who, { items: [{ courseId: c.id }] })).body.data.order;
// The provider's own id is not shown to students; tests read it from the database to play the provider.
const checkout = async (orderId, method, who = "sara") => {
  const r = await api("post", `/orders/${orderId}/checkout`, who, { method });
  const pay = r.body?.data?.payment;
  if (pay) pay.providerRef = (await Payment.findById(pay.id)).providerRef;
  return r;
};
const enableInstapay = () => api("put", "/settings/payment-methods", "admin", { methods: { instapay: { enabled: true, account: "sara@instapay", note: "Write the reference in the note" } } });
const webhook = (body, { sign = true, provider = "fake" } = {}) => {
  const r = request(app).post(`/payments/webhook/${provider}`);
  if (sign) r.set("x-fake-signature", fakeProvider.sign(body));
  return r.send(body);
};
const paidEvent = (p, over = {}) => ({ providerRef: p.providerRef, outcome: "paid", amount: p.amount, currency: p.currency, ...over });
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
const uploadProof = async (paymentId, who = "sara", { fileName = "transfer.png", mimeType = "image/png", content = png } = {}) => {
  const r = await api("post", `/payments/${paymentId}/proof`, who, { fileName, mimeType, size: content.length });
  if (r.status !== 201) return r;
  const p = await Payment.findById(paymentId);
  await fakeStorage.put(p.proof.key, content, mimeType);
  r.complete = await api("post", `/payments/${paymentId}/proof/complete`, who);
  return r;
};
const notes = (user, type) => Notification.find({ user: user._id, type });

describe("which methods are offered", () => {
  it("shows online methods by currency, and manual ones only once SuperAdmin enables them", async () => {
    const egp = await api("get", "/payments/methods?currency=EGP", "sara");
    expect(egp.body.data.methods.map((m) => m.method).sort()).toEqual(["card", "fawry"]);
    const usd = await api("get", "/payments/methods?currency=USD", "sara");
    expect(usd.body.data.methods.map((m) => m.method).sort()).toEqual(["card", "paypal"]); // card works in both regions

    await enableInstapay();
    const after = await api("get", "/payments/methods?currency=EGP", "sara");
    expect(after.body.data.methods.map((m) => m.method)).toContain("instapay");
    expect((await api("get", "/payments/methods?currency=USD", "sara")).body.data.methods.map((m) => m.method)).not.toContain("instapay");
    // transfers are for Egypt only: bank transfer is offered in EGP and never in USD
    expect((await api("get", "/payments/methods?currency=USD", "sara")).body.data.methods.map((m) => m.method)).not.toContain("bank_transfer");
    expect((await api("get", "/payments/methods?currency=GBP", "sara")).status).toBe(400);
  });

  it("only SuperAdmin edits the manual methods, and an enabled one needs an account", async () => {
    const body = { methods: { vodafone_cash: { enabled: true, account: "01000000000" } } };
    expect((await api("put", "/settings/payment-methods", "sara", body)).status).toBe(403);
    expect((await api("put", "/settings/payment-methods", "admin", { methods: { instapay: { enabled: true, account: "" } } })).status).toBe(400);
    expect((await api("put", "/settings/payment-methods", "admin", { methods: { card: { enabled: true, account: "x" } } })).status).toBe(400);
    const ok = await api("put", "/settings/payment-methods", "admin", body);
    expect(ok.status).toBe(200);
    expect(ok.body.data.methods.vodafone_cash).toMatchObject({ enabled: true, account: "01000000000" });
    expect(ok.body.data.methods.instapay.enabled).toBe(false);
    expect((await api("get", "/settings/payment-methods", "admin")).body.data.methods.vodafone_cash.enabled).toBe(true);
    expect(await AuditLog.countDocuments({ action: "setting.payment-methods" })).toBe(1);
  });
});

describe("paying online", () => {
  it("starts a payment whose amount is always the order total", async () => {
    const o = await newOrder();
    const r = await api("post", `/orders/${o.id}/checkout`, "sara", { method: "card", amount: 1 }); // a tampered amount is ignored
    expect(r.status).toBe(201);
    expect(r.body.data.payment).toMatchObject({ method: "card", provider: "fake", amount: 25000, currency: "EGP", status: "created" });
    expect(r.body.data.payment.reference).toMatch(/^PAY-[A-Z0-9]{6}$/);
    expect(r.body.data.payment.redirectUrl).toContain("/pay/fake/");
  });

  it("refuses methods that do not fit the order, other people's orders, and unknown methods", async () => {
    const o = await newOrder();
    const bad = await checkout(o.id, "paypal"); // PayPal is USD only
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("METHOD_UNAVAILABLE");
    expect((await checkout(o.id, "instapay")).status).toBe(400); // not enabled yet
    expect((await checkout(o.id, "bitcoin")).status).toBe(400);
    expect((await checkout(o.id, "card", "sam")).status).toBe(404);
    expect((await api("post", `/orders/${o.id}/checkout`, null, { method: "card" })).status).toBe(401);
  });

  it("settles the order, opens the courses and tells the student when the payment succeeds", async () => {
    const o = await newOrder();
    const p = (await checkout(o.id, "card")).body.data.payment;
    const r = await api("post", `/payments/${p.id}/simulate`, "sara", { outcome: "paid" });
    expect(r.status).toBe(200);
    expect(r.body.data.payment.status).toBe("succeeded");

    const order = await Order.findById(o.id);
    expect(order).toMatchObject({ status: "paid", paymentMethod: "card", paymentReference: p.reference });
    expect(order.fulfilledAt).toBeTruthy();
    expect(await Enrollment.countDocuments({ user: sara._id, status: "active" })).toBe(1);
    expect(await notes(sara, "payment.confirmed")).toHaveLength(1);

    // doing it again changes nothing
    expect((await api("post", `/payments/${p.id}/simulate`, "sara", { outcome: "paid" })).status).toBe(200);
    expect(await Enrollment.countDocuments({ user: sara._id })).toBe(1);
    expect(await notes(sara, "payment.confirmed")).toHaveLength(1);
    expect((await checkout(o.id, "card")).body.error.code).toBe("ORDER_NOT_PAYABLE");
  });

  it("a declined payment leaves the order open for another try", async () => {
    const o = await newOrder();
    const p = (await checkout(o.id, "card")).body.data.payment;
    await api("post", `/payments/${p.id}/simulate`, "sara", { outcome: "failed" });
    expect((await Payment.findById(p.id)).status).toBe("failed");
    expect((await Order.findById(o.id)).status).toBe("pending");
    expect(await notes(sara, "payment.rejected")).toHaveLength(1);
    expect((await checkout(o.id, "fawry")).status).toBe(201);
  });

  it("choosing another method closes the earlier attempt", async () => {
    const o = await newOrder();
    const first = (await checkout(o.id, "card")).body.data.payment;
    const second = (await checkout(o.id, "fawry")).body.data.payment;
    expect((await Payment.findById(first.id)).status).toBe("cancelled");
    expect(second.status).toBe("created");
    const list = await api("get", `/orders/${o.id}/payments`, "sara");
    expect(list.body.data.payments).toHaveLength(2);
    expect((await api("get", `/orders/${o.id}/payments`, "sam")).status).toBe(404);
  });

  it("the student can cancel an attempt that has not been paid", async () => {
    const o = await newOrder();
    const p = (await checkout(o.id, "card")).body.data.payment;
    expect((await api("post", `/payments/${p.id}/cancel`, "sam")).status).toBe(404);
    expect((await api("post", `/payments/${p.id}/cancel`, "sara")).body.data.payment.status).toBe("cancelled");
    expect((await api("post", `/payments/${p.id}/cancel`, "sara")).status).toBe(409);
  });

  it("PayPal orders are paid in USD through the capture step", async () => {
    const o = await newOrder("sara", usdCourse);
    const p = (await checkout(o.id, "paypal")).body.data.payment;
    expect(p).toMatchObject({ amount: 9900, currency: "USD", provider: "fake" });
    expect((await api("post", `/payments/${p.id}/capture`, "sam")).status).toBe(404);
    const r = await api("post", `/payments/${p.id}/capture`, "sara");
    expect(r.body.data.payment.status).toBe("succeeded");
    expect((await Order.findById(o.id)).status).toBe("paid");
    expect((await api("post", `/payments/${p.id}/capture`, "sara")).status).toBe(200); // repeat is harmless
  });

  it("simulate is for the fake provider only and for the owner", async () => {
    await enableInstapay();
    const o = await newOrder();
    const manual = (await checkout(o.id, "instapay")).body.data.payment;
    expect((await api("post", `/payments/${manual.id}/simulate`, "sara", { outcome: "paid" })).status).toBe(400);
    const online = (await checkout(o.id, "card")).body.data.payment;
    expect((await api("post", `/payments/${online.id}/simulate`, "sam", { outcome: "paid" })).status).toBe(404);
  });
});

describe("webhooks", () => {
  it("accepts a signed event, once", async () => {
    const o = await newOrder();
    const p = (await checkout(o.id, "card")).body.data.payment;
    const ev = paidEvent(p);
    const first = await webhook(ev);
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ received: true, matched: true });
    expect((await Order.findById(o.id)).status).toBe("paid");
    expect((await webhook(ev)).status).toBe(200); // the provider retries
    expect(await Enrollment.countDocuments({ user: sara._id })).toBe(1);
    expect(await notes(sara, "payment.confirmed")).toHaveLength(1);
  });

  it("refuses a forged or unsigned event and changes nothing", async () => {
    const o = await newOrder();
    const p = (await checkout(o.id, "card")).body.data.payment;
    expect((await webhook(paidEvent(p), { sign: false })).status).toBe(401);
    const forged = request(app).post("/payments/webhook/fake").set("x-fake-signature", "0".repeat(64)).send(paidEvent(p));
    expect((await forged).status).toBe(401);
    // a signature for a cheaper amount cannot be reused for another amount
    const cheap = paidEvent(p, { amount: 100 });
    const reuse = request(app).post("/payments/webhook/fake").set("x-fake-signature", fakeProvider.sign(cheap)).send({ ...cheap, amount: 25000 });
    expect((await reuse).status).toBe(401);
    expect((await Order.findById(o.id)).status).toBe("pending");
  });

  it("does not know providers that are not switched on, and ignores unknown references", async () => {
    expect((await webhook({}, { sign: false, provider: "paymob" })).status).toBe(404);
    expect((await webhook({}, { sign: false, provider: "nope" })).status).toBe(404);
    const unknown = await webhook({ providerRef: "fake_unknown", outcome: "paid", amount: 1, currency: "EGP" });
    expect(unknown.status).toBe(200);
    expect(unknown.body.data.matched).toBe(false);
  });

  it("never accepts the wrong amount or currency as payment", async () => {
    const o = await newOrder();
    const p = (await checkout(o.id, "card")).body.data.payment;
    expect((await webhook(paidEvent(p, { amount: 100 }))).status).toBe(200);
    const row = await Payment.findById(p.id);
    expect(row).toMatchObject({ status: "failed", failureReason: "AMOUNT_MISMATCH" });
    expect(row.attention.code).toBe("AMOUNT_MISMATCH");
    expect((await Order.findById(o.id)).status).toBe("pending");
    expect(await Enrollment.countDocuments()).toBe(0);
    expect(await notes(admin, "payment.attention")).toHaveLength(1);

    const o2 = await newOrder("sam");
    const p2 = (await checkout(o2.id, "card", "sam")).body.data.payment;
    await webhook(paidEvent(p2, { currency: "USD" }));
    expect((await Order.findById(o2.id)).status).toBe("pending");
  });

  it("a declined event fails the attempt", async () => {
    const o = await newOrder();
    const p = (await checkout(o.id, "card")).body.data.payment;
    await webhook(paidEvent(p, { outcome: "failed" }));
    expect((await Payment.findById(p.id)).status).toBe("failed");
    expect((await Order.findById(o.id)).status).toBe("pending");
  });
});

describe("money that arrives when the order cannot use it", () => {
  it("a payment for a cancelled order is flagged for a refund and opens nothing", async () => {
    const o = await newOrder();
    const p = (await checkout(o.id, "card")).body.data.payment;
    expect((await api("post", `/orders/${o.id}/cancel`, "sara")).status).toBe(200);
    expect((await Payment.findById(p.id)).status).toBe("cancelled");

    await webhook(paidEvent(p)); // the student paid at the provider just before cancelling
    const row = await Payment.findById(p.id);
    expect(row.status).toBe("succeeded");
    expect(row.attention.code).toBe("ORDER_CANCELLED");
    expect((await Order.findById(o.id)).status).toBe("cancelled");
    expect(await Enrollment.countDocuments()).toBe(0);
    expect(await notes(admin, "payment.attention")).toHaveLength(1);

    const flagged = await api("get", "/payments?attention=true", "admin");
    expect(flagged.body.data.payments).toHaveLength(1);
    const dash = await api("get", "/admin/dashboard", "admin");
    expect(dash.body.data.sales.payments.needsAttention).toBe(1);
  });

  it("a second payment for an order that is already paid is flagged", async () => {
    const o = await newOrder();
    const first = (await checkout(o.id, "card")).body.data.payment;
    const second = (await checkout(o.id, "fawry")).body.data.payment;
    await webhook(paidEvent(first)); // late but real money: accepted
    expect((await Order.findById(o.id)).paymentReference).toBe(first.reference);
    await webhook(paidEvent(second));
    expect((await Payment.findById(second.id)).attention.code).toBe("ORDER_ALREADY_PAID");
    expect(await Enrollment.countDocuments({ user: sara._id })).toBe(1);
  });
});

describe("paying by transfer (InstaPay, Vodafone Cash, bank)", () => {
  const startManual = async (who = "sara") => {
    await enableInstapay();
    const o = await newOrder(who);
    const p = (await checkout(o.id, "instapay", who)).body.data.payment;
    return { o, p };
  };

  it("gives the student the account, the exact amount and a reference to write", async () => {
    const { p } = await startManual();
    expect(p).toMatchObject({ method: "instapay", provider: "manual", status: "awaiting_proof", amount: 25000, currency: "EGP" });
    expect(p.instructions).toMatchObject({ account: "sara@instapay", note: "Write the reference in the note" });
    expect(p.reference).toMatch(/^PAY-/);
    expect(p.expiresAt).toBeTruthy();
  });

  it("goes to review once a real screenshot is uploaded, and the admins are told", async () => {
    const { p } = await startManual();
    const up = await uploadProof(p.id);
    expect(up.status).toBe(201);
    expect(up.complete.status).toBe(200);
    expect(up.complete.body.data.payment).toMatchObject({ status: "under_review", proof: { originalName: "transfer.png", ready: true } });
    expect(await notes(admin, "payment.review")).toHaveLength(1);
  });

  it("rejects proofs that are the wrong kind or not what they claim to be", async () => {
    const { p } = await startManual();
    const stl = await api("post", `/payments/${p.id}/proof`, "sara", { fileName: "model.stl", mimeType: "model/stl", size: 100 });
    expect(stl.status).toBe(400);
    expect(stl.body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect((await api("post", `/payments/${p.id}/proof`, "sara", { fileName: "huge.png", mimeType: "image/png", size: 11 * 1024 * 1024 })).status).toBe(400);
    expect((await api("post", `/payments/${p.id}/proof`, "sara", { fileName: "a.exe", mimeType: "application/x-msdownload", size: 10 })).status).toBe(400);

    const fake = await uploadProof(p.id, "sara", { content: Buffer.from("<html>not a picture, just pretending to be a png</html>") });
    expect(fake.complete.status).toBe(422);
    expect(fake.complete.body.error.code).toBe("FILE_TYPE_MISMATCH");
    expect((await Payment.findById(p.id)).status).toBe("awaiting_proof");
    expect(fakeStorage.keys()).toHaveLength(0); // the bad file was deleted
    const none = await api("post", `/payments/${p.id}/proof/complete`, "sara");
    expect(none.status).toBe(409);
  });

  it("other people cannot upload or see the proof", async () => {
    const { p } = await startManual();
    expect((await api("post", `/payments/${p.id}/proof`, "sam", { fileName: "t.png", mimeType: "image/png", size: 10 })).status).toBe(404);
    await uploadProof(p.id);
    expect((await api("get", `/payments/${p.id}/proof`, "sara")).status).toBe(403); // not even the owner: staff only
    expect((await api("get", `/payments/${p.id}`, "sam")).status).toBe(404);
    const admin1 = await api("get", `/payments/${p.id}/proof`, "admin");
    expect(admin1.status).toBe(200);
    expect(admin1.body.data.url).toContain("fake-storage.local");
    const own = await api("get", `/payments/${p.id}`, "sara");
    expect(own.body.data.payment.events).toBeUndefined(); // internals are for staff
  });

  it("SuperAdmin approves: the order is paid, the courses open and everything is recorded", async () => {
    const { o, p } = await startManual();
    await uploadProof(p.id);
    expect((await api("post", `/payments/${p.id}/approve`, "sara")).status).toBe(403);
    const r = await api("post", `/payments/${p.id}/approve`, "admin");
    expect(r.status).toBe(200);
    expect(r.body.data.payment.status).toBe("succeeded");

    const order = await Order.findById(o.id);
    expect(order).toMatchObject({ status: "paid", paymentMethod: "instapay", paymentReference: p.reference });
    expect(String(order.paidBy)).toBe(String(admin._id));
    expect(await Enrollment.countDocuments({ user: sara._id, status: "active" })).toBe(1);
    expect(await notes(sara, "payment.confirmed")).toHaveLength(1);
    expect(await AuditLog.countDocuments({ action: "payment.approve" })).toBe(1);
    expect((await api("post", `/payments/${p.id}/approve`, "admin")).status).toBe(409);
  });

  it("SuperAdmin rejects with a reason and the student can start again", async () => {
    const { o, p } = await startManual();
    await uploadProof(p.id);
    expect((await api("post", `/payments/${p.id}/reject`, "admin", {})).status).toBe(400);
    const r = await api("post", `/payments/${p.id}/reject`, "admin", { reason: "The amount is short" });
    expect(r.body.data.payment).toMatchObject({ status: "rejected", rejectReason: "The amount is short" });
    expect((await Order.findById(o.id)).status).toBe("pending");
    expect((await notes(sara, "payment.rejected"))[0].body).toContain("The amount is short");
    expect(await AuditLog.countDocuments({ action: "payment.reject" })).toBe(1);
    expect((await checkout(o.id, "card")).status).toBe(201);
  });

  it("an order cannot get a second payment while a transfer is under review", async () => {
    const { o, p } = await startManual();
    await uploadProof(p.id);
    const r = await checkout(o.id, "card");
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("PAYMENT_IN_PROGRESS");
    expect((await api("post", `/payments/${p.id}/cancel`, "sara")).status).toBe(409);
  });

  it("a transfer for an order that was cancelled meanwhile cannot be approved, only rejected", async () => {
    const { o, p } = await startManual();
    await uploadProof(p.id);
    await api("post", `/orders/${o.id}/cancel`, "sara");
    expect((await Payment.findById(p.id)).status).toBe("under_review"); // left for the admin to decide
    const r = await api("post", `/payments/${p.id}/approve`, "admin");
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("ORDER_NOT_PAYABLE");
    expect((await api("post", `/payments/${p.id}/reject`, "admin", { reason: "Order was cancelled" })).status).toBe(200);
  });

  it("proof only applies to transfers", async () => {
    const o = await newOrder();
    const online = (await checkout(o.id, "card")).body.data.payment;
    const r = await api("post", `/payments/${online.id}/proof`, "sara", { fileName: "t.png", mimeType: "image/png", size: 10 });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe("NOT_MANUAL");
  });
});

describe("expiry", () => {
  it("unpaid attempts expire, no proof is taken afterwards, but real money that still arrives is honoured", async () => {
    const o = await newOrder();
    const card = (await checkout(o.id, "card")).body.data.payment;
    await Payment.updateOne({ _id: card.id }, { expiresAt: new Date(Date.now() - 1000) });
    await enableInstapay();
    const o2 = await newOrder("sam");
    const transfer = (await checkout(o2.id, "instapay", "sam")).body.data.payment;
    await Payment.updateOne({ _id: transfer.id }, { expiresAt: new Date(Date.now() - 1000) });

    expect(await expireStalePayments()).toBe(2);
    expect((await Payment.findById(card.id)).status).toBe("expired");
    const late = await api("post", `/payments/${transfer.id}/proof`, "sam", { fileName: "t.png", mimeType: "image/png", size: 10 });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("NOT_AWAITING_PROOF");

    await webhook(paidEvent(card)); // the provider confirms after our deadline
    expect((await Order.findById(o.id)).status).toBe("paid");
    expect(await expireStalePayments()).toBe(0);
  });
});

describe("staff view", () => {
  it("lists payments with filters, and students cannot", async () => {
    await enableInstapay();
    const o = await newOrder();
    const t = (await checkout(o.id, "instapay")).body.data.payment;
    await uploadProof(t.id);
    const o2 = await newOrder("sam");
    await checkout(o2.id, "card", "sam");

    const all = await api("get", "/payments", "admin");
    expect(all.body.data.payments).toHaveLength(2);
    expect(all.body.data.payments[0].user.email).toBeTruthy();
    expect(all.body.data.counts).toMatchObject({ under_review: 1, created: 1 });
    expect((await api("get", "/payments?status=under_review", "admin")).body.data.payments).toHaveLength(1);
    expect((await api("get", "/payments?method=card", "admin")).body.data.payments).toHaveLength(1);
    expect((await api("get", "/payments", "sara")).status).toBe(403);
  });

  it("shows payments on the dashboard", async () => {
    await enableInstapay();
    const o = await newOrder();
    const t = (await checkout(o.id, "instapay")).body.data.payment;
    await uploadProof(t.id);
    let dash = (await api("get", "/admin/dashboard", "admin")).body.data.sales.payments;
    expect(dash).toMatchObject({ underReview: 1, needsAttention: 0 });
    await api("post", `/payments/${t.id}/approve`, "admin");
    dash = (await api("get", "/admin/dashboard", "admin")).body.data.sales.payments;
    expect(dash.underReview).toBe(0);
    expect(dash.last30DaysByMethod.instapay).toMatchObject({ EGP: 25000, payments: 1 });
  });
});
