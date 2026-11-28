import { Certificate, ModuleCompletion } from "../models/Certificate.model.js";
import { Setting } from "../models/Setting.model.js";
import { User } from "../models/User.model.js";
import { AppError, conflict } from "../utils/AppError.js";
import { hasRole } from "../utils/roles.js";
import { objectId } from "../validators/user.validators.js";
import { codeParam, listCertificatesQuery } from "../validators/certificate.validators.js";
import { loadCourseFor, loadModuleFor } from "../services/catalog.service.js";
import { hasModuleAccess } from "../services/enrollment.service.js";
import { assertManage, materialRights } from "../services/material.service.js";
import { recordAudit } from "../services/audit.service.js";
import { audienceOfModule } from "../services/notification.service.js";
import { moduleProgressForUsers } from "../services/assignment.service.js";
import {
  ISSUING_KEY,
  approveCertificate,
  courseStanding,
  getIssuingMode,
  publicCertificate,
  publicVerification,
  refreshCertificate,
  renderCertificatePdf,
} from "../services/certificate.service.js";

const isAdmin = (user) => hasRole(user, "SuperAdmin");

const loadCertificate = async (user, id) => {
  const c = await Certificate.findById(objectId.parse(id));
  // Other people's certificates look like they do not exist.
  if (!c || (!isAdmin(user) && String(c.user) !== String(user._id))) throw new AppError(404, "CERTIFICATE_NOT_FOUND", "Certificate not found");
  return c;
};

// ---- the student's side ----

export const myCertificates = async (req, res) => {
  const rows = await Certificate.find({ user: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, data: { certificates: rows.map(publicCertificate) } });
};

// Where the student stands for one course: current tier, next tier, and the certificate if there is one.
export const courseCertificate = async (req, res) => {
  const course = await loadCourseFor(req.user, req.params.id);
  const [standing, cert] = await Promise.all([courseStanding(req.user._id, course._id), Certificate.findOne({ user: req.user._id, course: course._id })]);
  res.json({
    success: true,
    data: {
      courseId: String(course._id),
      modulesCompleted: standing.completed,
      modulesTotal: standing.total,
      tier: standing.tier,
      next: standing.next,
      certificate: cert ? publicCertificate(cert) : null,
    },
  });
};

export const getCertificate = async (req, res) => {
  const c = await loadCertificate(req.user, req.params.id);
  res.json({ success: true, data: { certificate: publicCertificate(c) } });
};

