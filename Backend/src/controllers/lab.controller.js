import { currencyOf } from "../utils/geo.js";
import { LabCase, LabService, LabAddress, DELIVERY_STATUSES } from "../models/LabCase.model.js";
import { Payment } from "../models/Payment.model.js";
import { Setting } from "../models/Setting.model.js";
import { User } from "../models/User.model.js";
import { AppError, badRequest, conflict, forbidden } from "../utils/AppError.js";
import { hasRole } from "../utils/roles.js";
import { escapeRegex } from "../utils/regex.js";
import { objectId } from "../validators/user.validators.js";
import { listCasesQuery } from "../validators/lab.validators.js";
import { BRIDGE_CONNECTIONS, BRIDGE_ROLES, LAB_FILES_PER_CASE, LAB_FILE_RULES, MATERIALS, NOTATIONS, PONTIC_DESIGNS, RESTORATIONS, TEETH } from "../utils/labCatalog.js";
import { recordAudit } from "../services/audit.service.js";
import { downloadFor, failure, removeEntryFile, uploadFor, verifyEntry } from "../services/assignment.service.js";
import { caseTarget, publicPayment, startCheckout } from "../services/payment.service.js";
import {
  CUSTOMER_FILE_STATUSES, SETTINGS_KEY, STAFF_FILE_STATUSES, casePayProblem, closeOpenPayments, finalUnlocked, getAddress,
  getLabSettings, getServices, isAdmin, loadCaseFor, logEvent, markCasePaid, newLabFile, nextCaseNumber, priceCase,
  publicCase, publicService, tellAdmins, tellCustomer, tellDesigner, validateCaseContent,
} from "../services/lab.service.js";

// ---------- helpers ----------

const present = async (c, { rights, staff }) => {
  await c.populate([{ path: "user", select: "userName email" }, { path: "assignedTo", select: "userName" }]);
  return publicCase(c, { owner: rights.owner, staff, customer: c.user });
};
const reply = async (res, status, c, ctx, extra = {}) => res.status(status).json({ success: true, data: { case: await present(c, ctx), ...extra } });
const audit = (req, c, action, changes = [], meta = {}) =>
  recordAudit(req, { action, entityType: "labcase", entityId: c._id, changes, meta: { number: c.number, ...meta } });
const requireAdmin = (rights) => {
  if (!rights.admin) throw forbidden("Only a SuperAdmin can do this", "FORBIDDEN");
};
const requireOwner = (rights) => {
  if (!rights.owner) throw forbidden("Only the customer who sent this case can do this", "NOT_OWNER");
};
const fresh = (c) => LabCase.findById(c._id);

// ---------- public: what the form needs and a price preview ----------

export const catalog = async (req, res) => {
  const settings = await getLabSettings();
  res.json({
    success: true,
    data: {
      teeth: TEETH,
      notations: NOTATIONS,
      restorations: Object.entries(RESTORATIONS).map(([name, d]) => ({ name, service: d.service, bridge: Boolean(d.bridge), implant: Boolean(d.implant), waxup: Boolean(d.waxup), priced: Boolean(d.service) })),
      materials: MATERIALS,
      bridge: { connections: BRIDGE_CONNECTIONS, roles: BRIDGE_ROLES, ponticDesigns: PONTIC_DESIGNS },
      services: (await getServices({ activeOnly: true })).map(publicService),
      rushPercent: settings.rushPercent,
      fileRules: Object.fromEntries(Object.entries(LAB_FILE_RULES).map(([k, v]) => [k, { extensions: v.exts, maxBytes: v.max, uploadedBy: v.by }])),
      maxFilesPerCase: LAB_FILES_PER_CASE,
    },
  });
};

export const quote = async (req, res) => {
  const currency = currencyOf(req);
  res.json({ success: true, data: { quote: { currency, ...(await priceCase({ ...req.body, currency })) } } });
};

// ---------- customer: build and send a case ----------

