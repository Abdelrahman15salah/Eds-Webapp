import { Enrollment, scopeKeyFor } from "../models/Enrollment.model.js";

// What a user may open inside one course: everything, or specific modules.
export const getCourseAccess = async (userId, courseId) => {
  const rows = await Enrollment.find({ user: userId, course: courseId, status: "active" }).select("scope module");
  return {
    full: rows.some((r) => r.scope === "course"),
    moduleIds: rows.filter((r) => r.scope === "module").map((r) => String(r.module)),
  };
};

// Used by material/session endpoints (Stage 3+) for students.
export const hasModuleAccess = async (userId, mod, access) => {
  const courseId = mod.course?._id ?? mod.course;
  // Already known? loadModuleFor fetches it at the same time as the module, so asking again would be a wasted round trip.
  const known = access ?? (mod.$locals?.access?.userId === String(userId) ? mod.$locals.access : null);
  const a = known ?? (await getCourseAccess(userId, courseId));
  return a.full || a.moduleIds.includes(String(mod._id));
};

export const isEnrolledInCourse = (userId, courseId) =>
  Enrollment.exists({ user: userId, course: courseId, status: "active" }).then(Boolean);

// Creates an active enrollment unless one already exists. Safe to call repeatedly.
// Returns true when a new enrollment was created.
export const ensureEnrollment = async ({ userId, type, course, module, source, order, currency, paidAmount = 0, grantedBy }) => {
  const scopeKey = scopeKeyFor(type, type === "course" ? course : module);
  const res = await Enrollment.updateOne(
    { user: userId, scopeKey, status: "active" },
    {
      $setOnInsert: {
        user: userId,
        scopeKey,
        scope: type,
        course,
        ...(type === "module" ? { module } : {}),
        source,
        ...(order ? { order } : {}),
        currency,
        paidAmount,
        ...(grantedBy ? { grantedBy } : {}),
        status: "active",
      },
    },
    { upsert: true },
  );
  return res.upsertedCount > 0;
};
