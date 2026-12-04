import { Payment } from "../models/Payment.model.js";
import { Course } from "../models/Course.model.js";
import { Module } from "../models/Module.model.js";
import { Enrollment, scopeKeyFor } from "../models/Enrollment.model.js";
import { Order } from "../models/Order.model.js";
import { Counter, Setting } from "../models/Setting.model.js";
import { AppError, badRequest, conflict } from "../utils/AppError.js";
import { priceFor } from "../utils/pricing.js";
import { ensureEnrollment } from "./enrollment.service.js";

export const DISCOUNT_KEY = "discountTiers";

// [{ minModules, percent }] sorted ascending. Empty = no multi-module discount.
export const getDiscountTiers = async () => {
  const s = await Setting.findOne({ key: DISCOUNT_KEY });
  return (s?.value ?? []).slice().sort((a, b) => a.minModules - b.minModules);
};

export const percentFor = (tiers, moduleCount) =>
  tiers.filter((t) => moduleCount >= t.minModules).reduce((best, t) => Math.max(best, t.percent), 0);

const unit = (doc, region) => {
  const p = priceFor(doc, region);
  return { unitPrice: p.price, currency: p.currency };
};

const unavailable = (what) => new AppError(400, "ITEM_UNAVAILABLE", `${what} is not available for purchase`);

// Validates a cart and computes every price. Does not write anything.
// `region` is the buyer's currency (from their country): each item is priced in it when it is sold in it, else at its main price.
export const priceCart = async (user, rawItems, region) => {
  // 1. Load and validate items
  const seen = new Set();
  const lines = [];
  for (const it of rawItems) {
    const key = it.courseId ? `course:${it.courseId}` : `module:${it.moduleId}`;
    if (seen.has(key)) throw badRequest("The same item appears more than once", "DUPLICATE_ITEM");
    seen.add(key);
    if (it.courseId) {
      const course = await Course.findById(it.courseId);
      if (!course || course.status !== "published") throw unavailable("Course");
      lines.push({ type: "course", course, title: course.title, ...unit(course, region) });
    } else {
      const mod = await Module.findById(it.moduleId);
      const course = mod && (await Course.findById(mod.course));
      if (!mod || mod.status !== "published" || !course || course.status !== "published") throw unavailable("Module");
      lines.push({ type: "module", course, module: mod, title: mod.title, ...unit(mod, region) });
    }
  }

  // 2. One currency per order
  const currency = lines[0].currency;
  if (lines.some((l) => l.currency !== currency)) {
    throw badRequest("All items in one order must use the same currency", "MIXED_CURRENCY");
  }

  // 3. A module and its whole course cannot be bought together
  const courseItems = new Set(lines.filter((l) => l.type === "course").map((l) => String(l.course._id)));
  if (lines.some((l) => l.type === "module" && courseItems.has(String(l.course._id)))) {
    throw badRequest("A module cannot be ordered together with its full course", "CONFLICTING_ITEMS");
  }

  // 4. Already owned?
  const owned = await Enrollment.find({
    user: user._id,
    status: "active",
    $or: [
      { scopeKey: { $in: [...seen] } },
      { scope: "course", course: { $in: lines.filter((l) => l.type === "module").map((l) => l.course._id) } },
    ],
  }).select("scope course scopeKey");
  const ownedFull = new Set(owned.filter((e) => e.scope === "course").map((e) => String(e.course)));
  const ownedKeys = new Set(owned.map((e) => e.scopeKey));
  for (const l of lines) {
    const own =
      l.type === "course"
        ? ownedFull.has(String(l.course._id))
        : ownedFull.has(String(l.course._id)) || ownedKeys.has(scopeKeyFor("module", l.module._id));
    if (own) throw conflict(`You already have access to "${l.title}"`, "ALREADY_ENROLLED");
  }

  // 5. Not already waiting in another pending order
  const pending = await Order.find({ user: user._id, status: "pending" }).select("number items");
  for (const o of pending) {
    for (const pi of o.items) {
      const pk = pi.type === "course" ? `course:${pi.course}` : `module:${pi.module}`;
      if (seen.has(pk)) throw conflict(`"${pi.title}" is already in pending order ${o.number}`, "ITEM_IN_PENDING_ORDER");
    }
  }

  // 6. Multi-module discount (module lines only; course prices are already discounted)
  const tiers = await getDiscountTiers();
  const moduleCount = lines.filter((l) => l.type === "module").length;
  const discountPercent = percentFor(tiers, moduleCount);

  // 7. Upgrade credit: what the student already paid for single modules of a course they now buy in full
  const items = [];
  for (const l of lines) {
    let discount = 0;
    let credit = 0;
    if (l.type === "module") {
      discount = Math.floor((l.unitPrice * discountPercent) / 100);
    } else {
      const prior = await Enrollment.find({
        user: user._id,
        course: l.course._id,
        scope: "module",
        status: "active",
        currency,
      }).select("paidAmount");
      const credited = prior.reduce((sum, e) => sum + e.paidAmount, 0);
      credit = Math.min(credited, l.unitPrice);
    }
    items.push({
      type: l.type,
      course: l.course._id,
      ...(l.module ? { module: l.module._id } : {}),
      title: l.title,
      courseTitle: l.course.title,
      unitPrice: l.unitPrice,
      discount,
      credit,
      amount: l.unitPrice - discount - credit,
    });
  }

  const sum = (k) => items.reduce((a, i) => a + i[k], 0);
  return {
    currency,
    items,
    subtotal: sum("unitPrice"),
    discountPercent,
    discountTotal: sum("discount"),
    creditTotal: sum("credit"),
    total: sum("amount"),
  };
};