const priceFields = (p) => ({ lines: p.lines, unpriced: p.unpriced, subtotal: p.subtotal, rushPercent: p.rushPercent, rushAmount: p.rushAmount, estimate: p.estimate });

// The case currency follows the customer's country (Egypt: EGP, elsewhere: USD) and stays the same for the life of the case.
export const createCase = async (req, res) => {
  const b = { ...req.body, currency: currencyOf(req) };
  validateCaseContent(b);
  const p = await priceCase(b);
  const c = await LabCase.create({
    ...b,
    ...priceFields(p),
    number: await nextCaseNumber(),
    user: req.user._id,
    status: "draft",
    events: [{ at: new Date(), kind: "created", by: req.user._id }],
  });
  await reply(res, 201, c, { rights: { owner: true }, staff: false });
};

export const updateCase = async (req, res) => {
  const { c, rights } = await loadCaseFor(req.user, objectId.parse(req.params.id));
  requireOwner(rights);
  if (c.status !== "draft") throw conflict("A case can only be edited before it is sent. Contact EDS for changes", "NOT_DRAFT");
  const { currency: _ignored, ...changes } = req.body; // the currency of a case never changes
  const next = { ...c.toObject(), ...changes };
  validateCaseContent(next);
  const p = await priceCase(next);
  c.set({ ...changes, ...priceFields(p) });
  await c.save();
  await reply(res, 200, c, { rights, staff: false });
};

export const listCases = async (req, res) => {
  const { scope, status, assignedTo, customer, search, attention, page, limit } = listCasesQuery.parse(req.query);
  const filter = {};
  const staffScope = scope === "all";
  if (staffScope) {
    if (isAdmin(req.user)) {
      filter.status = { $ne: "draft" };
      if (assignedTo) filter.assignedTo = assignedTo;
      if (customer) filter.user = customer;
    } else if (hasRole(req.user, "LabStaff")) {
      filter.assignedTo = req.user._id; // designers only ever see their own cases
      filter.status = { $ne: "draft" };
    } else {
      throw forbidden("Staff only", "FORBIDDEN");
    }
  } else {
    filter.user = req.user._id;
  }
  if (status) filter.status = status;
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ number: rx }, { patient: rx }, { clinic: rx }, { doctor: rx }];
  }
  if (staffScope && attention) {
    const open = ["submitted", "under_review", "assigned"];
    if (attention === "unassigned") Object.assign(filter, { assignedTo: null, status: { $in: ["submitted", "under_review"] } });
    if (attention === "awaiting_price") Object.assign(filter, { approvedTotal: null, status: { $in: open } });
    if (attention === "awaiting_payment") Object.assign(filter, { paid: false, approvedTotal: { $gt: 0 }, status: { $nin: ["draft", "cancelled"] } });
    if (attention === "awaiting_design_approval") filter["designApproval.status"] = "pending";
  }
  const [rows, total, counts] = await Promise.all([
    LabCase.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).populate("user", "userName email").populate("assignedTo", "userName"),
    LabCase.countDocuments(filter),
    staffScope ? LabCase.aggregate([{ $match: { ...(isAdmin(req.user) ? { status: { $ne: "draft" } } : { assignedTo: req.user._id }) } }, { $group: { _id: "$status", count: { $sum: 1 } } }]) : [],
  ]);
  res.json({
    success: true,
    data: {
      cases: rows.map((c) => publicCase(c, { owner: String(c.user?._id) === String(req.user._id), staff: staffScope, customer: c.user })),
      ...(staffScope ? { counts: Object.fromEntries(counts.map((r) => [r._id, r.count])) } : {}),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    },
  });
};

export const getCase = async (req, res) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  await reply(res, 200, ctx.c, ctx);
};

