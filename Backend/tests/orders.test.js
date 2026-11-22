import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { Order } from "../src/models/Order.model.js";
import { Enrollment } from "../src/models/Enrollment.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

let admin, sara, sam, ivy;
let tok;
beforeEach(async () => {
  await clearDb();
  const mk = (userName, email, roles) => User.create({ userName, email, roles, password: "Passw0rdOk" });
  admin = await mk("Admin", "admin@example.com", ["SuperAdmin"]);
  sara = await mk("Sara", "sara@example.com", ["Student"]);
  sam = await mk("Sam", "sam@example.com", ["Student"]);
  ivy = await mk("Ivy", "ivy@example.com", ["Instructor"]);
  tok = { admin: signAccessToken(admin), sara: signAccessToken(sara), sam: signAccessToken(sam), ivy: signAccessToken(ivy) };
});

const api = (method, path, who, body) => {
  const r = request(app)[method](path);
  if (who) r.set("Authorization", `Bearer ${tok[who]}`);
  return body === undefined ? r : r.send(body);
};

// Published course with N published modules priced 10000 each; course price 25000.
const makeCourse = async ({ modules = 3, price = 25000, currency = "EGP", title = "Course" } = {}) => {
  const c = (await api("post", "/courses", "admin", { title, price, currency, status: "published" })).body.data.course;
  const mods = [];
  for (let i = 1; i <= modules; i++) {
    mods.push((await api("post", `/courses/${c.id}/modules`, "admin", { title: `${title} module ${i}`, price: 10000, status: "published" })).body.data.module);
  }
  return { ...c, mods };
};
const setTiers = (tiers) => api("put", "/settings/discount-tiers", "admin", { tiers });
const order = (who, items) => api("post", "/orders", who, { items });
const m = (id) => ({ moduleId: id });
const c = (id) => ({ courseId: id });

describe("pricing and discounts", () => {
  it("prices modules at list price when no tiers are set", async () => {
    const a = await makeCourse();
    const res = await api("post", "/orders/quote", "sara", { items: [m(a.mods[0].id), m(a.mods[1].id)] });
    expect(res.status).toBe(200);
    expect(res.body.data.quote).toMatchObject({ currency: "EGP", subtotal: 20000, discountPercent: 0, total: 20000 });
  });

  it("applies the best tier to module lines across different courses", async () => {
    const a = await makeCourse({ title: "Alpha" });
    const b = await makeCourse({ title: "Beta" });
    await setTiers([{ minModules: 2, percent: 10 }, { minModules: 4, percent: 20 }]);
    const two = await api("post", "/orders/quote", "sara", { items: [m(a.mods[0].id), m(b.mods[0].id)] });
    expect(two.body.data.quote).toMatchObject({ discountPercent: 10, discountTotal: 2000, total: 18000 });
    const four = await api("post", "/orders/quote", "sara", { items: [m(a.mods[0].id), m(a.mods[1].id), m(b.mods[0].id), m(b.mods[1].id)] });
    expect(four.body.data.quote).toMatchObject({ discountPercent: 20, discountTotal: 8000, total: 32000 });
    const one = await api("post", "/orders/quote", "sara", { items: [m(a.mods[0].id)] });
    expect(one.body.data.quote.discountPercent).toBe(0);
  });

  it("the full course uses its fixed price and is not discounted by tiers", async () => {
    const a = await makeCourse();
    await setTiers([{ minModules: 2, percent: 50 }]);
    const res = await api("post", "/orders/quote", "sara", { items: [c(a.id)] });
    expect(res.body.data.quote).toMatchObject({ subtotal: 25000, discountTotal: 0, total: 25000 });
  });

  it("only SuperAdmin edits tiers; anyone signed in can read them; input is validated", async () => {
    expect((await api("put", "/settings/discount-tiers", "sara", { tiers: [] })).status).toBe(403);
    await setTiers([{ minModules: 3, percent: 15 }, { minModules: 2, percent: 5 }]);
    const read = await api("get", "/settings/discount-tiers", "sara");
    expect(read.body.data.tiers).toEqual([{ minModules: 2, percent: 5 }, { minModules: 3, percent: 15 }]);
    expect((await setTiers([{ minModules: 2, percent: 5 }, { minModules: 2, percent: 9 }])).status).toBe(400);
    expect((await setTiers([{ minModules: 1, percent: 5 }])).status).toBe(400);
    expect((await setTiers([{ minModules: 2, percent: 101 }])).status).toBe(400);
  });
});