const nextNumber = async () => {
  const c = await Counter.findOneAndUpdate({ _id: "order" }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return `ORD-${String(c.seq).padStart(6, "0")}`;
};

// Creates enrollments for every line. Idempotent: safe to run again after a crash.
const fulfil = async (order) => {
  for (const it of order.items) {
    await ensureEnrollment({
      userId: order.user,
      type: it.type,
      course: it.course,
      module: it.module,
      source: "purchase",
      order: order._id,
      currency: order.currency,
      paidAmount: it.amount,
    });
  }
  order.fulfilledAt = new Date();
  await order.save();
  return order;
};

export const markPaid = async (orderId, actor, { method, reference } = {}) => {
  const paid = await Order.findOneAndUpdate(
    { _id: orderId, status: "pending" },
    { status: "paid", paidAt: new Date(), paidBy: actor?._id, paymentMethod: method, paymentReference: reference },
    { returnDocument: "after" },
  );
  if (paid) return fulfil(paid);

  const existing = await Order.findById(orderId);
  if (!existing) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
  if (existing.status === "paid" && !existing.fulfilledAt) return fulfil(existing); // recover a half-finished payment
  if (existing.status === "paid") throw conflict("Order is already paid", "ALREADY_PAID");
  throw conflict("Cancelled orders cannot be paid", "ORDER_CANCELLED");
};

export const createOrder = async (user, rawItems, region) => {
  const priced = await priceCart(user, rawItems, region);
  const order = await Order.create({ ...priced, number: await nextNumber(), user: user._id });
  // Free orders need no payment step.
  if (order.total === 0) return markPaid(order._id, null, { method: "free", reference: "auto" });
  return order;
};

export const cancelOrder = async (orderId, actor) => {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: "pending" },
    { status: "cancelled", cancelledAt: new Date(), cancelledBy: actor._id },
    { returnDocument: "after" },
  );
  if (!order) throw conflict("Only pending orders can be cancelled", "NOT_PENDING");
  // Open attempts to pay a cancelled order are closed. A transfer already under review stays for a SuperAdmin to decide.
  await Payment.updateMany(
    { order: order._id, status: { $in: ["created", "awaiting_proof"] } },
    { status: "cancelled", $push: { events: { at: new Date(), type: "cancelled", note: "order cancelled" } } },
  );
  return order;
};