export const submitCase = async (req, res) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  const { c } = ctx;
  requireOwner(ctx.rights);
  if (c.status !== "draft") throw conflict("This case was already sent", "NOT_DRAFT");
  if (!c.files.some((f) => f.category === "scan" && f.status === "ready")) throw badRequest("Attach at least one scan file before sending", "SCAN_REQUIRED");
  if (c.physicalDelivery) {
    const a = await getAddress(req.user._id);
    if (!a) throw conflict("Save your delivery address first, or turn off physical delivery", "ADDRESS_REQUIRED");
    c.delivery.address = a.toObject();
  }
  // Prices may have changed while the case was a draft: the estimate is always recomputed on sending.
  c.set(priceFields(await priceCase(c.toObject())));
  c.status = "submitted";
  c.submittedAt = new Date();
  logEvent(c, "submitted", req.user);
  await c.save();
  await tellAdmins(c, "lab.submitted", `New case ${c.number}`, `${req.user.userName} sent case ${c.number} for ${c.patient}.`, "submitted");
  await reply(res, 200, c, ctx);
};

const CUSTOMER_CANCEL = ["draft", "submitted", "under_review", "assigned"];
export const cancelCase = async (req, res) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  const { c, rights } = ctx;
  if (!rights.owner && !rights.admin) throw forbidden("Not allowed", "FORBIDDEN");
  if (["completed", "cancelled"].includes(c.status)) throw conflict(`A ${c.status} case cannot be cancelled`, "NOT_CANCELLABLE");
  if (!rights.admin) {
    if (!CUSTOMER_CANCEL.includes(c.status)) throw conflict("Work has started. Contact EDS to cancel", "WORK_STARTED");
    if (c.paid) throw conflict("This case is paid. Contact EDS to cancel", "ALREADY_PAID");
  }
  const from = c.status;
  c.status = "cancelled";
  c.cancelledAt = new Date();
  c.cancelReason = req.body.reason;
  logEvent(c, "cancelled", req.user, req.body.reason);
  await c.save();
  await closeOpenPayments(c._id, "case cancelled");
  if (rights.admin && !rights.owner) await tellCustomer(c, "lab.status", `Case ${c.number} was cancelled`, req.body.reason || "EDS cancelled this case.", "cancelled");
  else if (from !== "draft") await tellAdmins(c, "lab.status", `Case ${c.number} was cancelled by the customer`, req.body.reason || "", "cancelled");
  if (rights.admin) await audit(req, c, "labcase.cancel", [{ field: "status", from, to: "cancelled" }], { reason: req.body.reason ?? null, paid: c.paid });
  await reply(res, 200, c, ctx, { refundNeeded: c.paid });
};

// ---------- files ----------

const canUpload = (c, rights, category) => {
  if (LAB_FILE_RULES[category].by === "customer") return rights.owner && CUSTOMER_FILE_STATUSES.includes(c.status);
  return (rights.admin || rights.designer) && STAFF_FILE_STATUSES.includes(c.status);
};
const loadFileCtx = async (req) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  const file = req.params.fileId ? ctx.c.files.id(req.params.fileId) : null;
  return { ...ctx, file };
};

export const requestFile = async (req, res) => {
  const ctx = await loadFileCtx(req);
  const { c, rights } = ctx;
  const { category } = req.body;
  if (!canUpload(c, rights, category)) throw forbidden("You cannot add this kind of file to this case right now", "UPLOAD_NOT_ALLOWED");
  if (c.files.length >= LAB_FILES_PER_CASE) throw badRequest(`At most ${LAB_FILES_PER_CASE} files per case`, "TOO_MANY_FILES");
  c.files.push(newLabFile(c, req.body, req.user));
  await c.save();
  const entry = c.files.at(-1);
  res.status(201).json({ success: true, data: { file: { id: String(entry._id), category, originalName: entry.originalName, size: entry.size }, upload: await uploadFor(entry) } });
};

