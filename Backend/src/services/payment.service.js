import crypto from "node:crypto";
import { Payment, OPEN_STATUSES } from "../models/Payment.model.js";
import { Order } from "../models/Order.model.js";
import { Setting } from "../models/Setting.model.js";
import { User } from "../models/User.model.js";
import { config } from "../config/env.js";
import { AppError, conflict } from "../utils/AppError.js";
import { METHODS, MANUAL_METHODS, providerForMethod } from "./payments/index.js";
import { LabCase } from "../models/LabCase.model.js";
import { markPaid } from "./order.service.js";
import { casePayProblem, markCasePaid } from "./lab.service.js";
import { notifyUsers } from "./notification.service.js";

export const SETTINGS_KEY = "paymentMethods";

// ---- which methods are on offer ----

// SuperAdmin-edited details of the manual methods: { instapay: { enabled, account, note }, ... }
export const getManualSettings = async () => {
  const s = await Setting.findOne({ key: SETTINGS_KEY });
  return Object.fromEntries(MANUAL_METHODS.map((m) => [m, { enabled: false, account: "", note: "", ...(s?.value?.[m] ?? {}) }]));
};

export const availableMethods = async (currency) => {
  const manual = await getManualSettings();
  return Object.entries(METHODS)
    .filter(([, m]) => m.currencies.includes(currency))
    .filter(([id, m]) => (m.kind === "manual" ? manual[id].enabled : true))
    .map(([id, m]) => ({ method: id, label: m.label, kind: m.kind, currencies: m.currencies }));
};

// ---- helpers ----

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newReference = () => `PAY-${Array.from({ length: 6 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("")}`;
const event = (type, note) => ({ at: new Date(), type, ...(note ? { note } : {}) });

const admins = () => User.find({ roles: "SuperAdmin", isActive: true }).select("_id emailNotifications");

const tellStudent = async (payment, type, title, body, key) =>
  notifyUsers({
    users: await User.find({ _id: payment.user, isActive: true }).select("_id emailNotifications"),
    type,
    title,
    body,
    link: { order: payment.order, labCase: payment.labCase, payment: payment._id },
    dedupeKey: `payment:${payment._id}:${key}`,
  });

const tellAdmins = async (payment, type, title, body, key) =>
  notifyUsers({ users: await admins(), type, title, body, link: { order: payment.order, labCase: payment.labCase, payment: payment._id }, dedupeKey: `payment:${payment._id}:${key}` });

// ---- what is being paid: a course order or a Lab case ----

export const orderTarget = (o) => ({
  kind: "order", doc: o, id: o._id, user: o.user, currency: o.currency, amount: o.total, number: o.number, label: `Order ${o.number}`,
  problem: o.status === "pending" ? null : { code: "ORDER_NOT_PAYABLE", message: "Only a pending order can be paid" },
});
export const caseTarget = (c) => ({
  kind: "case", doc: c, id: c._id, user: c.user, currency: c.currency, amount: c.approvedTotal, number: c.number, label: `Case ${c.number}`,
  problem: casePayProblem(c),
});
export const loadTarget = async (payment) =>
  payment.labCase ? caseTarget(await LabCase.findById(payment.labCase)) : orderTarget(await Order.findById(payment.order));

// ---- starting a payment ----

