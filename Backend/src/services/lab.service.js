import { LabCase, LabService, LabAddress } from "../models/LabCase.model.js";
import { Payment } from "../models/Payment.model.js";
import { Setting, Counter } from "../models/Setting.model.js";
import { User } from "../models/User.model.js";
import { AppError, badRequest } from "../utils/AppError.js";
import { hasRole } from "../utils/roles.js";
import {
  BRIDGE_ROLES, DEFAULT_SERVICES, GINGIVAL_SERVICE, LAB_FILE_RULES, LAB_MIMES, MATERIALS, RESTORATIONS, TOOTH_BY_ID,
} from "../utils/labCatalog.js";
import { extOf, safeFileName } from "../utils/fileTypes.js";
import { notifyUsers } from "./notification.service.js";
import { newFileKey } from "./assignment.service.js";

// ---------- settings and price list ----------

export const SETTINGS_KEY = "labSettings";

// rushPercent: surcharge on a rush case. paymentTiming: before_work = pay once the price is approved and before work starts;
// on_delivery = work starts first, the final files unlock when the case is paid.
export const getLabSettings = async () => {
  const s = await Setting.findOne({ key: SETTINGS_KEY });
  return { rushPercent: 10, paymentTiming: "before_work", ...(s?.value ?? {}) };
};

export const getServices = async ({ activeOnly = false } = {}) => {
  if ((await LabService.estimatedDocumentCount()) === 0) {
    await LabService.insertMany(DEFAULT_SERVICES, { ordered: false }).catch((e) => {
      if (e?.code !== 11000 && !e?.writeErrors) throw e; // another request seeded at the same time
    });
  }
  return LabService.find(activeOnly ? { active: true } : {}).sort({ order: 1, name: 1 });
};

// ---------- case content rules ----------

const dup = (ids) => ids.length !== new Set(ids).size;

// Checks everything the schema cannot: bridges, implants, wax-ups and teeth used twice.
export const validateCaseContent = ({ groups, implantLibrary }) => {
  const used = new Set();
  groups.forEach((g, i) => {
    const n = i + 1;
    const def = RESTORATIONS[g.restoration];
    if (dup(g.teeth)) throw badRequest(`Restoration ${n} lists the same tooth twice`, "DUPLICATE_TOOTH");
    for (const t of g.teeth) {
      if (used.has(t)) throw badRequest(`Tooth ${t} belongs to more than one restoration`, "TOOTH_IN_TWO_GROUPS");
      used.add(t);
    }
    const waxup = def.waxup || ["Digital Waxup", "Physical Waxup"].includes(g.material);
    if (waxup && !String(g.waxupPurpose || "").trim()) throw badRequest(`Restoration ${n} needs a wax-up purpose`, "WAXUP_PURPOSE_REQUIRED");

    if (!def.bridge) {
      if (g.bridge) throw badRequest(`Restoration ${n} is not a bridge, so it cannot have bridge details`, "NOT_A_BRIDGE");
      return;
    }
    const b = g.bridge;
    if (!b) throw badRequest(`Restoration ${n} is a bridge and needs its bridge details`, "BRIDGE_DETAILS_REQUIRED");
    if (g.teeth.length < 2) throw badRequest(`Restoration ${n}: a bridge needs at least two teeth`, "BRIDGE_TOO_SMALL");
    const roleOf = Object.fromEntries(b.roles.map((r) => [r.tooth, r.role]));
    if (b.roles.length !== g.teeth.length || g.teeth.some((t) => !roleOf[t])) throw badRequest(`Restoration ${n}: give every tooth of the bridge a role`, "BRIDGE_ROLES_INCOMPLETE");
    const allowed = def.implant ? ["Implant Retainer", "Pontic"] : ["Retainer", "Pontic", "Maryland Wing"];
    if (b.roles.some((r) => !BRIDGE_ROLES.includes(r.role) || !allowed.includes(r.role))) throw badRequest(`Restoration ${n}: a role is not allowed for this kind of bridge`, "BRIDGE_ROLE_INVALID");
    const pontics = b.roles.filter((r) => r.role === "Pontic").length;
    if (pontics === b.roles.length) throw badRequest(`Restoration ${n}: a bridge needs at least one retainer`, "BRIDGE_NO_RETAINER");
    if (b.connection === "Bridge" && pontics === 0) throw badRequest(`Restoration ${n}: assign at least one pontic, or choose Splinted`, "BRIDGE_NO_PONTIC");
    if (b.connection === "Splinted" && pontics > 0) throw badRequest(`Restoration ${n}: splinted restorations cannot have pontics`, "SPLINT_HAS_PONTIC");
  });
  if (groups.some((g) => RESTORATIONS[g.restoration].implant) && !String(implantLibrary || "").trim()) {
    throw badRequest("The implant system / library is required for implant work", "IMPLANT_LIBRARY_REQUIRED");
  }
};