export const completeFile = async (req, res) => {
  const ctx = await loadFileCtx(req);
  const { c, rights, file } = ctx;
  if (!file) throw new AppError(404, "FILE_NOT_FOUND", "File not found");
  if (!canUpload(c, rights, file.category)) throw forbidden("You cannot change this file now", "UPLOAD_NOT_ALLOWED");
  if (file.status !== "ready") {
    const err = await verifyEntry(file);
    if (err) {
      if (err.purge) {
        await removeEntryFile(file);
        file.deleteOne();
        await c.save();
      }
      throw failure(err);
    }
    file.status = "ready";
    logEvent(c, `file.${file.category}`, req.user, file.originalName);
    await c.save();
  }
  await reply(res, 200, c, ctx);
};

export const removeFile = async (req, res) => {
  const ctx = await loadFileCtx(req);
  const { c, rights, file } = ctx;
  if (!file) throw new AppError(404, "FILE_NOT_FOUND", "File not found");
  const mine = String(file.uploadedBy) === String(req.user._id);
  if (!canUpload(c, rights, file.category) || !(mine || rights.admin)) throw forbidden("You cannot remove this file", "UPLOAD_NOT_ALLOWED");
  await removeEntryFile(file);
  file.deleteOne();
  logEvent(c, "file.removed", req.user, file.originalName);
  await c.save();
  await reply(res, 200, c, ctx);
};

export const fileAccess = async (req, res) => {
  const { c, staff, file } = await loadFileCtx(req);
  if (!file || (file.status !== "ready" && !(staff === false && c.status === "draft"))) throw new AppError(404, "FILE_NOT_FOUND", "File not found");
  if (!staff && file.category === "final" && !finalUnlocked(c)) {
    throw new AppError(402, "PAYMENT_REQUIRED", "Pay for this case to unlock the final files");
  }
  res.json({ success: true, data: { url: await downloadFor(file), fileName: file.originalName, size: file.size } });
};

// ---------- SuperAdmin: price, assign, status, delivery ----------

const PRICE_OPEN = ["submitted", "under_review", "assigned"];

export const approvePrice = async (req, res) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  const { c, rights } = ctx;
  requireAdmin(rights);
  if (!PRICE_OPEN.includes(c.status)) throw conflict("The price can only be set before work starts", "WORK_STARTED");
  if (c.paid) throw conflict("This case is already paid, so its price is fixed", "ALREADY_PAID");
  if (await Payment.exists({ labCase: c._id, status: "under_review" })) throw conflict("A transfer for this case is under review. Decide it first", "PAYMENT_UNDER_REVIEW");
  const amount = req.body.amount ?? c.estimate;
  if (amount === null || amount === undefined) throw badRequest("This case has items without a published price. Enter the amount", "AMOUNT_REQUIRED");
  const before = c.approvedTotal;
  const settings = await getLabSettings();
  c.approvedTotal = amount;
  c.priceApprovedAt = new Date();
  c.priceApprovedBy = req.user._id;
  c.paymentTiming = settings.paymentTiming;
  logEvent(c, "price_approved", req.user, String(amount));
  await c.save();
  await closeOpenPayments(c._id, "price changed"); // an old attempt must never be paid at the old amount
  if (amount === 0) await markCasePaid(c._id, req.user, { method: "free", reference: "no charge" });
  await tellCustomer(c, "lab.price_approved", `Price approved for ${c.number}`, amount === 0 ? "There is no charge for this case." : `The price is ${amount / 100} ${c.currency}. You can pay now.`, `price:${c.priceApprovedAt.getTime()}`);
  await audit(req, c, "labcase.price", [{ field: "approvedTotal", from: before, to: amount }], { currency: c.currency, estimate: c.estimate });
  await reply(res, 200, await fresh(c), ctx);
};