describe("cart validation", () => {
  it("rejects bad carts", async () => {
    const a = await makeCourse();
    const usd = await makeCourse({ title: "Dollar", currency: "USD" });
    expect((await order("sara", [])).status).toBe(400);
    expect((await order("sara", [{ courseId: a.id, moduleId: a.mods[0].id }])).status).toBe(400);
    expect((await order("sara", [m(a.mods[0].id), m(a.mods[0].id)])).body.error.code).toBe("DUPLICATE_ITEM");
    expect((await order("sara", [m(a.mods[0].id), m(usd.mods[0].id)])).body.error.code).toBe("MIXED_CURRENCY");
    expect((await order("sara", [c(a.id), m(a.mods[0].id)])).body.error.code).toBe("CONFLICTING_ITEMS");
    expect((await order("sara", [m("64b000000000000000000000")])).body.error.code).toBe("ITEM_UNAVAILABLE");
  });

  it("draft or archived content cannot be bought", async () => {
    const a = await makeCourse();
    await api("patch", `/modules/${a.mods[0].id}`, "admin", { status: "draft" });
    expect((await order("sara", [m(a.mods[0].id)])).body.error.code).toBe("ITEM_UNAVAILABLE");
    await api("post", `/courses/${a.id}/archive`, "admin");
    expect((await order("sara", [c(a.id)])).body.error.code).toBe("ITEM_UNAVAILABLE");
  });

  it("only students may order; instructors and anonymous users cannot", async () => {
    const a = await makeCourse();
    expect((await order("ivy", [c(a.id)])).body.error.code).toBe("STUDENTS_ONLY");
    expect((await order("admin", [c(a.id)])).status).toBe(403);
    expect((await order(undefined, [c(a.id)])).status).toBe(401);
  });

  it("a USD course produces a USD order", async () => {
    const usd = await makeCourse({ title: "Dollar", currency: "USD", price: 9900 });
    const res = await order("sara", [c(usd.id)]);
    expect(res.body.data.order).toMatchObject({ currency: "USD", total: 9900, status: "pending" });
  });
});

