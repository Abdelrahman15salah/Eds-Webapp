import { Course } from "../models/Course.model.js";
import { Module } from "../models/Module.model.js";
import { User } from "../models/User.model.js";
import { Enrollment } from "../models/Enrollment.model.js";
import { AppError, badRequest, conflict } from "../utils/AppError.js";
import { hasRole } from "../utils/roles.js";
import { objectId } from "../validators/user.validators.js";
import { grantSchema, listEnrollmentsQuery } from "../validators/order.validators.js";
import { ensureEnrollment } from "../services/enrollment.service.js";
import { recordAudit } from "../services/audit.service.js";

const publicEnrollment = (e) => ({
  id: String(e._id),
  userId: String(e.user?._id ?? e.user),
  ...(e.user?.userName ? { user: { id: String(e.user._id), name: e.user.userName } } : {}),
  scope: e.scope,
  course: e.course?.title
    ? { id: String(e.course._id), slug: e.course.slug ?? null, title: e.course.title, status: e.course.status }
    : { id: String(e.course) },
  module: e.module?.title ? { id: String(e.module._id), title: e.module.title, order: e.module.order } : e.module ? { id: String(e.module) } : null,
  source: e.source,
  orderId: e.order ? String(e.order) : null,
  currency: e.currency ?? null,
  paidAmount: e.paidAmount,
  status: e.status,
  createdAt: e.createdAt,
});

const page = async (filter, { page: p, limit }) => {
  const [rows, total] = await Promise.all([
    Enrollment.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((p - 1) * limit)
      .limit(limit)
      .populate("course", "title slug status")
      .populate("module", "title order")
      .populate("user", "userName"),
    Enrollment.countDocuments(filter),
  ]);
  return { enrollments: rows.map(publicEnrollment), pagination: { page: p, limit, total, pages: Math.ceil(total / limit) } };
};

// The signed-in user's own active enrollments.
export const mine = async (req, res) => {
  const q = listEnrollmentsQuery.parse(req.query);
  res.json({ success: true, data: await page({ user: req.user._id, status: "active" }, q) });
};

// SuperAdmin: all enrollments, filterable.
export const list = async (req, res) => {
  const { page: p, limit, userId, courseId, ...rest } = listEnrollmentsQuery.parse(req.query);
  const filter = { ...rest, ...(userId ? { user: userId } : {}), ...(courseId ? { course: courseId } : {}) };
  res.json({ success: true, data: await page(filter, { page: p, limit }) });
};

// SuperAdmin: give a student access without an order.
export const grant = async (req, res) => {
  const { userId, courseId, moduleId } = grantSchema.parse(req.body);
  const user = await User.findById(userId);
  if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");
  if (!user.isActive || !hasRole(user, "Student")) {
    throw badRequest("Access can only be granted to active users with the Student role", "NOT_A_STUDENT");
  }

  let course;
  let mod;
  if (moduleId) {
    mod = await Module.findById(moduleId);
    if (!mod) throw new AppError(404, "MODULE_NOT_FOUND", "Module not found");
    course = await Course.findById(mod.course);
  } else {
    course = await Course.findById(courseId);
    if (!course) throw new AppError(404, "COURSE_NOT_FOUND", "Course not found");
  }

  const created = await ensureEnrollment({
    userId: user._id,
    type: mod ? "module" : "course",
    course: course._id,
    module: mod?._id,
    source: "grant",
    currency: course.currency,
    paidAmount: 0,
    grantedBy: req.user._id,
  });
  if (!created) throw conflict("User already has this access", "ALREADY_ENROLLED");

  const e = await Enrollment.findOne({ user: user._id, scopeKey: mod ? `module:${mod._id}` : `course:${course._id}`, status: "active" })
    .populate("course", "title slug status")
    .populate("module", "title order");
  await recordAudit(req, {
    action: "enrollment.grant",
    entityType: "enrollment",
    entityId: e._id,
    meta: { userId: String(user._id), course: String(course._id), module: mod ? String(mod._id) : null },
  });
  res.status(201).json({ success: true, data: { enrollment: publicEnrollment(e) } });
};

export const revoke = async (req, res) => {
  const e = await Enrollment.findOneAndUpdate(
    { _id: objectId.parse(req.params.id), status: "active" },
    { status: "revoked", revokedAt: new Date(), revokedBy: req.user._id },
    { returnDocument: "after" },
  );
  if (!e) throw new AppError(404, "ENROLLMENT_NOT_FOUND", "Active enrollment not found");
  await recordAudit(req, {
    action: "enrollment.revoke",
    entityType: "enrollment",
    entityId: e._id,
    meta: { userId: String(e.user), course: String(e.course), module: e.module ? String(e.module) : null },
  });
  res.json({ success: true, data: { enrollment: publicEnrollment(e) } });
};
