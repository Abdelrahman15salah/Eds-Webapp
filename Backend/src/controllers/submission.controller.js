import { Assignment } from "../models/Assignment.model.js";
import { Submission } from "../models/Submission.model.js";
import { User } from "../models/User.model.js";
import { Module } from "../models/Module.model.js";
import { hasRole } from "../utils/roles.js";
import { AppError, badRequest, conflict, forbidden } from "../utils/AppError.js";
import { resolveDentalUpload, safeFileName, DENTAL_FILES_PER_SUBMISSION } from "../utils/fileTypes.js";
import { objectId } from "../validators/user.validators.js";
import { gradeSchema, listSubmissionsQuery } from "../validators/assignment.validators.js";
import { loadModuleFor } from "../services/catalog.service.js";
import { assertManage, assertView, materialRights } from "../services/material.service.js";
import { recordAudit } from "../services/audit.service.js";
import { notifyUsers } from "../services/notification.service.js";
import { refreshCertificate } from "../services/certificate.service.js";
import {
  buildReview,
  canReveal,
  downloadFor,
  failure,
  loadAssignmentFor,
  newFileKey,
  publicSubmission,
  removeEntryFile,
  standing,
  uploadFor,
  verifyEntry,
} from "../services/assignment.service.js";

// ---- shared loading ----

const loadSubmission = async (user, id) => {
  const s = await Submission.findById(objectId.parse(id));
  if (!s) throw new AppError(404, "SUBMISSION_NOT_FOUND", "Submission not found");
  const a = await Assignment.findById(s.assignment);
  const mod = await loadModuleFor(user, s.module);
  const rights = await materialRights(user, mod);
  const owner = String(s.user) === String(user._id);
  // Other students' work does not exist as far as a student can tell.
  if (!owner && !rights.manage) throw new AppError(404, "SUBMISSION_NOT_FOUND", "Submission not found");
  return { s, a, rights, owner };
};

// Student actions: the signed-in user must own the submission and the assignment must still be open to them.
const loadOwn = async (user, id) => {
  const ctx = await loadSubmission(user, id);
  if (!ctx.owner) throw forbidden("This is not your submission", "NOT_OWNER");
  if (ctx.a.status !== "published") throw new AppError(404, "ASSIGNMENT_NOT_FOUND", "Assignment not found");
  assertView(ctx.rights);
  return ctx;
};

// ---- student: file assignments ----

// Starts a new attempt (or returns the open draft).
export const startSubmission = async (req, res) => {
  const { a, rights } = await loadAssignmentFor(req.user, req.params.id);
  assertView(rights);
  if (rights.manage) throw forbidden("Staff cannot submit assignments", "STAFF_CANNOT_SUBMIT");
  if (a.type !== "file") throw badRequest("This assignment is multiple-choice. Use attempts instead", "NOT_FILE");

  const prior = await Submission.find({ assignment: a._id, user: req.user._id }).sort({ attemptNo: 1 });
  const draft = prior.find((s) => s.status === "draft");
  if (draft) return res.json({ success: true, data: { submission: publicSubmission(draft) } });
  const st = standing(a, prior);
  if (st.passed) throw conflict("You already passed this assignment", "ALREADY_PASSED");
  if (prior.some((s) => s.status === "submitted")) throw conflict("Your work is waiting to be graded. Reopen it to change it", "ALREADY_SUBMITTED");
  if (st.attemptsLeft === 0) throw conflict("No attempts left", "NO_ATTEMPTS_LEFT");

  const s = await Submission.create({ assignment: a._id, course: a.course, module: a.module, user: req.user._id, type: "file", attemptNo: prior.length + 1 });
  res.status(201).json({ success: true, data: { submission: publicSubmission(s) } });
};

export const addFile = async (req, res) => {
  const { s } = await loadOwn(req.user, req.params.id);
  if (s.status !== "draft") throw conflict("Reopen your submission to change its files", "NOT_DRAFT");
  if (s.files.length >= DENTAL_FILES_PER_SUBMISSION) throw badRequest(`At most ${DENTAL_FILES_PER_SUBMISSION} files per submission`, "TOO_MANY_FILES");
  const { fileName, mimeType, size } = req.body;
  const spec = resolveDentalUpload({ fileName, mimeType, size });
  s.files.push({ key: newFileKey(`submissions/${s._id}`, spec.ext), originalName: safeFileName(fileName), ext: spec.ext, mimeType: spec.mime, size });
  await s.save();
  const entry = s.files.at(-1);
  res.status(201).json({ success: true, data: { file: { id: String(entry._id), originalName: entry.originalName, size }, upload: await uploadFor(entry) } });
};