describe("order lifecycle", () => {
  it("creates a pending order with a number and snapshot, then admin marks it paid and enrolls the student", async () => {
    const a = await makeCourse();
    const res = await order("sara", [m(a.mods[0].id)]);
    expect(res.status).toBe(201);
    const o = res.body.data.order;
    expect(o).toMatchObject({ number: "ORD-000001", status: "pending", total: 10000 });
    expect(o.items[0]).toMatchObject({ type: "module", title: "Course module 1", unitPrice: 10000, amount: 10000 });
    expect(await Enrollment.countDocuments()).toBe(0);

    expect((await api("post", `/orders/${o.id}/pay`, "sara", { method: "cash" })).status).toBe(403);
    const paid = await api("post", `/orders/${o.id}/pay`, "admin", { method: "instapay", reference: "IP-123" });
    expect(paid.status).toBe(200);
    expect(paid.body.data.order).toMatchObject({ status: "paid", paymentMethod: "instapay", paymentReference: "IP-123" });
    expect(await Enrollment.countDocuments({ user: sara._id, status: "active" })).toBe(1);
    expect((await api("post", `/orders/${o.id}/pay`, "admin", { method: "cash" })).body.error.code).toBe("ALREADY_PAID");

    const second = await order("sam", [m(a.mods[0].id)]);
    expect(second.body.data.order.number).toBe("ORD-000002");
  });

  it("price changes do not alter an existing order", async () => {
    const a = await makeCourse();
    const o = (await order("sara", [m(a.mods[0].id)])).body.data.order;
    await api("patch", `/modules/${a.mods[0].id}`, "admin", { price: 99999 });
    const again = await api("get", `/orders/${o.id}`, "sara");
    expect(again.body.data.order.total).toBe(10000);
  });

  it("students can cancel their own pending order; paid orders cannot be cancelled", async () => {
    const a = await makeCourse();
    const o1 = (await order("sara", [m(a.mods[0].id)])).body.data.order;
    expect((await api("post", `/orders/${o1.id}/cancel`, "sam")).status).toBe(404);
    expect((await api("post", `/orders/${o1.id}/cancel`, "sara")).body.data.order.status).toBe("cancelled");
    expect((await api("post", `/orders/${o1.id}/pay`, "admin", { method: "cash" })).body.error.code).toBe("ORDER_CANCELLED");
    expect((await api("post", `/orders/${o1.id}/cancel`, "sara")).body.error.code).toBe("NOT_PENDING");
    const o2 = (await order("sara", [m(a.mods[0].id)])).body.data.order; // can order again after cancelling
    await api("post", `/orders/${o2.id}/pay`, "admin", { method: "cash" });
    expect((await api("post", `/orders/${o2.id}/cancel`, "sara")).body.error.code).toBe("NOT_PENDING");
  });

  it("blocks duplicates: pending order and already-owned items", async () => {
    const a = await makeCourse();
    const o = (await order("sara", [m(a.mods[0].id)])).body.data.order;
    expect((await order("sara", [m(a.mods[0].id)])).body.error.code).toBe("ITEM_IN_PENDING_ORDER");
    await api("post", `/orders/${o.id}/pay`, "admin", { method: "cash" });
    expect((await order("sara", [m(a.mods[0].id)])).body.error.code).toBe("ALREADY_ENROLLED");
    expect((await order("sara", [m(a.mods[1].id)])).status).toBe(201);
  });

  it("zero-total orders are paid and fulfilled immediately", async () => {
    const free = await makeCourse({ modules: 0, price: 0, title: "Free" });
    const res = await order("sara", [c(free.id)]);
    expect(res.body.data.order).toMatchObject({ status: "paid", total: 0, paymentMethod: "free" });
    expect(await Enrollment.countDocuments({ user: sara._id, scope: "course" })).toBe(1);
  });

  it("marking an order paid twice at once creates a single enrollment set", async () => {
    const a = await makeCourse();
    const o = (await order("sara", [m(a.mods[0].id), m(a.mods[1].id)])).body.data.order;
    const [r1, r2] = await Promise.all([
      api("post", `/orders/${o.id}/pay`, "admin", { method: "cash" }),
      api("post", `/orders/${o.id}/pay`, "admin", { method: "cash" }),
    ]);
    // The loser either gets 409, or (if it arrives mid-fulfilment) harmlessly re-runs the idempotent fulfilment.
    expect([r1.status, r2.status].every((s) => s === 200 || s === 409)).toBe(true);
    expect([r1.status, r2.status]).toContain(200);
    expect(await Enrollment.countDocuments({ user: sara._id })).toBe(2);
  });

  it("recovers a paid-but-unfulfilled order when pay is retried", async () => {
    const a = await makeCourse();
    const o = (await order("sara", [m(a.mods[0].id)])).body.data.order;
    await Order.updateOne({ _id: o.id }, { status: "paid", paidAt: new Date(), paymentMethod: "cash" }); // simulate crash
    expect(await Enrollment.countDocuments()).toBe(0);
    const res = await api("post", `/orders/${o.id}/pay`, "admin", { method: "cash" });
    expect(res.status).toBe(200);
    expect(await Enrollment.countDocuments()).toBe(1);
  });

  it("lists own orders for students, all orders (filterable) for SuperAdmin", async () => {
    const a = await makeCourse();
    await order("sara", [m(a.mods[0].id)]);
    await order("sam", [m(a.mods[1].id)]);
    expect((await api("get", "/orders", "sara")).body.data.orders).toHaveLength(1);
    const all = await api("get", "/orders", "admin");
    expect(all.body.data.orders).toHaveLength(2);
    expect(all.body.data.orders[0].user.name).toBeTruthy();
    expect((await api("get", `/orders?user=${sam._id}`, "admin")).body.data.orders).toHaveLength(1);
    expect((await api("get", "/orders?status=paid", "admin")).body.data.orders).toHaveLength(0);
    const id = all.body.data.orders[0].id;
    expect((await api("get", `/orders/${id}`, "ivy")).status).toBe(404);
  });
});