export const assign = async (req, res) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  const { c, rights } = ctx;
  requireAdmin(rights);
  if (["completed", "cancelled"].includes(c.status)) throw conflict(`A ${c.status} case cannot be assigned`, "NOT_ASSIGNABLE");
  const designer = await User.findById(req.body.userId);
  if (!designer || !designer.isActive || !hasRole(designer, "LabStaff")) throw badRequest("Choose an active member of the lab staff", "NOT_LAB_STAFF");
  const before = c.assignedTo ? String(c.assignedTo) : null;
  c.assignedTo = designer._id;
  c.assignedAt = new Date();
  if (["submitted", "under_review"].includes(c.status)) c.status = "assigned";
  logEvent(c, "assigned", req.user, designer.userName);
  await c.save();
  await tellDesigner(c, "lab.assigned", `Case ${c.number} was assigned to you`, `${c.patient} · ${c.groups.length} restoration group(s).`, `assigned:${designer._id}`);
  await audit(req, c, "labcase.assign", [{ field: "assignedTo", from: before, to: String(designer._id) }]);
  await reply(res, 200, c, ctx);
};

// Who may move a case where. A designer works only on their own cases.
const DESIGNER_FLOW = {
  assigned: ["in_progress"],
  in_progress: ["quality_check", "design_ready"],
  quality_check: ["in_progress", "design_ready"],
  revision_requested: ["in_progress"],
  design_ready: ["completed", "in_progress"],
};
const ADMIN_FLOW = { ...DESIGNER_FLOW, submitted: ["under_review"] };

export const setStatus = async (req, res) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  const { c, rights } = ctx;
  if (!rights.admin && !rights.designer) throw forbidden("Only staff can change the status", "FORBIDDEN");
  const to = req.body.status;
  const from = c.status;
  if (!(rights.admin ? ADMIN_FLOW : DESIGNER_FLOW)[from]?.includes(to)) throw conflict(`A case cannot go from ${from} to ${to}`, "INVALID_TRANSITION");

  const staffFiles = c.files.filter((f) => f.status === "ready");
  if (to === "in_progress" && from === "assigned") {
    if (c.approvedTotal === null || c.approvedTotal === undefined) throw conflict("The price must be approved before work starts", "PRICE_NOT_APPROVED");
    if (c.paymentTiming === "before_work" && c.approvedTotal > 0 && !c.paid) throw conflict("The customer must pay before work starts", "PAYMENT_REQUIRED");
  }
  if (to === "design_ready") {
    if (!staffFiles.some((f) => ["preview", "final"].includes(f.category))) throw conflict("Upload a preview or final file first", "NO_DESIGN_FILES");
    c.designApproval.status = c.requireDesignApproval ? "pending" : "none";
    c.designApproval.decidedAt = undefined;
  }
  if (to === "completed") {
    if (c.requireDesignApproval && c.designApproval.status !== "approved") throw conflict("The customer has not approved the design yet", "DESIGN_NOT_APPROVED");
    if (!staffFiles.some((f) => f.category === "final")) throw conflict("Upload the final files first", "NO_FINAL_FILES");
    c.completedAt = new Date();
  }
  if (to === "in_progress") {
    const open = c.revisions.filter((r) => !r.resolvedAt).at(-1);
    if (open) open.resolvedAt = new Date();
    if (from === "design_ready") {
      c.designApproval.status = "none";
      c.designApproval.decidedAt = undefined;
    }
  }
  c.status = to;
  logEvent(c, `status.${to}`, req.user, req.body.note);
  await c.save();

  if (to === "in_progress" && from === "assigned") await tellCustomer(c, "lab.status", `Work started on ${c.number}`, "Your design is now in progress.", "started");
  if (to === "design_ready") {
    await tellCustomer(c, "lab.design_ready", `Design ready for ${c.number}`, c.requireDesignApproval ? "Please review the design and approve it or ask for changes." : "Your design is ready.", `design_ready:${Date.now()}`);
  }
  if (to === "completed") await tellCustomer(c, "lab.status", `Case ${c.number} is complete`, finalUnlocked(c) ? "Your final files are ready to download." : "Pay for the case to unlock your final files.", "completed");
  await reply(res, 200, c, ctx);
};

