import { Assignment } from "../models/Assignment.model.js";
import { Submission } from "../models/Submission.model.js";
import { Module } from "../models/Module.model.js";
import { User } from "../models/User.model.js";
import { AppError, badRequest, conflict, forbidden } from "../utils/AppError.js";
import { resolveDentalUpload, safeFileName, DENTAL_FILES_PER_SUBMISSION } from "../utils/fileTypes.js";
import { objectId } from "../validators/user.validators.js";
import { attemptSchema, progressQuery } from "../validators/assignment.validators.js";
import { isStaff, loadCourseFor, loadModuleFor } from "../services/catalog.service.js";
import { assertManage, assertView, materialRights } from "../services/material.service.js";
import { getCourseAccess } from "../services/enrollment.service.js";
import { auditChange, recordAudit, snapshot } from "../services/audit.service.js";
import { audienceOfModule, cairoTime, notifyUsers } from "../services/notification.service.js";
import { refreshCertificate } from "../services/certificate.service.js";
import {
  buildReview,
  canReveal,
  downloadFor,
  failure,
  loadAssignmentFor,
  moduleProgress,
  moduleProgressMany,
  newFileKey,
  publicAssignment,
  publicSubmission,
  removeEntryFile,
  standing,
  uploadFor,
  verifyEntry,
} from "../services/assignment.service.js";

const AUDIT_FIELDS = ["title", "description", "status", "dueAt", "passMark", "maxAttempts", "isRequired"];

const mineFor = async (userId, a) => standing(a, await Submission.find({ assignment: a._id, user: userId }));

// ---- listing / reading ----

export const listModuleAssignments = async (req, res) => {
  const mod = await loadModuleFor(req.user, objectId.parse(req.params.id));
  const rights = await materialRights(req.user, mod);
  assertView(rights);
  const filter = { module: mod._id };
  if (!rights.manage) filter.status = "published";
  const list = await Assignment.find(filter).sort({ order: 1, _id: 1 });
  const subs = rights.manage ? [] : await Submission.find({ user: req.user._id, module: mod._id });
  const data = list.map((a) =>
    publicAssignment(a, { manage: rights.manage, mine: rights.manage ? undefined : standing(a, subs.filter((s) => String(s.assignment) === String(a._id))) }),
  );
  res.json({ success: true, data: { assignments: data } });
};

export const getAssignment = async (req, res) => {
  const { a, rights } = await loadAssignmentFor(req.user, req.params.id);
  assertView(rights);
  res.json({ success: true, data: { assignment: publicAssignment(a, { manage: rights.manage, mine: rights.manage ? undefined : await mineFor(req.user._id, a) }) } });
};

// ---- instructor: create / edit / archive ----

const notifyPublished = async (a, mod) => {
  const users = await audienceOfModule(mod, { instructors: false });
  await notifyUsers({
    users,
    type: "assignment.published",
    title: `New assignment: ${a.title}`,
    body: a.dueAt ? `Due ${cairoTime(a.dueAt)}. Pass mark ${a.passMark}.` : `Pass mark ${a.passMark}.`,
    emailText: `A new assignment was published in your module.\n\n${a.title}\n${a.dueAt ? `Due: ${cairoTime(a.dueAt)}\n` : ""}Pass mark: ${a.passMark} out of 100\nAttempts: ${a.maxAttempts}`,
    link: { course: a.course, module: a.module, assignment: a._id },
    dedupeKey: `assignment:${a._id}:published`,
  });
};

export const createAssignment = async (req, res) => {
  const mod = await loadModuleFor(req.user, objectId.parse(req.params.id));
  assertManage(await materialRights(req.user, mod));
  const last = await Assignment.findOne({ module: mod._id }).sort({ order: -1 }).select("order");
  const status = req.body.status ?? "draft";
  const a = await Assignment.create({
    ...req.body,
    status,
    course: mod.course,
    module: mod._id,
    order: (last?.order ?? 0) + 1,
    publishedAt: status === "published" ? new Date() : undefined,
    createdBy: req.user._id,
  });
  if (status === "published") await notifyPublished(a, mod);
  await recordAudit(req, {
    action: "assignment.create",
    entityType: "assignment",
    entityId: a._id,
    changes: Object.entries(snapshot(a, AUDIT_FIELDS)).map(([field, to]) => ({ field, from: null, to })),
    meta: { module: String(mod._id), type: a.type },
  });
  res.status(201).json({ success: true, data: { assignment: publicAssignment(a, { manage: true }) } });
};