describe("enrollments and access", () => {
  it("full-course purchase covers modules added later", async () => {
    const a = await makeCourse({ modules: 1 });
    const o = (await order("sara", [c(a.id)])).body.data.order;
    await api("post", `/orders/${o.id}/pay`, "admin", { method: "cash" });
    const later = (await api("post", `/courses/${a.id}/modules`, "admin", { title: "Added later", price: 5000, status: "published" })).body.data.module;
    const course = await api("get", `/courses/${a.id}`, "sara");
    expect(course.body.data.access.full).toBe(true);
    expect(course.body.data.course.modules.map((x) => x.id)).toContain(later.id);
    expect((await order("sara", [m(later.id)])).body.error.code).toBe("ALREADY_ENROLLED");
    expect((await order("sara", [c(a.id)])).body.error.code).toBe("ALREADY_ENROLLED");
  });

  it("single-module access is reported per module", async () => {
    const a = await makeCourse();
    const o = (await order("sara", [m(a.mods[1].id)])).body.data.order;
    await api("post", `/orders/${o.id}/pay`, "admin", { method: "cash" });
    const course = await api("get", `/courses/${a.id}`, "sara");
    expect(course.body.data.access).toEqual({ full: false, moduleIds: [a.mods[1].id] });
    expect((await api("get", `/courses/${a.id}`, "sam")).body.data.access).toEqual({ full: false, moduleIds: [] });
  });

  it("upgrade: paid module amounts become credit toward the full course, floor 0", async () => {
    const a = await makeCourse(); // modules 10000 each, course 25000
    await setTiers([{ minModules: 2, percent: 10 }]);
    const o = (await order("sara", [m(a.mods[0].id), m(a.mods[1].id)])).body.data.order; // paid 9000 + 9000
    await api("post", `/orders/${o.id}/pay`, "admin", { method: "cash" });
    const q = await api("post", "/orders/quote", "sara", { items: [c(a.id)] });
    expect(q.body.data.quote).toMatchObject({ creditTotal: 18000, total: 7000 });
    const up = (await order("sara", [c(a.id)])).body.data.order;
    expect(up.items[0]).toMatchObject({ unitPrice: 25000, credit: 18000, amount: 7000 });
    await api("post", `/orders/${up.id}/pay`, "admin", { method: "cash" });
    expect((await api("get", `/courses/${a.id}`, "sara")).body.data.access.full).toBe(true);

    // credit never exceeds the course price
    const b = await makeCourse({ title: "Cheap", modules: 3, price: 5000 });
    const o2 = (await order("sam", [m(b.mods[0].id), m(b.mods[1].id)])).body.data.order;
    await api("post", `/orders/${o2.id}/pay`, "admin", { method: "cash" });
    const q2 = await api("post", "/orders/quote", "sam", { items: [c(b.id)] });
    expect(q2.body.data.quote).toMatchObject({ creditTotal: 5000, total: 0 });
    const free = await order("sam", [c(b.id)]);
    expect(free.body.data.order.status).toBe("paid"); // fully covered by credit
  });

  it("granted access carries no credit", async () => {
    const a = await makeCourse();
    const g = await api("post", "/enrollments", "admin", { userId: String(sara._id), moduleId: a.mods[0].id });
    expect(g.status).toBe(201);
    expect(g.body.data.enrollment).toMatchObject({ scope: "module", source: "grant", paidAmount: 0 });
    const q = await api("post", "/orders/quote", "sara", { items: [c(a.id)] });
    expect(q.body.data.quote).toMatchObject({ creditTotal: 0, total: 25000 });
  });

  it("SuperAdmin grants and revokes; only students can be granted", async () => {
    const a = await makeCourse();
    expect((await api("post", "/enrollments", "sara", { userId: String(sara._id), courseId: a.id })).status).toBe(403);
    expect((await api("post", "/enrollments", "admin", { userId: String(ivy._id), courseId: a.id })).body.error.code).toBe("NOT_A_STUDENT");
    expect((await api("post", "/enrollments", "admin", { userId: String(sara._id) })).status).toBe(400);
    const g = await api("post", "/enrollments", "admin", { userId: String(sara._id), courseId: a.id });
    expect(g.status).toBe(201);
    expect((await api("post", "/enrollments", "admin", { userId: String(sara._id), courseId: a.id })).body.error.code).toBe("ALREADY_ENROLLED");
    const mine = await api("get", "/enrollments/me", "sara");
    expect(mine.body.data.enrollments).toHaveLength(1);
    expect(mine.body.data.enrollments[0].course.title).toBe("Course");
    expect((await api("get", "/enrollments/me", "sam")).body.data.enrollments).toHaveLength(0);

    const id = g.body.data.enrollment.id;
    expect((await api("post", `/enrollments/${id}/revoke`, "admin")).body.data.enrollment.status).toBe("revoked");
    expect((await api("get", "/enrollments/me", "sara")).body.data.enrollments).toHaveLength(0);
    expect((await api("post", `/enrollments/${id}/revoke`, "admin")).status).toBe(404);
    expect((await api("post", "/enrollments", "admin", { userId: String(sara._id), courseId: a.id })).status).toBe(201); // re-grant
    const list = await api("get", `/enrollments?userId=${sara._id}&status=active`, "admin");
    expect(list.body.data.enrollments).toHaveLength(1);
  });

  it("students keep access to an archived course they own, others get 404", async () => {
    const a = await makeCourse();
    await api("post", "/enrollments", "admin", { userId: String(sara._id), courseId: a.id });
    await api("post", `/courses/${a.id}/archive`, "admin");
    expect((await api("get", `/courses/${a.id}`, "sara")).status).toBe(200);
    expect((await api("get", `/modules/${a.mods[0].id}`, "sara")).status).toBe(200);
    expect((await api("get", `/courses/${a.id}`, "sam")).status).toBe(404);
    expect((await api("get", "/courses", "sara")).body.data.courses).toHaveLength(0); // not in the catalog
  });
});

