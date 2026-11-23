import { Payment } from "../models/Payment.model.js";
import { Order } from "../models/Order.model.js";
import { Setting } from "../models/Setting.model.js";
import { AppError, badRequest, conflict, forbidden } from "../utils/AppError.js";
import { hasRole } from "../utils/roles.js";
import { objectId } from "../validators/user.validators.js";
import { listPaymentsQuery, methodsQuery } from "../validators/payment.validators.js";
import { extOf, resolveDentalUpload, safeFileName } from "../utils/fileTypes.js";
import { recordAudit } from "../services/audit.service.js";
import { downloadFor, failure, newFileKey, removeEntryFile, uploadFor, verifyEntry } from "../services/assignment.service.js";
import { providerForMethod, webhookProvider } from "../services/payments/index.js";
import { config } from "../config/env.js";
import {
  SETTINGS_KEY,
  applyOutcome,
  availableMethods,
  getManualSettings,
  publicPayment,
  rejectPayment,
  reviewNotice,
  startCheckout,
} from "../services/payment.service.js";

const isAdmin = (u) => hasRole(u, "SuperAdmin");
const PROOF_EXTS = ["png", "jpg", "jpeg", "webp", "pdf"];
const PROOF_MAX = 10 * 1024 * 1024;

const loadPayment = async (user, id) => {
  const p = await Payment.findById(objectId.parse(id));
  // Other people's payments look like they do not exist.
  if (!p || (!isAdmin(user) && String(p.user) !== String(user._id))) throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment not found");
  return p;
};
const loadOwn = async (user, id) => {
  const p = await loadPayment(user, id);
  if (String(p.user) !== String(user._id)) throw forbidden("This is not your payment", "NOT_OWNER");
  return p;
};
const loadOrderOf = async (user, id) => {
  const order = await Order.findById(objectId.parse(id));
  if (!order || (!isAdmin(user) && String(order.user) !== String(user._id))) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
  return order;
};

// ---- the student's side ----

export const methods = async (req, res) => {
  const { currency } = methodsQuery.parse(req.query);
  res.json({ success: true, data: { currency, methods: await availableMethods(currency) } });
};

export const checkout = async (req, res) => {
  const order = await loadOrderOf(req.user, req.params.id);
  if (String(order.user) !== String(req.user._id)) throw forbidden("Only the buyer can pay for an order", "NOT_OWNER");
  const payment = await startCheckout(req.user, order, req.body.method);
  res.status(201).json({ success: true, data: { payment: publicPayment(payment) } });
};

export const listForOrder = async (req, res) => {
  const order = await loadOrderOf(req.user, req.params.id);
  const rows = await Payment.find({ order: order._id }).sort({ createdAt: -1 });
  res.json({ success: true, data: { payments: rows.map((p) => publicPayment(p, { admin: isAdmin(req.user) })) } });
};

export const getPayment = async (req, res) => {
  const p = await loadPayment(req.user, req.params.id);
  res.json({ success: true, data: { payment: publicPayment(p, { admin: isAdmin(req.user) }) } });
};

export const cancel = async (req, res) => {
  const p = await loadOwn(req.user, req.params.id);
  const done = await Payment.findOneAndUpdate(
    { _id: p._id, status: { $in: ["created", "awaiting_proof"] } },
    { status: "cancelled", $push: { events: { at: new Date(), type: "cancelled", note: "by the student" } } },
    { returnDocument: "after" },
  );
  if (!done) throw conflict("Only a payment that has not been paid or sent for review can be cancelled", "NOT_CANCELLABLE");
  res.json({ success: true, data: { payment: publicPayment(done) } });
};

// PayPal-style return step: the buyer approved on the provider's page, now we take the money.
export const capture = async (req, res) => {
  const p = await loadOwn(req.user, req.params.id);
  const provider = p.provider === "manual" ? null : providerForMethod(p.method);
  if (!provider?.capture || !p.providerRef) throw badRequest("This payment does not need a capture step", "NO_CAPTURE");
  if (p.status === "succeeded") return res.json({ success: true, data: { payment: publicPayment(p) } });
  const outcome = await provider.capture(p);
  const done = await applyOutcome(p, outcome);
  res.json({ success: true, data: { payment: publicPayment(done) } });
};

// ---- manual transfers: the student uploads proof ----

const assertAwaitingProof = (p) => {
  if (p.provider !== "manual") throw badRequest("Only transfer payments take a proof", "NOT_MANUAL");
  if (p.status !== "awaiting_proof") throw conflict("This payment is not waiting for proof", "NOT_AWAITING_PROOF");
};

export const requestProofUpload = async (req, res) => {
  const p = await loadOwn(req.user, req.params.id);
  assertAwaitingProof(p);
  const { fileName, mimeType, size } = req.body;
  const spec = resolveDentalUpload({ fileName, mimeType, size });
  if (!PROOF_EXTS.includes(spec.ext)) throw badRequest("Upload a screenshot (png, jpg, webp) or a PDF of the transfer", "UNSUPPORTED_FILE_TYPE");
  if (size > PROOF_MAX) throw badRequest("The proof is limited to 10 MB", "FILE_TOO_LARGE");
  if (p.proof?.key) await removeEntryFile(p.proof); // a new upload replaces the old one
  p.proof = { key: newFileKey(`payments/${p._id}`, spec.ext), originalName: safeFileName(fileName), ext: spec.ext, mimeType: spec.mime, size };
  await p.save();
  res.status(201).json({ success: true, data: { payment: publicPayment(p), upload: await uploadFor(p.proof) } });
};