export const completeFile = async (req, res) => {
  const { s } = await loadOwn(req.user, req.params.id);
  if (s.status !== "draft") throw conflict("Reopen your submission to change its files", "NOT_DRAFT");
  const entry = s.files.id(req.params.fileId);
  if (!entry) throw new AppError(404, "FILE_NOT_FOUND", "File not found");
  if (entry.status !== "ready") {
    const err = await verifyEntry(entry);
    if (err) {
      if (err.purge) {
        await removeEntryFile(entry);
        entry.deleteOne();
        await s.save();
      }
      throw failure(err);
    }
    entry.status = "ready";
    await s.save();
  }
  res.json({ success: true, data: { submission: publicSubmission(s) } });
};

export const removeFile = async (req, res) => {
  const { s } = await loadOwn(req.user, req.params.id);
  if (s.status !== "draft") throw conflict("Reopen your submission to change its files", "NOT_DRAFT");
  const entry = s.files.id(req.params.fileId);
  if (!entry) throw new AppError(404, "FILE_NOT_FOUND", "File not found");
  await removeEntryFile(entry);
  entry.deleteOne();
  await s.save();
  res.json({ success: true, data: { submission: publicSubmission(s) } });
};

export const submit = async (req, res) => {
  const { s, a } = await loadOwn(req.user, req.params.id);
  if (s.status !== "draft") throw conflict("This submission was already handed in", "NOT_DRAFT");
  if (!s.files.length) throw badRequest("Add at least one file first", "NO_FILES");
  if (s.files.some((f) => f.status !== "ready")) throw conflict("Some files are not uploaded and verified yet", "FILES_NOT_READY");
  const now = new Date();
  s.status = "submitted";
  s.submittedAt = now;
  s.late = Boolean(a.dueAt && now > a.dueAt); // late work is accepted but flagged
  await s.save();
  res.json({ success: true, data: { submission: publicSubmission(s) } });
};

// Take back handed-in work to change it, as long as it has not been graded.
export const reopen = async (req, res) => {
  const { s } = await loadOwn(req.user, req.params.id);
  if (s.status === "graded") throw conflict("Graded work cannot be reopened", "ALREADY_GRADED");
  if (s.status === "draft") throw conflict("This submission is already open", "NOT_SUBMITTED");
  s.status = "draft";
  s.submittedAt = undefined;
  await s.save();
  res.json({ success: true, data: { submission: publicSubmission(s) } });
};

export const mySubmissions = async (req, res) => {
  const { a } = await loadAssignmentFor(req.user, req.params.id);
  const list = await Submission.find({ assignment: a._id, user: req.user._id }).sort({ attemptNo: 1 });
  const st = standing(a, list);
  const reveal = a.type === "mcq" && canReveal(a, st);
  res.json({
    success: true,
    data: { submissions: list.map((s) => publicSubmission(s, { review: reveal && s.status === "graded" ? buildReview(a, s) : undefined })), standing: st },
  });
};

// ---- reading (owner or the module's staff) ----

export const getSubmission = async (req, res) => {
  const { s, a, rights, owner } = await loadSubmission(req.user, req.params.id);
  const student = rights.manage ? await User.findById(s.user).select("userName email") : null;
  let review;
  if (s.type === "mcq") {
    const st = standing(a, await Submission.find({ assignment: a._id, user: s.user }));
    if (rights.manage || (owner && canReveal(a, st))) review = buildReview(a, s);
  }
  res.json({ success: true, data: { submission: publicSubmission(s, { review, user: student }) } });
};

export const fileAccess = async (req, res) => {
  const { s } = await loadSubmission(req.user, req.params.id);
  const entry = s.files.id(req.params.fileId);
  if (!entry || entry.status !== "ready") throw new AppError(404, "FILE_NOT_FOUND", "File not found");
  res.json({ success: true, data: { url: await downloadFor(entry), fileName: entry.originalName, size: entry.size } });
};