export const startCheckout = async (user, target, method) => {
  if (target.problem) throw conflict(target.problem.message, target.problem.code);
  const def = METHODS[method];
  const offered = (await availableMethods(target.currency)).some((m) => m.method === method);
  if (!def || !offered) throw new AppError(400, "METHOD_UNAVAILABLE", "This payment method is not available here");
  const field = target.kind === "case" ? "labCase" : "order";

  // A transfer already waiting for review must be decided first. Anything else the student can abandon.
  const open = await Payment.find({ [field]: target.id, status: { $in: OPEN_STATUSES } });
  if (open.some((p) => p.status === "under_review")) throw conflict("A payment for this is waiting for review", "PAYMENT_IN_PROGRESS");
  for (const p of open) await Payment.updateOne({ _id: p._id, status: p.status }, { status: "cancelled", $push: { events: event("cancelled", "replaced by a new attempt") } });

  const manual = def.kind === "manual";
  const settings = manual ? (await getManualSettings())[method] : null;
  const provider = manual ? null : providerForMethod(method);
  const expiresAt = new Date(Date.now() + (manual ? config.payments.manualExpiryHours * 3600_000 : config.payments.onlineExpiryMinutes * 60_000));
  const payment = await Payment.create({
    [field]: target.id,
    user: target.user,
    method,
    provider: manual ? "manual" : provider.name,
    amount: target.amount, // always the target's own total, never from the browser
    currency: target.currency,
    status: manual ? "awaiting_proof" : "created",
    reference: newReference(),
    expiresAt,
    ...(manual ? { instructions: { account: settings.account, note: settings.note } } : {}),
    events: [event("created")],
  });
  if (manual) return payment;

  try {
    const out = await provider.createCheckout({ payment, order: { number: target.number }, user });
    payment.providerRef = out.providerRef;
    payment.redirectUrl = out.redirectUrl;
    if (out.instructions) payment.instructions = out.instructions;
    await payment.save();
    return payment;
  } catch (e) {
    payment.status = "failed";
    payment.failureReason = "PROVIDER_ERROR";
    payment.events.push(event("failed", String(e.message).slice(0, 200)));
    await payment.save();
    throw e instanceof AppError ? e : new AppError(502, "PAYMENT_PROVIDER_ERROR", "The payment provider could not start this payment");
  }
};

// ---- a result arrives (webhook, capture, simulate, or admin approval) ----

// Safe to run any number of times for the same payment.
export const applyOutcome = async (payment, { outcome, amount, currency }, { actor } = {}) => {
  if (outcome === "pending") return payment;

  if (outcome === "failed") {
    const failed = await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $in: ["created", "awaiting_proof"] } },
      { status: "failed", failureReason: "DECLINED", $push: { events: event("failed", "declined by the provider") } },
      { returnDocument: "after" },
    );
    if (failed) {
      await tellStudent(failed, "payment.rejected", "Your payment did not go through", `Payment ${failed.reference} was declined. You can try again or choose another method.`, "failed");
    }
    return failed ?? (await Payment.findById(payment._id));
  }

  // The amount must be exactly what the order asked for. Anything else is never accepted as payment.
  if (amount !== payment.amount || currency !== payment.currency) {
    const flagged = await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $ne: "succeeded" } },
      {
        status: "failed",
        failureReason: "AMOUNT_MISMATCH",
        attention: { code: "AMOUNT_MISMATCH", note: `Expected ${payment.amount} ${payment.currency}, provider reported ${amount} ${currency}`, at: new Date() },
        $push: { events: event("amount_mismatch") },
      },
      { returnDocument: "after" },
    );
    if (flagged) await tellAdmins(flagged, "payment.attention", "A payment amount did not match", `Payment ${flagged.reference}: expected ${flagged.amount} ${flagged.currency} but the provider reported ${amount} ${currency}. Check it by hand.`, "attention");
    return flagged ?? (await Payment.findById(payment._id));
  }

  // Claim the payment once. A second delivery of the same event finds it already succeeded.
  const claimed = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $ne: "succeeded" } },
    { status: "succeeded", paidAt: new Date(), ...(actor ? { reviewedBy: actor._id, reviewedAt: new Date() } : {}), $push: { events: event("succeeded") } },
    { returnDocument: "after" },
  );
  const current = claimed ?? (await Payment.findById(payment._id));

  // Settle what was paid for. Running this again for an already-settled payment is harmless and repairs a half-done one.
  const t = await loadTarget(current);
  let attention = null;
  if (t.kind === "order") {
    const order = t.doc;
    if (order.status === "pending") {
      await markPaid(order._id, actor ?? null, { method: current.method, reference: current.reference });
    } else if (order.status === "paid" && order.paymentReference === current.reference) {
      if (!order.fulfilledAt) await markPaid(order._id, actor ?? null, { method: current.method, reference: current.reference });
    } else if (order.status === "paid") {
      attention = { code: "ORDER_ALREADY_PAID", note: `Order ${order.number} was already paid by another payment. This money must be refunded.` };
    } else {
      attention = { code: "ORDER_CANCELLED", note: `Order ${order.number} was cancelled before this payment arrived. This money must be refunded.` };
    }
  } else {
    const c = t.doc;
    if (c.paid && c.paymentReference === current.reference) {
      // already settled by this payment
    } else if (c.paid) {
      attention = { code: "CASE_ALREADY_PAID", note: `Case ${c.number} was already paid by another payment. This money must be refunded.` };
    } else if (["draft", "cancelled"].includes(c.status)) {
      attention = { code: "CASE_CANCELLED", note: `Case ${c.number} was cancelled before this payment arrived. This money must be refunded.` };
    } else if (c.approvedTotal !== current.amount || c.currency !== current.currency) {
      attention = { code: "CASE_PRICE_CHANGED", note: `The approved price of case ${c.number} changed after this payment was started. Refund it or settle the difference by hand.` };
    } else {
      await markCasePaid(c._id, actor ?? null, { method: current.method, reference: current.reference });
    }
  }

  if (attention && !current.attention?.code) {
    await Payment.updateOne({ _id: current._id }, { attention: { ...attention, at: new Date() }, $push: { events: event("attention", attention.code) } });
    await tellAdmins(current, "payment.attention", "Money arrived that cannot be used", `Payment ${current.reference}: ${attention.note}`, "attention");
  }
  if (claimed) {
    const ok = t.kind === "order" ? "Your courses are now open." : "Your case is paid. Thank you.";
    await tellStudent(current, "payment.confirmed", "Payment received", attention ? `We received payment ${current.reference}, but ${t.label.toLowerCase()} could not use it. We will contact you.` : `Payment ${current.reference} for ${t.label.toLowerCase()} was received. ${ok}`, "confirmed");
  }
  return Payment.findById(current._id);
};

