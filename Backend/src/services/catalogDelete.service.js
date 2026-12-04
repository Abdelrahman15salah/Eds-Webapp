import { Course } from "../models/Course.model.js";
import { Module } from "../models/Module.model.js";
import { Material } from "../models/Material.model.js";
import { Assignment } from "../models/Assignment.model.js";
import { Submission } from "../models/Submission.model.js";
import { Session } from "../models/Session.model.js";
import { Announcement } from "../models/Announcement.model.js";
import { Enrollment } from "../models/Enrollment.model.js";
import { Order } from "../models/Order.model.js";
import { Certificate, ModuleCompletion } from "../models/Certificate.model.js";
import { conflict } from "../utils/AppError.js";
import { getStorage } from "./storage/index.js";
import { removeStoredAsset } from "./material.service.js";

// Deleting is only for content nobody has bought or worked on. Anything with history (orders, access, submissions,
// completions, certificates) must be archived instead, so a student never loses what they paid for or earned.
const refuse = (what, found) => {
  throw conflict(`This ${what} has ${found} and cannot be deleted. Archive it instead`, "HAS_HISTORY");
};

export const assertModuleDeletable = async (moduleIds) => {
  const [enrollments, orders, submissions, completions] = await Promise.all([
    Enrollment.exists({ module: { $in: moduleIds } }),
    Order.exists({ "items.module": { $in: moduleIds } }),
    Submission.exists({ module: { $in: moduleIds } }),
    ModuleCompletion.exists({ module: { $in: moduleIds } }),
  ]);
  if (enrollments || orders) refuse("module", "been bought or granted to students");
  if (submissions || completions) refuse("module", "student work or completions");
};

export const assertCourseDeletable = async (courseId, moduleIds) => {
  const [enrollments, orders, certs] = await Promise.all([
    Enrollment.exists({ course: courseId }),
    Order.exists({ "items.course": courseId }),
    Certificate.exists({ course: courseId }),
  ]);
  if (enrollments || orders) refuse("course", "been bought or granted to students");
  if (certs) refuse("course", "certificates");
  await assertModuleDeletable(moduleIds);
};

// Removes the database rows first, then the stored files (a leftover file is harmless, a row pointing to nothing is not).
const wipeModules = async (moduleIds) => {
  const [materials, assignments] = await Promise.all([Material.find({ module: { $in: moduleIds } }), Assignment.find({ module: { $in: moduleIds } })]);
  await Promise.all([
    Material.deleteMany({ module: { $in: moduleIds } }),
    Assignment.deleteMany({ module: { $in: moduleIds } }),
    Session.deleteMany({ module: { $in: moduleIds } }),
    Announcement.deleteMany({ module: { $in: moduleIds } }),
  ]);
  const storage = getStorage();
  await Promise.all([
    ...materials.map((m) => removeStoredAsset(m).catch(() => {})),
    ...assignments.flatMap((a) => (a.attachments || []).map((f) => storage.remove(f.key).catch(() => {}))),
  ]);
};

export const deleteModule = async (mod) => {
  await assertModuleDeletable([mod._id]);
  await wipeModules([mod._id]);
  await Module.deleteOne({ _id: mod._id });
};

export const deleteCourse = async (course) => {
  const modules = await Module.find({ course: course._id }).select("_id");
  const ids = modules.map((m) => m._id);
  await assertCourseDeletable(course._id, ids);
  await wipeModules(ids);
  await Promise.all([Module.deleteMany({ course: course._id }), Announcement.deleteMany({ course: course._id }), Session.deleteMany({ course: course._id })]);
  if (course.thumbnail?.key) await getStorage().remove(course.thumbnail.key).catch(() => {});
  if (course.thumbnailPending?.key) await getStorage().remove(course.thumbnailPending.key).catch(() => {});
  await Course.deleteOne({ _id: course._id });
};