// Estimate from the price list. Material never changes the price. Anything without a published price is "unpriced".
export const priceCase = async ({ currency, groups, pinkPorcelain, rush }) => {
  const services = Object.fromEntries((await getServices({ activeOnly: true })).map((s) => [s.name, s]));
  const { rushPercent } = await getLabSettings();
  const lines = [];
  const unpriced = new Set();
  groups.forEach((g, i) => {
    const name = RESTORATIONS[g.restoration]?.service;
    const svc = name ? services[name] : null;
    if (!svc) return void unpriced.add(g.restoration);
    const units = svc.unit === "arch" ? new Set(g.teeth.map((t) => TOOTH_BY_ID[t].arch)).size : g.teeth.length;
    const unitPrice = currency === "EGP" ? svc.egp : svc.usd;
    lines.push({ service: svc.name, units, unitPrice, amount: units * unitPrice, group: i });
  });
  if (pinkPorcelain) {
    const svc = services[GINGIVAL_SERVICE];
    if (!svc) unpriced.add(GINGIVAL_SERVICE);
    else {
      const units = groups.reduce((n, g) => n + g.teeth.length, 0);
      const unitPrice = currency === "EGP" ? svc.egp : svc.usd;
      lines.push({ service: svc.name, units, unitPrice, amount: units * unitPrice });
    }
  }
  const subtotal = lines.reduce((n, l) => n + l.amount, 0);
  const rushAmount = rush ? Math.round((subtotal * rushPercent) / 100) : 0;
  return {
    lines,
    unpriced: [...unpriced],
    subtotal,
    rushPercent: rush ? rushPercent : 0,
    rushAmount,
    estimate: unpriced.size ? null : subtotal + rushAmount,
  };
};

// ---------- rights ----------

export const isAdmin = (u) => hasRole(u, "SuperAdmin");
export const isStaffUser = (u) => hasRole(u, "SuperAdmin", "LabStaff");

export const rightsOf = (user, c) => ({
  owner: String(c.user) === String(user._id),
  admin: isAdmin(user),
  designer: hasRole(user, "LabStaff") && c.assignedTo && String(c.assignedTo) === String(user._id),
});

// Other people's cases look like they do not exist. Staff never see drafts.
export const loadCaseFor = async (user, id) => {
  const c = await LabCase.findById(id);
  const rights = c ? rightsOf(user, c) : null;
  const staffView = rights && (rights.admin || rights.designer) && c.status !== "draft";
  if (!c || !(rights.owner || staffView)) throw new AppError(404, "CASE_NOT_FOUND", "Case not found");
  return { c, rights, staff: Boolean(staffView) };
};

