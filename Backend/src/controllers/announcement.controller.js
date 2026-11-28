import { Announcement } from "../models/Announcement.model.js";
import { Module } from "../models/Module.model.js";
import { AppError, badRequest, conflict, forbidden } from "../utils/AppError.js";
import { hasRole } from "../utils/roles.js";
import { objectId } from "../validators/user.validators.js";
import { listAnnouncementsQuery } from "../validators/session.validators.js";
import { isAdmin, isAssignedToModule, isStaff, loadCourseFor } from "../services/catalog.service.js";
import { getCourseAccess } from "../services/enrollment.service.js";
import { auditChange, recordAudit, snapshot } from "../services/audit.service.js";
import { audienceOfCourse, notifyUsers, studentsOfModule } from "../services/notification.service.js";
import { User } from "../models/User.model.js";

const AUDIT_FIELDS = ["title", "body", "status"];

const publicAnnouncement = (a) => ({
  id: String(a._id),
  courseId: String(a.course),
  moduleId: a.module ? String(a.module) : null,
  title: a.title,
  body: a.body,
  status: a.status,
  author: a.createdBy?.userName ? { id: String(a.createdBy._id), name: a.createdBy.userName } : { id: String(a.createdBy?._id ?? a.createdBy) },
  createdAt: a.createdAt,
  updatedAt: a.updatedAt,
});

const isCourseInstructor = (user, course) =>
  (course.instructors ?? []).some((i) => String(i._id ?? i) === String(user._id));

// SuperAdmin, an instructor of the course, or (for module announcements) an instructor of that module.
const canPost = (user, course, mod) =>
  isAdmin(user) ||
  (hasRole(user, "Instructor") && (isCourseInstructor(user, course) || (mod && isAssignedToModule(user, mod))));

const loadAnnouncement = async (user, id) => {
  const a = await Announcement.findById(objectId.parse(id));
  if (!a) throw new AppError(404, "ANNOUNCEMENT_NOT_FOUND", "Announcement not found");
  const course = await loadCourseFor(user, a.course); // students get 404 for hidden courses
  const mod = a.module ? await Module.findById(a.module) : null;
  return { a, course, mod };
};

export const createAnnouncement = async (req, res) => {
  const course = await loadCourseFor(req.user, req.params.id);
  const { title, body, moduleId } = req.body;
  let mod = null;
  if (moduleId) {
    mod = await Module.findById(moduleId);
    if (!mod || String(mod.course) !== String(course._id)) throw badRequest("That module does not belong to this course", "INVALID_MODULE");
  }
  if (!canPost(req.user, course, mod)) throw forbidden("You are not assigned to this course", "NOT_ASSIGNED");

  const a = await Announcement.create({ course: course._id, module: mod?._id, title, body, createdBy: req.user._id });
  const users = mod ? await User.find({ _id: { $in: await studentsOfModule(mod) }, isActive: true }).select("_id emailNotifications") : await audienceOfCourse(course._id);
  await notifyUsers({
    users,
    type: "announcement.created",
    title: `${course.title}: ${title}`,
    body: body.length > 300 ? `${body.slice(0, 297)}...` : body,
    emailText: `${title}\n(${course.title}${mod ? `, ${mod.title}` : ""})\n\n${body}`,
    link: { course: course._id, module: mod?._id, announcement: a._id },
    dedupeKey: `announcement:${a._id}`,
  });
  await recordAudit(req, {
    action: "announcement.create",
    entityType: "announcement",
    entityId: a._id,
    changes: Object.entries(snapshot(a, AUDIT_FIELDS)).map(([field, to]) => ({ field, from: null, to })),
    meta: { course: String(course._id), module: mod ? String(mod._id) : null, recipients: users.length },
  });
  await a.populate("createdBy", "userName");
  res.status(201).json({ success: true, data: { announcement: publicAnnouncement(a), recipients: users.length } });
};

export const listAnnouncements = async (req, res) => {
  // A student's access and the course's modules do not depend on the course loading, so they are fetched while it loads.
  const early = !isStaff(req.user) && /^[a-f\d]{24}$/i.test(req.params.id) ? Promise.all([getCourseAccess(req.user._id, req.params.id), Module.find({ course: req.params.id }).select("_id")]) : null;
  early?.catch(() => {}); // unused if the course does not exist
  const course = await loadCourseFor(req.user, req.params.id);
  const { moduleId, status, page, limit } = listAnnouncementsQuery.parse(req.query);
  const filter = { course: course._id, status };

  if (isStaff(req.user)) {
    if (moduleId) filter.module = moduleId;
  } else {
    const [access, courseModules] = await (early ?? Promise.all([getCourseAccess(req.user._id, course._id), Module.find({ course: course._id }).select("_id")]));
    if (!access.full && !access.moduleIds.length) throw forbidden("Enroll in this course to read its announcements", "ACCESS_DENIED");
    if (status !== "published") throw forbidden("Not allowed", "FORBIDDEN");
    // course-wide announcements, plus those of modules the student owns
    const ownedModules = access.full ? courseModules.map((m) => String(m._id)) : access.moduleIds;
    filter.$or = [{ module: { $exists: false } }, { module: null }, { module: { $in: ownedModules } }];
    if (moduleId) filter.module = moduleId;
  }

  const [rows, total] = await Promise.all([
    Announcement.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("createdBy", "userName"),
    Announcement.countDocuments(filter),
  ]);
  res.json({ success: true, data: { announcements: rows.map(publicAnnouncement), pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
};

export const updateAnnouncement = async (req, res) => {
  const { a, course, mod } = await loadAnnouncement(req.user, req.params.id);
  if (!canPost(req.user, course, mod)) throw forbidden("You are not assigned to this course", "NOT_ASSIGNED");
  if (a.status === "archived") throw conflict("Archived announcements cannot be edited", "ARCHIVED");
  const before = snapshot(a, AUDIT_FIELDS);
  Object.assign(a, req.body);
  await a.save();
  await auditChange(req, { action: "announcement.update", entityType: "announcement", doc: a, before, fields: AUDIT_FIELDS });
  await a.populate("createdBy", "userName");
  res.json({ success: true, data: { announcement: publicAnnouncement(a) } });
};

export const archiveAnnouncement = async (req, res) => {
  const { a, course, mod } = await loadAnnouncement(req.user, req.params.id);
  if (!canPost(req.user, course, mod)) throw forbidden("You are not assigned to this course", "NOT_ASSIGNED");
  if (a.status === "archived") throw conflict("Announcement is already archived", "ALREADY_ARCHIVED");
  const before = snapshot(a, AUDIT_FIELDS);
  a.status = "archived";
  await a.save();
  await auditChange(req, { action: "announcement.archive", entityType: "announcement", doc: a, before, fields: AUDIT_FIELDS });
  await a.populate("createdBy", "userName");
  res.json({ success: true, data: { announcement: publicAnnouncement(a) } });
};
