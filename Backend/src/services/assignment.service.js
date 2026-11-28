import crypto from "node:crypto";
import { Assignment } from "../models/Assignment.model.js";
import { Submission } from "../models/Submission.model.js";
import { ModuleCompletion } from "../models/Certificate.model.js";
import { AppError } from "../utils/AppError.js";
import { config } from "../config/env.js";
import { DENTAL_SNIFF_BYTES, signatureMatches } from "../utils/fileTypes.js";
import { getStorage } from "./storage/index.js";
import { loadModuleFor } from "./catalog.service.js";
import { materialRights } from "./material.service.js";

// ---- loading with rights ----

// Students only meet published assignments; staff who manage the module meet all of them.
export const loadAssignmentFor = async (user, id) => {
  const a = await Assignment.findById(id);
  if (!a) throw new AppError(404, "ASSIGNMENT_NOT_FOUND", "Assignment not found");
  const mod = await loadModuleFor(user, a.module); // hides unpublished modules from students
  const rights = await materialRights(user, mod);
  if (!rights.manage && a.status !== "published") throw new AppError(404, "ASSIGNMENT_NOT_FOUND", "Assignment not found");
  return { a, mod, rights };
};

// ---- a student's standing on one assignment ----

export const standing = (a, subs) => {
  const graded = subs.filter((s) => s.status === "graded");
  const best = graded.reduce((m, s) => (s.score > (m ?? -1) ? s.score : m), null);
  const passed = graded.some((s) => s.passed);
  const attemptsUsed = subs.length;
  const latest = subs.slice().sort((x, y) => y.attemptNo - x.attemptNo)[0] ?? null;
  return {
    attemptsUsed,
    attemptsLeft: Math.max(0, a.maxAttempts - attemptsUsed),
    bestScore: best,
    passed,
    latest: latest && { id: String(latest._id), attemptNo: latest.attemptNo, status: latest.status, score: latest.score ?? null, passed: latest.passed ?? null, late: latest.late },
  };
};

// Correct answers are shown once the student passed or has no attempts left.
export const canReveal = (a, st) => st.passed || st.attemptsLeft === 0;

// ---- serializers ----

const fileInfo = (f) => ({ id: String(f._id), originalName: f.originalName, ext: f.ext, mimeType: f.mimeType, size: f.size, ready: f.status === "ready" });

export const publicAssignment = (a, { manage, mine } = {}) => ({
  id: String(a._id),
  moduleId: String(a.module),
  courseId: String(a.course),
  title: a.title,
  description: a.description,
  type: a.type,
  status: a.status,
  order: a.order,
  dueAt: a.dueAt ?? null,
  passMark: a.passMark,
  maxAttempts: a.maxAttempts,
  isRequired: a.isRequired,
  publishedAt: a.publishedAt ?? null,
  attachments: a.attachments.filter((f) => manage || f.status === "ready").map(fileInfo),
  ...(a.type === "mcq"
    ? {
        questionCount: a.questions?.length ?? 0,
        // Staff see the answer key; students only the questions and options.
        questions: (a.questions ?? []).map((q) =>
          manage
            ? { id: String(q._id), text: q.text, options: q.options, correctIndex: q.correctIndex, explanation: q.explanation }
            : { id: String(q._id), text: q.text, options: q.options },
        ),
      }
    : {}),
  ...(mine ? { mine } : {}),
  createdAt: a.createdAt,
  updatedAt: a.updatedAt,
});

export const publicSubmission = (s, { review, user } = {}) => ({
  id: String(s._id),
  assignmentId: String(s.assignment),
  moduleId: String(s.module),
  ...(user ? { student: { id: String(user._id), name: user.userName, email: user.email } } : { userId: String(s.user) }),
  type: s.type,
  attemptNo: s.attemptNo,
  status: s.status,
  files: s.files.map(fileInfo),
  score: s.score ?? null,
  passed: s.passed ?? null,
  feedback: s.feedback ?? null,
  late: s.late,
  submittedAt: s.submittedAt ?? null,
  gradedAt: s.gradedAt ?? null,
  autoGraded: s.type === "mcq",
  ...(review ? { review } : {}),
  createdAt: s.createdAt,
});

// Answer review for an MCQ attempt (only built when the student may see the answers).
export const buildReview = (a, s) =>
  a.questions.map((q, i) => ({
    questionId: String(q._id),
    yourAnswer: s.answers[i] ?? -1,
    correctIndex: q.correctIndex,
    correct: s.answers[i] === q.correctIndex,
    explanation: q.explanation,
  }));

// ---- files (instructor attachments and student uploads) ----

