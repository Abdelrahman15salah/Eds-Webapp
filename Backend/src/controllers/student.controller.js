import { User } from "../models/User.model.js";
import { Module } from "../models/Module.model.js";
import { Enrollment } from "../models/Enrollment.model.js";
import { Submission } from "../models/Submission.model.js";
import { Certificate } from "../models/Certificate.model.js";
import { Order } from "../models/Order.model.js";
import { LabCase } from "../models/LabCase.model.js";
import { AppError } from "../utils/AppError.js";
import { hasRole } from "../utils/roles.js";
import { objectId } from "../validators/user.validators.js";
import { moduleProgressMany } from "../services/assignment.service.js";
import { publicCertificate } from "../services/certificate.service.js";

// One student, seen by the people who look after them.
//  - SuperAdmin: everything about the person (access, progress, work, certificates, orders, Lab cases).
//  - An instructor: only what concerns the modules they teach, and only for students who own one of those modules.
//    Anyone else gets "not found", exactly as if the student did not exist.
export const getStudent = async (req, res) => {
  const admin = hasRole(req.user, "SuperAdmin");
  const student = await User.findById(objectId.parse(req.params.id));
  if (!student) throw new AppError(404, "STUDENT_NOT_FOUND", "Student not found");

  const enrollments = await Enrollment.find({ user: student._id, status: "active" }).populate("course", "title").populate("module", "title");
  const fullCourses = new Set(enrollments.filter((e) => e.scope === "course").map((e) => String(e.course._id)));
  const ownModules = new Set(enrollments.filter((e) => e.scope === "module").map((e) => String(e.module._id)));

  // modules this person may see: for an instructor, the ones they teach; for the admin, everything the student owns
  const candidates = await Module.find({
    $or: [{ course: { $in: [...fullCourses] } }, { _id: { $in: [...ownModules] } }],
    ...(admin ? {} : { instructors: req.user._id }),
  })
    .sort({ course: 1, order: 1 })
    .populate("course", "title");
  const mods = candidates.filter((m) => fullCourses.has(String(m.course._id)) || ownModules.has(String(m._id)));
  if (!admin && mods.length === 0) throw new AppError(404, "STUDENT_NOT_FOUND", "Student not found");

  const progress = await moduleProgressMany(student._id, mods.map((m) => m._id));
  const modules = await Promise.all(
    mods.map(async (m) => {
      const p = progress.get(String(m._id));
      return {
        module: { id: String(m._id), title: m.title, order: m.order, status: m.status },
        course: { id: String(m.course._id), title: m.course.title },
        access: fullCourses.has(String(m.course._id)) ? "whole course" : "this module",
        progress: { required: p.required, passed: p.passed, markedComplete: p.markedComplete, completed: p.completed, items: p.items },
      };
    }),
  );

  const moduleIds = mods.map((m) => m._id);
  const courseIds = [...new Set(mods.map((m) => String(m.course._id)))];
  const handedIn = await Submission.find({ user: student._id, module: { $in: moduleIds }, type: "file", status: { $ne: "draft" } })
    .sort({ submittedAt: -1 })
    .limit(30)
    .populate("assignment", "title passMark");
  const certificates = await Certificate.find({ user: student._id, ...(admin ? {} : { course: { $in: courseIds } }) }).sort({ createdAt: -1 });

  const data = {
    student: { id: String(student._id), name: student.userName, email: student.email, phoneNumber: student.phoneNumber ?? null, isActive: student.isActive, createdAt: student.createdAt },
    modules,
    submissions: handedIn.map((s) => ({
      id: String(s._id),
      assignment: { id: String(s.assignment?._id), title: s.assignment?.title },
      attemptNo: s.attemptNo,
      status: s.status,
      score: s.score ?? null,
      passed: s.passed ?? null,
      late: s.late,
      submittedAt: s.submittedAt ?? null,
    })),
    certificates: certificates.map(publicCertificate),
  };

  if (admin) {
    const [orders, labCases] = await Promise.all([
      Order.find({ user: student._id }).sort({ createdAt: -1 }).limit(20),
      LabCase.find({ user: student._id }).sort({ createdAt: -1 }).limit(20),
    ]);
    data.roles = student.roles;
    data.orders = orders.map((o) => ({ id: String(o._id), number: o.number, total: o.total, currency: o.currency, status: o.status, paymentMethod: o.paymentMethod ?? null, createdAt: o.createdAt }));
    data.labCases = labCases.map((c) => ({ id: String(c._id), number: c.number, status: c.status, currency: c.currency, createdAt: c.createdAt }));
  }
  res.json({ success: true, data });
};