export const updateAssignment = async (req, res) => {
  const { a, mod, rights } = await loadAssignmentFor(req.user, req.params.id);
  assertManage(rights);
  if (a.status === "archived") throw conflict("Restore the assignment before editing it", "ARCHIVED");
  const { questions, ...rest } = req.body;
  if (questions) {
    if (a.type !== "mcq") throw badRequest("Only multiple-choice assignments have questions", "NOT_MCQ");
    // Changing questions after students answered would make old scores meaningless.
    if (await Submission.exists({ assignment: a._id })) throw conflict("Questions cannot change once students have submitted", "HAS_SUBMISSIONS");
    a.questions = questions;
  }
  const before = snapshot(a, AUDIT_FIELDS);
  const firstPublish = rest.status === "published" && !a.publishedAt;
  Object.assign(a, rest);
  if (rest.dueAt === null) a.dueAt = undefined;
  if (firstPublish) a.publishedAt = new Date();
  await a.save();
  if (firstPublish) await notifyPublished(a, mod);
  await auditChange(req, { action: "assignment.update", entityType: "assignment", doc: a, before, fields: AUDIT_FIELDS });
  res.json({ success: true, data: { assignment: publicAssignment(a, { manage: true }) } });
};

const setArchived = (archive) => async (req, res) => {
  const { a, rights } = await loadAssignmentFor(req.user, req.params.id);
  assertManage(rights);
  if (archive === (a.status === "archived")) throw conflict(archive ? "Assignment is already archived" : "Assignment is not archived", archive ? "ALREADY_ARCHIVED" : "NOT_ARCHIVED");
  const before = snapshot(a, AUDIT_FIELDS);
  a.status = archive ? "archived" : "draft";
  await a.save();
  await auditChange(req, { action: archive ? "assignment.archive" : "assignment.restore", entityType: "assignment", doc: a, before, fields: AUDIT_FIELDS });
  res.json({ success: true, data: { assignment: publicAssignment(a, { manage: true }) } });
};
export const archiveAssignment = setArchived(true);
export const restoreAssignment = setArchived(false);

// ---- instructor case files (students download them to work on) ----

export const addAttachment = async (req, res) => {
  const { a, rights } = await loadAssignmentFor(req.user, req.params.id);
  assertManage(rights);
  if (a.attachments.length >= DENTAL_FILES_PER_SUBMISSION) throw badRequest(`At most ${DENTAL_FILES_PER_SUBMISSION} case files per assignment`, "TOO_MANY_FILES");
  const { fileName, mimeType, size } = req.body;
  const spec = resolveDentalUpload({ fileName, mimeType, size });
  a.attachments.push({ key: newFileKey(`assignments/${a._id}/attachments`, spec.ext), originalName: safeFileName(fileName), ext: spec.ext, mimeType: spec.mime, size });
  await a.save();
  const entry = a.attachments.at(-1);
  res.status(201).json({ success: true, data: { file: { id: String(entry._id), originalName: entry.originalName, size }, upload: await uploadFor(entry) } });
};

export const completeAttachment = async (req, res) => {
  const { a, rights } = await loadAssignmentFor(req.user, req.params.id);
  assertManage(rights);
  const entry = a.attachments.id(req.params.fileId);
  if (!entry) throw new AppError(404, "FILE_NOT_FOUND", "File not found");
  if (entry.status !== "ready") {
    const err = await verifyEntry(entry);
    if (err) {
      if (err.purge) {
        await removeEntryFile(entry);
        entry.deleteOne();
        await a.save();
      }
      throw failure(err);
    }
    entry.status = "ready";
    await a.save();
  }
  res.json({ success: true, data: { assignment: publicAssignment(a, { manage: true }) } });
};

export const removeAttachment = async (req, res) => {
  const { a, rights } = await loadAssignmentFor(req.user, req.params.id);
  assertManage(rights);
  const entry = a.attachments.id(req.params.fileId);
  if (!entry) throw new AppError(404, "FILE_NOT_FOUND", "File not found");
  await removeEntryFile(entry);
  entry.deleteOne();
  await a.save();
  res.json({ success: true, data: { assignment: publicAssignment(a, { manage: true }) } });
};