export const completeProofUpload = async (req, res) => {
  const p = await loadOwn(req.user, req.params.id);
  assertAwaitingProof(p);
  if (!p.proof?.key) throw conflict("Request an upload first", "NO_PENDING_UPLOAD");
  const err = await verifyEntry(p.proof);
  if (err) {
    if (err.purge) {
      await removeEntryFile(p.proof);
      p.proof = undefined;
      await p.save();
    }
    throw failure(err);
  }
  p.proof.status = "ready";
  p.status = "under_review";
  p.events.push({ at: new Date(), type: "proof_uploaded" });
  await p.save();
  const order = await Order.findById(p.order);
  await reviewNotice(p, order, req.user);
  res.json({ success: true, data: { payment: publicPayment(p) } });
};

// ---- SuperAdmin ----

export const list = async (req, res) => {
  const { status, method, orderId, attention, page, limit } = listPaymentsQuery.parse(req.query);
  const filter = { ...(status ? { status } : {}), ...(method ? { method } : {}), ...(orderId ? { order: orderId } : {}), ...(attention ? { "attention.code": { $exists: true } } : {}) };
  const [rows, total, counts] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).populate("user", "userName email"),
    Payment.countDocuments(filter),
    Payment.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
  ]);
  const byStatus = Object.fromEntries(counts.map((r) => [r._id, r.count]));
  res.json({
    success: true,
    data: { payments: rows.map((p) => publicPayment(p, { admin: true })), counts: byStatus, pagination: { page, limit, total, pages: Math.ceil(total / limit) } },
  });
};

export const proofAccess = async (req, res) => {
  const p = await Payment.findById(objectId.parse(req.params.id));
  if (!p?.proof?.key || p.proof.status !== "ready") throw new AppError(404, "PROOF_NOT_FOUND", "No proof was uploaded for this payment");
  res.json({ success: true, data: { url: await downloadFor(p.proof), fileName: p.proof.originalName, size: p.proof.size } });
};

export const approve = async (req, res) => {
  const p = await Payment.findById(objectId.parse(req.params.id));
  if (!p) throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment not found");
  if (p.status !== "under_review") throw conflict("Only a payment under review can be approved", "NOT_UNDER_REVIEW");
  const order = await Order.findById(p.order);
  // Never take a transfer for an order that cannot use it. Reject it and refund by hand instead.
  if (order.status !== "pending") throw conflict(`Order ${order.number} is ${order.status}. Reject this payment instead`, "ORDER_NOT_PAYABLE");
  const done = await applyOutcome(p, { outcome: "paid", amount: p.amount, currency: p.currency }, { actor: req.user });
  await recordAudit(req, {
    action: "payment.approve",
    entityType: "payment",
    entityId: p._id,
    changes: [{ field: "status", from: "under_review", to: done.status }],
    meta: { order: order.number, method: p.method, reference: p.reference, amount: p.amount, currency: p.currency },
  });
  res.json({ success: true, data: { payment: publicPayment(done, { admin: true }) } });
};

export const reject = async (req, res) => {
  const p = await Payment.findById(objectId.parse(req.params.id));
  if (!p) throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment not found");
  const done = await rejectPayment(p, req.user, req.body.reason);
  await recordAudit(req, {
    action: "payment.reject",
    entityType: "payment",
    entityId: p._id,
    changes: [{ field: "status", from: "under_review", to: "rejected" }],
    meta: { reference: p.reference, reason: req.body.reason },
  });
  res.json({ success: true, data: { payment: publicPayment(done, { admin: true }) } });
};

export const getMethodSettings = async (req, res) => {
  res.json({ success: true, data: { methods: await getManualSettings() } });
};

export const putMethodSettings = async (req, res) => {
  const before = await getManualSettings();
  const after = { ...before, ...Object.fromEntries(Object.entries(req.body.methods).map(([k, v]) => [k, v])) };
  const setting = await Setting.findOneAndUpdate({ key: SETTINGS_KEY }, { value: after, updatedBy: req.user._id }, { upsert: true, returnDocument: "after" });
  await recordAudit(req, { action: "setting.payment-methods", entityType: "setting", entityId: setting._id, changes: [{ field: "paymentMethods", from: before, to: after }] });
  res.json({ success: true, data: { methods: after } });
};

// ---- the provider calls us ----

// Public on purpose: the signature, not a login, proves who is calling.
export const webhook = async (req, res) => {
  const provider = webhookProvider(req.params.provider);
  if (!provider) throw new AppError(404, "NOT_FOUND", "Unknown payment provider");
  const evt = provider.verifyWebhook(req); // throws 401 when the signature is wrong
  const payment = await Payment.findOne({ provider: provider.name, providerRef: evt.providerRef });
  // Acknowledge unknown references so the provider stops retrying them.
  if (!payment) return res.json({ success: true, data: { received: true, matched: false } });
  await applyOutcome(payment, evt);
  res.json({ success: true, data: { received: true, matched: true } });
};

// Development only: stands in for the provider so the whole flow can be tried without money.
export const simulate = async (req, res) => {
  if (config.isProd) throw new AppError(404, "NOT_FOUND", "Not found");
  const p = await loadPayment(req.user, req.params.id);
  if (p.provider !== "fake") throw badRequest("Only fake-provider payments can be simulated", "NOT_FAKE");
  const done = await applyOutcome(p, { outcome: req.body.outcome, amount: p.amount, currency: p.currency });
  res.json({ success: true, data: { payment: publicPayment(done, { admin: isAdmin(req.user) }) } });
};