describe("guards", () => {
  it("course currency cannot change once there are orders or enrollments", async () => {
    const a = await makeCourse();
    expect((await api("patch", `/courses/${a.id}`, "admin", { currency: "USD" })).status).toBe(200);
    await order("sara", [c(a.id)]);
    expect((await api("patch", `/courses/${a.id}`, "admin", { currency: "EGP" })).body.error.code).toBe("COURSE_HAS_SALES");
    expect((await api("patch", `/courses/${a.id}`, "admin", { price: 1 })).status).toBe(200); // price edits are fine
  });

  it("users with orders or enrollments cannot be deleted", async () => {
    const a = await makeCourse();
    await order("sara", [c(a.id)]);
    expect((await api("delete", `/users/${sara._id}`, "admin")).body.error.code).toBe("USER_HAS_RECORDS");
    expect((await api("delete", `/users/${sam._id}`, "admin")).status).toBe(200);
  });
});

describe("audit and dashboard", () => {
  it("logs payment, cancel, grant, revoke and tier changes", async () => {
    const a = await makeCourse();
    await setTiers([{ minModules: 2, percent: 10 }]);
    const o = (await order("sara", [m(a.mods[0].id)])).body.data.order;
    await api("post", `/orders/${o.id}/pay`, "admin", { method: "fawry", reference: "F1" });
    const o2 = (await order("sam", [m(a.mods[0].id)])).body.data.order;
    await api("post", `/orders/${o2.id}/cancel`, "sam");
    const g = await api("post", "/enrollments", "admin", { userId: String(sam._id), courseId: a.id });
    await api("post", `/enrollments/${g.body.data.enrollment.id}/revoke`, "admin");

    const logs = (await api("get", "/audit-logs?limit=50", "admin")).body.data.logs.map((l) => l.action);
    for (const act of ["order.pay", "order.cancel", "enrollment.grant", "enrollment.revoke", "setting.discount-tiers"]) {
      expect(logs).toContain(act);
    }
    const pay = (await api("get", "/audit-logs?action=order.pay", "admin")).body.data.logs[0];
    expect(pay.meta).toMatchObject({ method: "fawry", reference: "F1", total: 10000, currency: "EGP" });
  });

  it("dashboard reports sales per currency without mixing them", async () => {
    const egp = await makeCourse();
    const usd = await makeCourse({ title: "Dollar", currency: "USD", price: 9900 });
    const o1 = (await order("sara", [m(egp.mods[0].id)])).body.data.order;
    await api("post", `/orders/${o1.id}/pay`, "admin", { method: "cash" });
    const o2 = (await order("sam", [c(usd.id)])).body.data.order;
    await api("post", `/orders/${o2.id}/pay`, "admin", { method: "paypal" });
    await order("sam", [m(egp.mods[1].id)]); // stays pending

    const d = (await api("get", "/admin/dashboard", "admin")).body.data.sales;
    expect(d.orders).toMatchObject({ total: 3, paid: 2, pending: 1, cancelled: 0 });
    expect(d.revenue.today).toEqual({ paidOrders: 2, revenue: { EGP: 10000, USD: 9900 } });
    expect(d.pending).toEqual({ EGP: { amount: 10000, orders: 1 } });
    expect(d.enrollments.purchase).toBe(2);
    expect(d.topCourses).toHaveLength(2);
    expect(d.revenueDaily).toHaveLength(30);
  });
});