export const setDelivery = async (req, res) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  const { c, rights } = ctx;
  requireAdmin(rights);
  if (!c.physicalDelivery) throw conflict("This case has no physical delivery", "NO_PHYSICAL_DELIVERY");
  if (c.status !== "completed") throw conflict("Delivery starts once the case is completed", "NOT_COMPLETED");
  const to = req.body.status;
  if (DELIVERY_STATUSES.indexOf(to) < DELIVERY_STATUSES.indexOf(c.delivery.status)) throw conflict("Delivery cannot go backwards", "INVALID_TRANSITION");
  const before = c.delivery.status;
  c.delivery.status = to;
  if (req.body.tracking !== undefined) c.delivery.tracking = req.body.tracking;
  c.delivery.updatedAt = new Date();
  logEvent(c, `delivery.${to}`, req.user, c.delivery.tracking);
  await c.save();
  const words = { ready_for_delivery: "is ready for delivery", out_for_delivery: "is out for delivery", delivered: "was delivered" };
  await tellCustomer(c, "lab.status", `Case ${c.number} ${words[to]}`, c.delivery.tracking ? `Tracking: ${c.delivery.tracking}` : "", `delivery:${to}`);
  await audit(req, c, "labcase.delivery", [{ field: "delivery", from: before, to }], { tracking: c.delivery.tracking });
  await reply(res, 200, c, ctx);
};

// For money received outside the website (cash, a bank transfer EDS checked itself).
export const markPaid = async (req, res) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  const { c, rights } = ctx;
  requireAdmin(rights);
  const problem = casePayProblem(c);
  if (problem) throw conflict(problem.message, problem.code);
  if (await Payment.exists({ labCase: c._id, status: "under_review" })) throw conflict("A transfer for this case is under review. Decide it first", "PAYMENT_UNDER_REVIEW");
  await markCasePaid(c._id, req.user, { method: req.body.method, reference: req.body.reference });
  await closeOpenPayments(c._id, "paid another way");
  await audit(req, c, "labcase.mark-paid", [{ field: "paid", from: false, to: true }], { method: req.body.method, reference: req.body.reference ?? null, total: c.approvedTotal, currency: c.currency });
  await reply(res, 200, await fresh(c), ctx);
};

// ---------- the customer decides about a design ----------

export const approveDesign = async (req, res) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  const { c, rights } = ctx;
  requireOwner(rights);
  if (c.status !== "design_ready" || c.designApproval.status !== "pending") throw conflict("There is no design waiting for your approval", "NOTHING_TO_APPROVE");
  c.designApproval.status = "approved";
  c.designApproval.decidedAt = new Date();
  const hasFinal = c.files.some((f) => f.category === "final" && f.status === "ready");
  if (hasFinal) {
    c.status = "completed";
    c.completedAt = new Date();
  }
  logEvent(c, "design.approved", req.user);
  await c.save();
  await tellAdmins(c, "lab.design_approved", `Design approved for ${c.number}`, hasFinal ? "The case is complete." : "Upload the final files to complete it.", "approved");
  await tellDesigner(c, "lab.design_approved", `Design approved for ${c.number}`, hasFinal ? "The case is complete." : "Upload the final files to complete it.", "approved-designer");
  if (hasFinal) await tellCustomer(c, "lab.status", `Case ${c.number} is complete`, finalUnlocked(c) ? "Your final files are ready to download." : "Pay for the case to unlock your final files.", "completed");
  await reply(res, 200, c, ctx);
};

export const requestRevision = async (req, res) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  const { c, rights } = ctx;
  requireOwner(rights);
  if (c.status !== "design_ready") throw conflict("A revision can be requested while the design is ready for review", "NOTHING_TO_REVISE");
  c.revisions.push({ at: new Date(), note: req.body.note });
  c.designApproval.status = c.requireDesignApproval ? "revision_requested" : "none";
  c.designApproval.decidedAt = new Date();
  c.status = "revision_requested";
  logEvent(c, "revision.requested", req.user, req.body.note);
  await c.save();
  const key = `revision:${c.revisions.length}`;
  await tellDesigner(c, "lab.revision_requested", `Changes requested on ${c.number}`, req.body.note, key);
  await tellAdmins(c, "lab.revision_requested", `Changes requested on ${c.number}`, req.body.note, key);
  await reply(res, 200, c, ctx);
};