export const nextCaseNumber = async () => {
  const k = await Counter.findOneAndUpdate({ _id: "labcase" }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return `EDS-D-${String(k.seq).padStart(4, "0")}`;
};

export const logEvent = (c, kind, by, note) => c.events.push({ at: new Date(), kind, ...(by ? { by: by._id ?? by } : {}), ...(note ? { note } : {}) });

// ---------- paying ----------

// Why this case cannot be paid right now, or null when it can.
export const casePayProblem = (c) => {
  if (c.status === "draft") return { code: "CASE_NOT_SUBMITTED", message: "Submit the case before paying" };
  if (c.status === "cancelled") return { code: "CASE_CANCELLED", message: "This case was cancelled" };
  if (c.paid) return { code: "ALREADY_PAID", message: "This case is already paid" };
  if (c.approvedTotal === null || c.approvedTotal === undefined) return { code: "PRICE_NOT_APPROVED", message: "EDS has not approved the price yet" };
  if (c.approvedTotal === 0) return { code: "NOTHING_TO_PAY", message: "There is nothing to pay for this case" };
  return null;
};

export const finalUnlocked = (c) => c.paid || c.approvedTotal === 0;

export const markCasePaid = async (caseId, actor, { method, reference } = {}) => {
  const c = await LabCase.findOneAndUpdate(
    { _id: caseId, paid: false, status: { $nin: ["draft", "cancelled"] } },
    { paid: true, paidAt: new Date(), paymentMethod: method, paymentReference: reference, $push: { events: { at: new Date(), kind: "paid", ...(actor ? { by: actor._id } : {}), note: method } } },
    { returnDocument: "after" },
  );
  if (c) {
    await tellAdmins(c, "lab.status", `Case ${c.number} was paid`, `${c.number} is paid (${method}).`, "paid");
    if (c.assignedTo) await tellDesigner(c, "lab.status", `Case ${c.number} was paid`, "You can start work.", "paid-designer");
  }
  return c;
};

// Open attempts to pay are closed when the price changes or the case is cancelled.
// A transfer already under review stays for a SuperAdmin to decide.
export const closeOpenPayments = (caseId, note) =>
  Payment.updateMany(
    { labCase: caseId, status: { $in: ["created", "awaiting_proof"] } },
    { status: "cancelled", $push: { events: { at: new Date(), type: "cancelled", note } } },
  );

// ---------- notifications ----------

const people = (ids) => User.find({ _id: { $in: ids }, isActive: true }).select("_id emailNotifications");
const link = (c) => ({ labCase: c._id });
export const tellCustomer = async (c, type, title, body, key) =>
  notifyUsers({ users: await people([c.user]), type, title, body, link: link(c), dedupeKey: `lab:${c._id}:${key}` });
export const tellDesigner = async (c, type, title, body, key) =>
  c.assignedTo ? notifyUsers({ users: await people([c.assignedTo]), type, title, body, link: link(c), dedupeKey: `lab:${c._id}:${key}` }) : 0;
export const tellAdmins = async (c, type, title, body, key) =>
  notifyUsers({ users: await User.find({ roles: "SuperAdmin", isActive: true }).select("_id emailNotifications"), type, title, body, link: link(c), dedupeKey: `lab:${c._id}:${key}` });

// ---------- files ----------

export const resolveLabUpload = ({ category, fileName, mimeType, size }) => {
  const rule = LAB_FILE_RULES[category];
  const ext = extOf(fileName);
  if (!rule.exts.includes(ext)) throw new AppError(400, "UNSUPPORTED_FILE_TYPE", `A ${category} file cannot be .${ext || "?"}. Allowed: ${rule.exts.join(", ")}`);
  if (!LAB_MIMES[ext].includes(mimeType)) throw new AppError(400, "MIME_MISMATCH", "The declared content type does not match the file extension");
  if (size > rule.max) throw new AppError(400, "FILE_TOO_LARGE", `Files of this kind are limited to ${rule.max / 1024 / 1024} MB`);
  return { ext, mime: mimeType };
};

export const newLabFile = (c, { category, fileName, mimeType, size }, uploader) => {
  const spec = resolveLabUpload({ category, fileName, mimeType, size });
  return { category, key: newFileKey(`lab/${c._id}/${category}`, spec.ext), originalName: safeFileName(fileName), ext: spec.ext, mimeType: spec.mime, size, uploadedBy: uploader._id };
};

export const CUSTOMER_FILE_STATUSES = ["draft", "submitted", "under_review", "assigned", "revision_requested"];
export const STAFF_FILE_STATUSES = ["assigned", "in_progress", "quality_check", "design_ready", "revision_requested", "completed"];

// ---------- serializers ----------

const fileInfo = (f, c, view) => ({
  id: String(f._id),
  category: f.category,
  originalName: f.originalName,
  ext: f.ext,
  size: f.size,
  ready: f.status === "ready",
  createdAt: f.createdAt,
  // The customer sees the final files exist but can only download them once the case is paid.
  ...(f.category === "final" && !view.staff ? { locked: !finalUnlocked(c) } : {}),
});

export const publicCase = (c, view = {}) => {
  const owner = view.owner ?? false;
  const problem = casePayProblem(c);
  return {
    id: String(c._id),
    number: c.number,
    ...(view.staff && view.customer ? { customer: { id: String(view.customer._id), name: view.customer.userName, email: view.customer.email } } : { customerId: String(c.user?._id ?? c.user) }),
    patient: c.patient,
    doctor: c.doctor,
    clinic: c.clinic,
    currency: c.currency,
    notation: c.notation,
    groups: c.groups.map((g) => ({ restoration: g.restoration, material: g.material, teeth: g.teeth, waxupPurpose: g.waxupPurpose || null, bridge: g.bridge ? { connection: g.bridge.connection, ponticDesign: g.bridge.ponticDesign ?? null, notes: g.bridge.notes, roles: g.bridge.roles.map((r) => ({ tooth: r.tooth, role: r.role })) } : null })),
    implantLibrary: c.implantLibrary,
    scanbody: c.scanbody,
    occlusion: c.occlusion,
    contacts: c.contacts,
    pinkPorcelain: c.pinkPorcelain,
    rush: c.rush,
    instructions: c.instructions,
    requireDesignApproval: c.requireDesignApproval,
    physicalDelivery: c.physicalDelivery,
    status: c.status,
    pricing: {
      lines: c.lines.map((l) => ({ service: l.service, units: l.units, unitPrice: l.unitPrice, amount: l.amount })),
      unpriced: c.unpriced,
      subtotal: c.subtotal,
      rushPercent: c.rushPercent,
      rushAmount: c.rushAmount,
      estimate: c.estimate,
      approvedTotal: c.approvedTotal,
      priceApproved: c.approvedTotal !== null && c.approvedTotal !== undefined,
      paymentTiming: c.paymentTiming ?? null,
    },
    payment: { paid: c.paid, paidAt: c.paidAt ?? null, method: c.paymentMethod ?? null, payable: !problem, reason: problem?.code ?? null },
    assignedTo: c.assignedTo ? { id: String(c.assignedTo?._id ?? c.assignedTo), ...(c.assignedTo?.userName ? { name: c.assignedTo.userName } : {}) } : null,
    files: c.files.filter((f) => view.staff || owner ? (view.staff || f.status === "ready" || c.status === "draft") : false).map((f) => fileInfo(f, c, view)),
    designApproval: { status: c.designApproval?.status ?? "none", decidedAt: c.designApproval?.decidedAt ?? null },
    revisions: c.revisions.map((r) => ({ at: r.at, note: r.note, resolved: Boolean(r.resolvedAt) })),
    delivery: { status: c.delivery?.status ?? "none", tracking: c.delivery?.tracking ?? "", address: c.delivery?.address ? { ...c.delivery.address.toObject?.() ?? c.delivery.address } : null, updatedAt: c.delivery?.updatedAt ?? null },
    submittedAt: c.submittedAt ?? null,
    completedAt: c.completedAt ?? null,
    cancelledAt: c.cancelledAt ?? null,
    cancelReason: c.cancelReason ?? null,
    ...(view.staff ? { events: c.events.map((e) => ({ at: e.at, kind: e.kind, by: e.by ? String(e.by) : null, note: e.note ?? null })) } : {}),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
};

export const publicService = (s) => ({ id: String(s._id), name: s.name, usd: s.usd, egp: s.egp, unit: s.unit, active: s.active, order: s.order });

export const getAddress = (userId) => LabAddress.findOne({ user: userId });
