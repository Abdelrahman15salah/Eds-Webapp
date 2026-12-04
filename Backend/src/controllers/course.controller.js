import { Course } from "../models/Course.model.js";
import { Module } from "../models/Module.model.js";
import { escapeRegex } from "../utils/regex.js";
import { publicCourse } from "../utils/catalog.serializers.js";
import { assertInstructors, isStaff, loadCourseFor, uniqueSlug } from "../services/catalog.service.js";
import { COURSE_AUDIT_FIELDS, auditChange, recordAudit, snapshot } from "../services/audit.service.js";
import { AppError, conflict } from "../utils/AppError.js";
import { Order } from "../models/Order.model.js";
import { Enrollment } from "../models/Enrollment.model.js";
import { getCourseAccess } from "../services/enrollment.service.js";
import { currencyOf } from "../utils/geo.js";
import { slugify } from "../utils/slug.js";
import { resolveUpload, signatureMatches } from "../utils/fileTypes.js";
import { getStorage } from "../services/storage/index.js";
import { newKey } from "../services/material.service.js";
import { thumbnailUrl, uploadTtl } from "../services/thumbnail.service.js";
import { listCoursesQuery } from "../validators/course.validators.js";
import { deleteCourse as removeCourse } from "../services/catalogDelete.service.js";

const sortSpec = (sort) =>
  sort.startsWith("-") ? { [sort.slice(1)]: -1, _id: -1 } : { [sort]: 1, _id: 1 };

export const listCourses = async (req, res) => {
  const { status, category, search, page, limit, sort } = listCoursesQuery.parse(req.query);

  const filter = {};
  // Students only ever see published courses, whatever they ask for.
  if (!isStaff(req.user)) filter.status = "published";
  else if (status) filter.status = status;
  if (category) filter.category = category;
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ title: rx }, { description: rx }];
  }

  const [courses, total] = await Promise.all([
    Course.find(filter)
      .sort(sortSpec(sort))
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("instructors", "userName"),
    Course.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: {
      courses: await Promise.all(courses.map(async (c) => ({ ...publicCourse(c, undefined, viewFor(req)), thumbnailUrl: await thumbnailUrl(c) }))),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    },
  });
};

// Students see prices in the currency of their country; staff see the main price and both prices.
const viewFor = (req) => (isStaff(req.user) ? undefined : { currency: currencyOf(req) });

export const createCourse = async (req, res) => {
  await assertInstructors(req.body.instructors);
  let slug = req.body.slug;
  if (slug) {
    if (await Course.exists({ slug })) throw conflict("Slug already in use", "SLUG_TAKEN");
  } else {
    slug = await uniqueSlug(slugify(req.body.title));
  }
  const course = await Course.create({ ...req.body, slug, createdBy: req.user._id });
  await recordAudit(req, {
    action: "course.create",
    entityType: "course",
    entityId: course._id,
    changes: Object.entries(snapshot(course, COURSE_AUDIT_FIELDS)).map(([field, to]) => ({ field, from: null, to })),
  });
  await course.populate("instructors", "userName");
  res.status(201).json({ success: true, data: { course: publicCourse(course, []) } });
};

export const getCourse = async (req, res) => {
  const staff = isStaff(req.user);
  const byId = /^[a-f\d]{24}$/i.test(req.params.id);
  const rest = (courseId) => Promise.all([
    Module.find({ course: courseId, ...(staff ? {} : { status: "published" }) }).sort({ order: 1 }).populate("instructors", "userName"),
    // Students also learn what they already own in this course.
    staff ? undefined : getCourseAccess(req.user._id, courseId),
  ]);
  // When the course is addressed by id its modules and the student's access can be fetched while the course itself loads.
  const early = byId ? rest(req.params.id) : null;
  early?.catch(() => {}); // if the course turns out not to exist, nobody waits for these
  const course = await loadCourseFor(req.user, req.params.id);
  const [modules, access] = await (early ?? rest(course._id));
  res.json({ success: true, data: { course: { ...publicCourse(course, modules, viewFor(req)), thumbnailUrl: await thumbnailUrl(course) }, ...(access ? { access } : {}) } });
};

export const updateCourse = async (req, res) => {
  const course = await loadCourseFor(req.user, req.params.id);
  const before = snapshot(course, COURSE_AUDIT_FIELDS);
  const { category, ...rest } = req.body;
  if (rest.slug && rest.slug !== course.slug && (await Course.exists({ slug: rest.slug, _id: { $ne: course._id } }))) {
    throw conflict("Slug already in use", "SLUG_TAKEN");
  }
  const currencyChanged = rest.currency !== undefined && rest.currency !== course.currency;
  if (currencyChanged) {
    const hasSales = (await Order.exists({ "items.course": course._id })) || (await Enrollment.exists({ course: course._id }));
    if (hasSales) throw conflict("Currency cannot change once the course has orders or enrollments", "COURSE_HAS_SALES");
  }
  Object.assign(course, rest);
  if (category !== undefined) course.category = category ?? undefined;
  await course.save();
  // Modules always follow the course currency.
  if (currencyChanged) await Module.updateMany({ course: course._id }, { currency: course.currency });
  await auditChange(req, { action: "course.update", entityType: "course", doc: course, before, fields: COURSE_AUDIT_FIELDS });
  res.json({ success: true, data: { course: publicCourse(course) } });
};