// ---------- paying ----------

export const checkout = async (req, res) => {
  const ctx = await loadCaseFor(req.user, objectId.parse(req.params.id));
  requireOwner(ctx.rights);
  const payment = await startCheckout(req.user, caseTarget(ctx.c), req.body.method);
  res.status(201).json({ success: true, data: { payment: publicPayment(payment) } });
};

export const listCasePayments = async (req, res) => {
  const { c, rights } = await loadCaseFor(req.user, objectId.parse(req.params.id));
  if (!rights.owner && !rights.admin) throw forbidden("Not allowed", "FORBIDDEN");
  const rows = await Payment.find({ labCase: c._id }).sort({ createdAt: -1 });
  res.json({ success: true, data: { payments: rows.map((p) => publicPayment(p, { admin: rights.admin })) } });
};

// ---------- the customer's delivery address ----------

export const getMyAddress = async (req, res) => {
  const a = await getAddress(req.user._id);
  res.json({ success: true, data: { address: a ? a.toObject() : null } });
};

export const putMyAddress = async (req, res) => {
  const { _id, user, ...rest } = (await LabAddress.findOneAndUpdate({ user: req.user._id }, { ...req.body, user: req.user._id }, { upsert: true, returnDocument: "after", runValidators: true })).toObject();
  res.json({ success: true, data: { address: rest } });
};

// ---------- SuperAdmin: staff, settings, price list ----------

export const listStaff = async (req, res) => {
  const users = await User.find({ roles: "LabStaff", isActive: true }).select("userName email").sort({ userName: 1 });
  const load = await LabCase.aggregate([{ $match: { assignedTo: { $in: users.map((u) => u._id) }, status: { $nin: ["completed", "cancelled", "draft"] } } }, { $group: { _id: "$assignedTo", open: { $sum: 1 } } }]);
  const by = Object.fromEntries(load.map((r) => [String(r._id), r.open]));
  res.json({ success: true, data: { staff: users.map((u) => ({ id: String(u._id), name: u.userName, email: u.email, openCases: by[String(u._id)] ?? 0 })) } });
};

export const getSettings = async (req, res) => {
  res.json({ success: true, data: { settings: await getLabSettings() } });
};

export const putSettings = async (req, res) => {
  const before = await getLabSettings();
  const s = await Setting.findOneAndUpdate({ key: SETTINGS_KEY }, { value: req.body, updatedBy: req.user._id }, { upsert: true, returnDocument: "after" });
  await recordAudit(req, { action: "setting.lab", entityType: "setting", entityId: s._id, changes: [{ field: "labSettings", from: before, to: req.body }] });
  res.json({ success: true, data: { settings: req.body } });
};

export const listServices = async (req, res) => {
  res.json({ success: true, data: { services: (await getServices()).map(publicService) } });
};

export const createService = async (req, res) => {
  await getServices(); // make sure the starting list exists first
  if (await LabService.exists({ name: req.body.name })) throw conflict("A service with this name already exists", "SERVICE_EXISTS");
  const s = await LabService.create(req.body);
  await recordAudit(req, { action: "labservice.create", entityType: "labservice", entityId: s._id, changes: [], meta: { name: s.name } });
  res.status(201).json({ success: true, data: { service: publicService(s) } });
};

export const updateService = async (req, res) => {
  await getServices();
  const s = await LabService.findById(objectId.parse(req.params.id));
  if (!s) throw new AppError(404, "SERVICE_NOT_FOUND", "Service not found");
  const changes = Object.keys(req.body).filter((k) => s[k] !== req.body[k]).map((k) => ({ field: k, from: s[k], to: req.body[k] }));
  s.set(req.body);
  await s.save();
  await recordAudit(req, { action: "labservice.update", entityType: "labservice", entityId: s._id, changes, meta: { name: s.name } });
  res.json({ success: true, data: { service: publicService(s) } });
};