// Staff and enrolled students may download the case files of a visible assignment.
export const attachmentAccess = async (req, res) => {
  const { a, rights } = await loadAssignmentFor(req.user, req.params.id);
  assertView(rights);
  const entry = a.attachments.id(req.params.fileId);
  if (!entry || (!rights.manage && entry.status !== "ready")) throw new AppError(404, "FILE_NOT_FOUND", "File not found");
  res.json({ success: true, data: { url: await downloadFor(entry), fileName: entry.originalName, size: entry.size } });
};

// ---- MCQ: instant grading ----

export const attemptMcq = async (req, res) => {
  const { a, rights } = await loadAssignmentFor(req.user, req.params.id);
  assertView(rights);
  if (rights.manage) throw forbidden("Staff cannot take assignments", "STAFF_CANNOT_SUBMIT");
  if (a.type !== "mcq") throw badRequest("This assignment is not multiple-choice", "NOT_MCQ");
  const { answers } = attemptSchema.parse(req.body);
  if (answers.length !== a.questions.length) throw badRequest(`Send exactly ${a.questions.length} answers (-1 for unanswered)`, "WRONG_ANSWER_COUNT");
  if (answers.some((v, i) => v >= a.questions[i].options.length)) throw badRequest("An answer points to an option that does not exist", "INVALID_ANSWER");

  const prior = await Submission.find({ assignment: a._id, user: req.user._id });
  const st = standing(a, prior);
  if (st.passed) throw conflict("You already passed this assignment", "ALREADY_PASSED");
  if (st.attemptsLeft === 0) throw conflict("No attempts left", "NO_ATTEMPTS_LEFT");

  const correct = answers.filter((v, i) => v === a.questions[i].correctIndex).length;
  const score = Math.round((correct / a.questions.length) * 1000) / 10;
  const now = new Date();
  const s = await Submission.create({
    assignment: a._id, course: a.course, module: a.module, user: req.user._id, type: "mcq",
    attemptNo: prior.length + 1, status: "graded", answers, score, passed: score >= a.passMark,
    late: Boolean(a.dueAt && now > a.dueAt), submittedAt: now, gradedAt: now,
  });
  if (s.passed) await refreshCertificate(req.user._id, a.course);
  const after = standing(a, [...prior, s]);
  res.status(201).json({
    success: true,
    data: { submission: publicSubmission(s, { review: canReveal(a, after) ? buildReview(a, s) : undefined }), attemptsLeft: after.attemptsLeft },
  });
};

// ---- progress ----

export const myProgress = async (req, res) => {
  const mod = await loadModuleFor(req.user, objectId.parse(req.params.id));
  const rights = await materialRights(req.user, mod);
  assertView(rights);
  const { userId } = progressQuery.parse(req.query);
  let target = req.user._id;
  if (userId && String(userId) !== String(req.user._id)) {
    assertManage(rights); // only staff of the module look at other students
    target = userId;
  }
  res.json({ success: true, data: { progress: await moduleProgress(target, mod._id) } });
};

export const courseProgress = async (req, res) => {
  const course = await loadCourseFor(req.user, req.params.id);
  const { userId } = progressQuery.parse(req.query);
  let target = req.user._id;
  if (userId && String(userId) !== String(req.user._id)) {
    if (!isStaff(req.user)) throw forbidden("Not allowed", "FORBIDDEN");
    const student = await User.findById(userId);
    if (!student) throw new AppError(404, "USER_NOT_FOUND", "User not found");
    target = student._id;
  }
  const [mods, access] = await Promise.all([Module.find({ course: course._id, status: "published" }).sort({ order: 1 }), getCourseAccess(req.user._id, course._id)]);
  const shown = [];
  for (const m of mods) {
    const rights = await materialRights(req.user, m, access);
    // Students see progress only for modules they own; staff see all.
    if (!rights.view && String(target) === String(req.user._id)) continue;
    shown.push(m);
  }
  const progress = await moduleProgressMany(target, shown.map((m) => m._id));
  const modules = shown.map((m) => ({ title: m.title, order: m.order, isRequired: m.isRequired, ...progress.get(String(m._id)) }));
  res.json({
    success: true,
    data: { courseId: String(course._id), modulesCompleted: modules.filter((m) => m.completed).length, modules },
  });
};