export const downloadPdf = async (req, res) => {
  const c = await loadCertificate(req.user, req.params.id);
  if (c.status !== "issued" && !isAdmin(req.user)) {
    throw conflict(c.status === "pending" ? "This certificate is waiting for approval" : "This certificate was revoked", "CERTIFICATE_NOT_ISSUED");
  }
  const pdf = await renderCertificatePdf(c);
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="certificate-${c.code}.pdf"`,
    "Content-Length": pdf.length,
    "Cache-Control": "private, no-store",
  });
  res.send(pdf);
};

// ---- public: anyone with a code can check it ----

export const verify = async (req, res) => {
  const code = codeParam.safeParse(req.params.code);
  const c = code.success ? await Certificate.findOne({ code: code.data }) : null;
  // A certificate that is still waiting for approval does not exist for outsiders.
  if (!c || c.status === "pending") throw new AppError(404, "CERTIFICATE_NOT_FOUND", "No certificate matches this code");
  res.json({ success: true, data: { certificate: publicVerification(c) } });
};

// ---- SuperAdmin ----

export const listCertificates = async (req, res) => {
  const { status, courseId, page, limit } = listCertificatesQuery.parse(req.query);
  const filter = { ...(status ? { status } : {}), ...(courseId ? { course: courseId } : {}) };
  const [rows, total, counts] = await Promise.all([
    Certificate.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Certificate.countDocuments(filter),
    Certificate.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
  ]);
  const byStatus = { pending: 0, issued: 0, revoked: 0, ...Object.fromEntries(counts.map((r) => [r._id, r.count])) };
  res.json({
    success: true,
    data: { certificates: rows.map(publicCertificate), counts: byStatus, pagination: { page, limit, total, pages: Math.ceil(total / limit) } },
  });
};

const audit = (req, c, action, changes, meta) =>
  recordAudit(req, { action, entityType: "certificate", entityId: c._id, changes, meta: { student: String(c.user), course: String(c.course), code: c.code, ...meta } });

export const approve = async (req, res) => {
  const c = await Certificate.findById(objectId.parse(req.params.id));
  if (!c) throw new AppError(404, "CERTIFICATE_NOT_FOUND", "Certificate not found");
  if (c.status !== "pending") throw conflict("Only a certificate waiting for approval can be approved", "NOT_PENDING");
  await approveCertificate(c, req.user._id);
  await audit(req, c, "certificate.approve", [{ field: "status", from: "pending", to: "issued" }]);
  res.json({ success: true, data: { certificate: publicCertificate(c) } });
};

export const revoke = async (req, res) => {
  const c = await Certificate.findById(objectId.parse(req.params.id));
  if (!c) throw new AppError(404, "CERTIFICATE_NOT_FOUND", "Certificate not found");
  if (c.status === "revoked") throw conflict("Already revoked", "ALREADY_REVOKED");
  const from = c.status;
  c.status = "revoked";
  c.revokedAt = new Date();
  c.revokedBy = req.user._id;
  c.revokedReason = req.body.reason;
  await c.save();
  await audit(req, c, "certificate.revoke", [{ field: "status", from, to: "revoked" }], { reason: req.body.reason });
  res.json({ success: true, data: { certificate: publicCertificate(c) } });
};

export const reinstate = async (req, res) => {
  const c = await Certificate.findById(objectId.parse(req.params.id));
  if (!c) throw new AppError(404, "CERTIFICATE_NOT_FOUND", "Certificate not found");
  if (c.status !== "revoked") throw conflict("Only a revoked certificate can be reinstated", "NOT_REVOKED");
  c.status = "issued";
  c.issuedAt = c.issuedAt ?? new Date();
  c.revokedAt = undefined;
  c.revokedBy = undefined;
  c.revokedReason = undefined;
  await c.save();
  await audit(req, c, "certificate.reinstate", [{ field: "status", from: "revoked", to: "issued" }]);
  res.json({ success: true, data: { certificate: publicCertificate(c) } });
};

export const getIssuing = async (req, res) => {
  res.json({ success: true, data: { mode: await getIssuingMode() } });
};

export const putIssuing = async (req, res) => {
  const before = await getIssuingMode();
  const { mode } = req.body;
  const setting = await Setting.findOneAndUpdate({ key: ISSUING_KEY }, { value: mode, updatedBy: req.user._id }, { upsert: true, returnDocument: "after" });
  await recordAudit(req, { action: "setting.certificate-issuing", entityType: "setting", entityId: setting._id, changes: [{ field: "certificateIssuing", from: before, to: mode }] });
  res.json({ success: true, data: { mode } });
};

// ---- instructors confirm a module by hand ----

const loadManagedModule = async (user, id) => {
  const mod = await loadModuleFor(user, objectId.parse(id));
  assertManage(await materialRights(user, mod));
  return mod;
};

// Everyone who owns this module with where they stand: the list an instructor marks completions from.
export const listStudents = async (req, res) => {
  const mod = await loadManagedModule(req.user, req.params.id);
  const ids = (await audienceOfModule(mod, { instructors: false })).map((u) => u._id);
  const users = await User.find({ _id: { $in: ids } }).select("userName email").sort({ userName: 1 });
  const progress = await moduleProgressForUsers(users.map((u) => u._id), mod._id);
  const students = users.map((u) => {
    const p = progress.get(String(u._id));
    return { student: { id: String(u._id), name: u.userName, email: u.email }, required: p.required, passed: p.passed, markedComplete: p.markedComplete, completed: p.completed };
  });
  res.json({ success: true, data: { students } });
};

export const listCompletions = async (req, res) => {
  const mod = await loadManagedModule(req.user, req.params.id);
  const rows = await ModuleCompletion.find({ module: mod._id }).sort({ createdAt: -1 }).populate("user", "userName email").populate("markedBy", "userName");
  res.json({
    success: true,
    data: {
      completions: rows.map((r) => ({
        student: { id: String(r.user?._id), name: r.user?.userName, email: r.user?.email },
        markedBy: r.markedBy?.userName ?? null,
        note: r.note ?? null,
        markedAt: r.createdAt,
      })),
    },
  });
};

export const markComplete = async (req, res) => {
  const mod = await loadManagedModule(req.user, req.params.id);
  const student = await User.findById(req.body.userId).select("_id");
  if (!student) throw new AppError(404, "USER_NOT_FOUND", "User not found");
  if (!(await hasModuleAccess(student._id, mod))) throw conflict("This student does not own this module", "STUDENT_NOT_ENROLLED");
  const res1 = await ModuleCompletion.updateOne(
    { user: student._id, module: mod._id },
    { $setOnInsert: { user: student._id, module: mod._id, course: mod.course?._id ?? mod.course, markedBy: req.user._id, ...(req.body.note ? { note: req.body.note } : {}) } },
    { upsert: true },
  );
  if (res1.upsertedCount > 0) {
    await recordAudit(req, { action: "module.mark-complete", entityType: "module", entityId: mod._id, changes: [], meta: { student: String(student._id), note: req.body.note ?? null } });
  }
  const cert = await refreshCertificate(student._id, mod.course?._id ?? mod.course);
  res.status(res1.upsertedCount > 0 ? 201 : 200).json({ success: true, data: { marked: true, certificate: cert ? publicCertificate(cert) : null } });
};

export const unmarkComplete = async (req, res) => {
  const mod = await loadManagedModule(req.user, req.params.id);
  const del = await ModuleCompletion.deleteOne({ user: objectId.parse(req.params.userId), module: mod._id });
  if (!del.deletedCount) throw new AppError(404, "COMPLETION_NOT_FOUND", "This module was not marked complete for that student");
  await recordAudit(req, { action: "module.unmark-complete", entityType: "module", entityId: mod._id, changes: [], meta: { student: req.params.userId } });
  // An issued certificate is never taken back automatically; SuperAdmin can revoke it.
  res.json({ success: true, data: { marked: false } });
};