// ---- instructor: review and grade ----

export const listSubmissions = async (req, res) => {
  const { a, rights } = await loadAssignmentFor(req.user, req.params.id);
  assertManage(rights);
  const { status, userId, page, limit } = listSubmissionsQuery.parse(req.query);
  const filter = { assignment: a._id, status: status ?? { $ne: "draft" } };
  if (userId) filter.user = userId;
  const [rows, total, waiting] = await Promise.all([
    Submission.find(filter)
      .sort({ submittedAt: 1, _id: 1 }) // oldest waiting first
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("user", "userName email"),
    Submission.countDocuments(filter),
    Submission.countDocuments({ assignment: a._id, status: "submitted" }),
  ]);
  res.json({
    success: true,
    data: {
      submissions: rows.map((s) => publicSubmission(s, { user: s.user })),
      waitingForGrading: waiting,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    },
  });
};

// Grading queue: handed-in dental work across the modules this person teaches (everything for SuperAdmin), oldest first.
export const listWaiting = async (req, res) => {
  const { status, page, limit } = listSubmissionsQuery.parse(req.query);
  const filter = { type: "file", status: status ?? "submitted" };
  if (!hasRole(req.user, "SuperAdmin")) {
    filter.module = { $in: (await Module.find({ instructors: req.user._id }).select("_id")).map((m) => m._id) };
  }
  const [rows, total] = await Promise.all([
    Submission.find(filter).sort({ submittedAt: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).populate("user", "userName email").populate("assignment", "title passMark").populate("module", "title"),
    Submission.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: {
      submissions: rows.map((s) => ({
        ...publicSubmission(s, { user: s.user }),
        assignment: { id: String(s.assignment?._id), title: s.assignment?.title, passMark: s.assignment?.passMark },
        module: { id: String(s.module?._id), title: s.module?.title },
        courseId: String(s.course),
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    },
  });
};

export const grade = async (req, res) => {
  const { s, a, rights } = await loadSubmission(req.user, req.params.id);
  assertManage(rights);
  if (s.type === "mcq") throw conflict("Multiple-choice work is graded automatically", "MCQ_AUTO_GRADED");
  if (s.status === "draft") throw conflict("The student has not handed this in yet", "NOT_SUBMITTED");
  const { score, feedback } = req.body;
  const before = { status: s.status, score: s.score ?? null, passed: s.passed ?? null };
  s.score = score;
  s.passed = score >= a.passMark;
  s.feedback = feedback;
  s.status = "graded";
  s.gradedAt = new Date();
  s.gradedBy = req.user._id;
  await s.save();

  const student = await User.findById(s.user).select("_id emailNotifications isActive");
  if (student?.isActive) {
    await notifyUsers({
      users: [student],
      type: "assignment.graded",
      title: `Graded: ${a.title}`,
      body: `Score ${score}/100 (${s.passed ? "passed" : "not passed"}, pass mark ${a.passMark}).${feedback ? ` ${feedback.slice(0, 200)}` : ""}`,
      emailText: `Your work for "${a.title}" was graded.\n\nScore: ${score} out of 100\nPass mark: ${a.passMark}\nResult: ${s.passed ? "Passed" : "Not passed"}${feedback ? `\n\nFeedback:\n${feedback}` : ""}`,
      link: { course: s.course, module: s.module, assignment: a._id, submission: s._id },
      dedupeKey: `submission:${s._id}:graded:${s.gradedAt.getTime()}`,
    });
  }
  await recordAudit(req, {
    action: before.status === "graded" ? "submission.regrade" : "submission.grade",
    entityType: "submission",
    entityId: s._id,
    changes: [
      { field: "score", from: before.score, to: s.score },
      { field: "passed", from: before.passed, to: s.passed },
    ],
    meta: { assignment: String(a._id), student: String(s.user) },
  });
  if (s.passed) await refreshCertificate(s.user, s.course);
  const studentDoc = await User.findById(s.user).select("userName email");
  res.json({ success: true, data: { submission: publicSubmission(s, { user: studentDoc }) } });
};