// ---- housekeeping ----

// Unpaid attempts past their deadline stop being payable by the student. A late webhook can still settle them.
export const expireStalePayments = async (now = new Date()) =>
  (await Payment.updateMany(
    { status: { $in: ["created", "awaiting_proof"] }, expiresAt: { $lt: now } },
    { status: "expired", $push: { events: event("expired") } },
  )).modifiedCount;

// ---- manual review ----

export const reviewNotice = async (payment, target, user) =>
  tellAdmins(payment, "payment.review", "A transfer proof is waiting", `${user.userName} uploaded proof for ${payment.reference} (${target.label.toLowerCase()}, ${payment.amount / 100} ${payment.currency}).`, `review:${payment.proof?.key}`);

export const rejectPayment = async (payment, actor, reason) => {
  const rejected = await Payment.findOneAndUpdate(
    { _id: payment._id, status: "under_review" },
    { status: "rejected", rejectReason: reason, reviewedBy: actor._id, reviewedAt: new Date(), $push: { events: event("rejected", reason) } },
    { returnDocument: "after" },
  );
  if (!rejected) throw conflict("Only a payment under review can be rejected", "NOT_UNDER_REVIEW");
  await tellStudent(rejected, "payment.rejected", "Your payment was not accepted", `Payment ${rejected.reference} was rejected: ${reason}. You can start a new payment.`, "rejected");
  return rejected;
};

// ---- serializers ----

export const publicPayment = (p, { admin } = {}) => ({
  id: String(p._id),
  orderId: p.order ? String(p.order?._id ?? p.order) : null,
  labCaseId: p.labCase ? String(p.labCase?._id ?? p.labCase) : null,
  ...(admin ? { userId: String(p.user?._id ?? p.user), ...(p.user?.userName ? { user: { id: String(p.user._id), name: p.user.userName, email: p.user.email } } : {}) } : {}),
  method: p.method,
  provider: p.provider,
  amount: p.amount,
  currency: p.currency,
  status: p.status,
  reference: p.reference,
  redirectUrl: p.redirectUrl ?? null,
  instructions: p.instructions ?? null,
  expiresAt: p.expiresAt ?? null,
  proof: p.proof ? { originalName: p.proof.originalName, size: p.proof.size, ready: p.proof.status === "ready" } : null,
  paidAt: p.paidAt ?? null,
  rejectReason: p.rejectReason ?? null,
  failureReason: p.failureReason ?? null,
  ...(admin ? { attention: p.attention ?? null, reviewedAt: p.reviewedAt ?? null, events: p.events } : {}),
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});