export const setCourseInstructors = async (req, res) => {
  const course = await loadCourseFor(req.user, req.params.id);
  await assertInstructors(req.body.instructors);
  const before = snapshot(course, COURSE_AUDIT_FIELDS);
  course.instructors = req.body.instructors;
  await course.save();
  await auditChange(req, { action: "course.instructors", entityType: "course", doc: course, before, fields: COURSE_AUDIT_FIELDS });
  await course.populate("instructors", "userName");
  res.json({ success: true, data: { course: publicCourse(course) } });
};

// Archiving hides a course from the catalog but keeps the data and the access of students who already bought it.
// Deleting is only possible for a course nobody has bought or worked on (see catalogDelete.service.js).
const setStatus = (action, from, to, errCode, errMsg) => async (req, res) => {
  const course = await loadCourseFor(req.user, req.params.id);
  if (!from(course.status)) throw conflict(errMsg, errCode);
  const before = snapshot(course, COURSE_AUDIT_FIELDS);
  course.status = to;
  await course.save();
  await auditChange(req, { action, entityType: "course", doc: course, before, fields: COURSE_AUDIT_FIELDS });
  res.json({ success: true, data: { course: publicCourse(course) } });
};

export const archiveCourse = setStatus("course.archive", (s) => s !== "archived", "archived", "ALREADY_ARCHIVED", "Course is already archived");
// Restored courses return as drafts so they must be re-published deliberately.
export const restoreCourse = setStatus("course.restore", (s) => s === "archived", "draft", "NOT_ARCHIVED", "Course is not archived");

// ---- Thumbnail (SuperAdmin). Direct browser upload to private storage, verified before it goes live. ----

export const requestThumbnailUpload = async (req, res) => {
  const course = await loadCourseFor(req.user, req.params.id);
  const { fileName, mimeType, size } = req.body;
  const spec = resolveUpload({ kind: "thumbnail", fileName, mimeType, size });
  const storage = getStorage();
  if (course.thumbnailPending?.key) await storage.remove(course.thumbnailPending.key).catch(() => {});
  course.thumbnailPending = { key: newKey(`thumbnails/${course._id}`, spec.ext), ext: spec.ext, mimeType: spec.mime, size };
  await course.save();
  const upload = await storage.createUploadUrl({ key: course.thumbnailPending.key, contentType: spec.mime, size, expiresIn: uploadTtl() });
  res.json({ success: true, data: { upload: { ...upload, expiresAt: new Date(Date.now() + uploadTtl() * 1000) } } });
};

export const completeThumbnailUpload = async (req, res) => {
  const course = await loadCourseFor(req.user, req.params.id);
  const pending = course.thumbnailPending;
  if (!pending?.key) throw conflict("No thumbnail upload is waiting. Request an upload first", "NO_PENDING_UPLOAD");
  const storage = getStorage();
  const head = await storage.head(pending.key);
  if (!head) throw new AppError(409, "UPLOAD_NOT_FOUND", "No upload was received yet");
  const reject = async (code, msg) => {
    await storage.remove(pending.key);
    course.thumbnailPending = undefined;
    await course.save();
    throw new AppError(422, code, msg);
  };
  if (head.size !== pending.size) return reject("UPLOAD_SIZE_MISMATCH", "The uploaded file size differs from the declared size");
  if (!signatureMatches(pending.ext, head.firstBytes)) return reject("FILE_TYPE_MISMATCH", `The file content does not look like a .${pending.ext} file`);

  const old = course.thumbnail?.key;
  course.thumbnail = { key: pending.key, ext: pending.ext, mimeType: pending.mimeType, size: pending.size };
  course.thumbnailPending = undefined;
  await course.save();
  if (old) await storage.remove(old).catch(() => {});
  await recordAudit(req, { action: "course.thumbnail", entityType: "course", entityId: course._id, meta: { set: true } });
  res.json({ success: true, data: { course: { ...publicCourse(course), thumbnailUrl: await thumbnailUrl(course) } } });
};

export const removeThumbnail = async (req, res) => {
  const course = await loadCourseFor(req.user, req.params.id);
  if (!course.thumbnail?.key) throw new AppError(404, "NO_THUMBNAIL", "This course has no thumbnail");
  await getStorage().remove(course.thumbnail.key).catch(() => {});
  course.thumbnail = undefined;
  await course.save();
  await recordAudit(req, { action: "course.thumbnail", entityType: "course", entityId: course._id, meta: { set: false } });
  res.json({ success: true, data: { course: { ...publicCourse(course), thumbnailUrl: null } } });
};

export const deleteCourse = async (req, res) => {
  const course = await loadCourseFor(req.user, req.params.id);
  await removeCourse(course);
  await recordAudit(req, { action: "course.delete", entityType: "course", entityId: course._id, meta: { title: course.title } });
  res.json({ success: true, data: { deleted: true } });
};