export const newFileKey = (prefix, ext) => `${prefix}/${crypto.randomBytes(16).toString("hex")}.${ext}`;

export const uploadFor = async (entry) => {
  const ttl = config.storage.uploadUrlTtlSeconds;
  const u = await getStorage().createUploadUrl({ key: entry.key, contentType: entry.mimeType, size: entry.size, expiresIn: ttl });
  return { ...u, expiresAt: new Date(Date.now() + ttl * 1000) };
};

export const downloadFor = async (entry) =>
  getStorage().createDownloadUrl({
    key: entry.key,
    fileName: entry.originalName,
    contentType: entry.mimeType,
    inline: false,
    expiresIn: config.storage.downloadUrlTtlSeconds,
  });

// Checks that the file really arrived with the declared size and content. Returns an error object or null.
export const verifyEntry = async (entry) => {
  const storage = getStorage();
  const head = await storage.head(entry.key, DENTAL_SNIFF_BYTES);
  if (!head) return { status: 409, code: "UPLOAD_NOT_FOUND", message: "No upload was received yet" };
  if (head.size !== entry.size) return { status: 422, code: "UPLOAD_SIZE_MISMATCH", message: "The uploaded file size differs from the declared size", purge: true };
  if (!signatureMatches(entry.ext, head.firstBytes, head.size)) {
    return { status: 422, code: "FILE_TYPE_MISMATCH", message: `The file content does not look like a .${entry.ext} file`, purge: true };
  }
  return null;
};

export const failure = (e) => new AppError(e.status, e.code, e.message);

export const removeEntryFile = (entry) => getStorage().remove(entry.key).catch(() => {});

// ---- progress ----

// Turns the loaded rows of one module into what a student sees: required assignments passed vs required.
const buildProgress = (moduleId, assignments, subs, marked) => {
  const items = assignments.map((a) => {
    const st = standing(a, subs.filter((x) => String(x.assignment) === String(a._id)));
    return {
      assignmentId: String(a._id),
      title: a.title,
      type: a.type,
      isRequired: a.isRequired,
      dueAt: a.dueAt ?? null,
      passMark: a.passMark,
      attemptsUsed: st.attemptsUsed,
      maxAttempts: a.maxAttempts,
      bestScore: st.bestScore,
      passed: st.passed,
      status: st.passed ? "passed" : st.latest ? (st.latest.status === "graded" ? "failed" : st.latest.status) : "not_started",
    };
  });
  const required = items.filter((i) => i.isRequired);
  const passed = required.filter((i) => i.passed).length;
  // An instructor can confirm completion by hand (the way to finish a module with no required assignments).
  return {
    moduleId: String(moduleId),
    required: required.length,
    passed,
    markedComplete: Boolean(marked),
    completed: (required.length > 0 && passed === required.length) || Boolean(marked),
    items,
  };
};

// Where one student stands in several modules: three queries in all, however many modules there are (a Map by module id).
export const moduleProgressMany = async (userId, moduleIds) => {
  const out = new Map();
  if (!moduleIds.length) return out;
  const [assignments, subs, marks] = await Promise.all([
    Assignment.find({ module: { $in: moduleIds }, status: "published" }).sort({ order: 1 }),
    Submission.find({ user: userId, module: { $in: moduleIds } }),
    ModuleCompletion.find({ user: userId, module: { $in: moduleIds } }).select("module"),
  ]);
  const marked = new Set(marks.map((m) => String(m.module)));
  for (const id of moduleIds) {
    const sid = String(id);
    out.set(sid, buildProgress(id, assignments.filter((a) => String(a.module) === sid), subs.filter((x) => String(x.module) === sid), marked.has(sid)));
  }
  return out;
};

// Where one student stands in one module.
export const moduleProgress = async (userId, moduleId) => (await moduleProgressMany(userId, [moduleId])).get(String(moduleId));

// Where several students stand in one module: three queries in all (a Map by user id).
export const moduleProgressForUsers = async (userIds, moduleId) => {
  const out = new Map();
  if (!userIds.length) return out;
  const [assignments, subs, marks] = await Promise.all([
    Assignment.find({ module: moduleId, status: "published" }).sort({ order: 1 }),
    Submission.find({ user: { $in: userIds }, module: moduleId }),
    ModuleCompletion.find({ user: { $in: userIds }, module: moduleId }).select("user"),
  ]);
  const marked = new Set(marks.map((m) => String(m.user)));
  for (const id of userIds) {
    const uid = String(id);
    out.set(uid, buildProgress(moduleId, assignments, subs.filter((x) => String(x.user) === uid), marked.has(uid)));
  }
  return out;
};
