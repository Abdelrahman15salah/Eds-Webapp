import { Course } from "../models/Course.model.js";
import { Module } from "../models/Module.model.js";
import { AppError, badRequest } from "../utils/AppError.js";
import { escapeRegex } from "../utils/regex.js";
import { listCoursesQuery } from "../validators/course.validators.js";
import { thumbnailUrl } from "../services/thumbnail.service.js";
import { currencyOf, countryOf } from "../utils/geo.js";
import { priceFor } from "../utils/pricing.js";
import { getDiscountTiers } from "../services/order.service.js";

// What a visitor who is not signed in may see: published courses and their published module titles.
// Never materials, sessions, assignments, instructors' contact details or draft/archived content.
const person = (u) => ({ id: String(u._id), name: u.userName });

const card = async (c, moduleCount, currency) => ({
  id: String(c._id),
  slug: c.slug ?? null,
  title: c.title,
  description: c.description,
  category: c.category ?? null,
  ...priceFor(c, currency),
  thumbnailUrl: await thumbnailUrl(c),
  instructors: (c.instructors ?? []).map(person),
  moduleCount,
});

const sortSpec = (sort) => (sort.startsWith("-") ? { [sort.slice(1)]: -1, _id: -1 } : { [sort]: 1, _id: 1 });

export const listCourses = async (req, res) => {
  const { category, search, page, limit, sort } = listCoursesQuery.parse(req.query);
  const filter = { status: "published", ...(category ? { category } : {}) };
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ title: rx }, { description: rx }];
  }
  const [courses, total] = await Promise.all([
    Course.find(filter).sort(sortSpec(sort)).skip((page - 1) * limit).limit(limit).populate("instructors", "userName"),
    Course.countDocuments(filter),
  ]);
  const counts = await Module.aggregate([
    { $match: { course: { $in: courses.map((c) => c._id) }, status: "published" } },
    { $group: { _id: "$course", count: { $sum: 1 } } },
  ]);
  const byCourse = Object.fromEntries(counts.map((r) => [String(r._id), r.count]));
  res.json({
    success: true,
    data: {
      courses: await Promise.all(courses.map((c) => card(c, byCourse[String(c._id)] ?? 0, currencyOf(req)))),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    },
  });
};

export const getCourse = async (req, res) => {
  const key = String(req.params.idOrSlug);
  let query;
  if (/^[a-f\d]{24}$/i.test(key)) query = Course.findOne({ _id: key, status: "published" });
  else if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) query = Course.findOne({ slug: key, status: "published" });
  else throw badRequest("Invalid course id or slug", "VALIDATION_ERROR");
  const course = await query.populate("instructors", "userName");
  if (!course) throw new AppError(404, "COURSE_NOT_FOUND", "Course not found");

  const modules = await Module.find({ course: course._id, status: "published" }).sort({ order: 1 }).populate("instructors", "userName");
  res.json({
    success: true,
    data: {
      course: {
        ...(await card(course, modules.length, currencyOf(req))),
        modules: modules.map((m) => ({
          id: String(m._id),
          title: m.title,
          description: m.description,
          ...priceFor(m, currencyOf(req)),
          order: m.order,
          isRequired: m.isRequired,
          instructors: (m.instructors ?? []).map(person),
        })),
      },
    },
  });
};

// The discount table the cart will apply: more modules in one order, bigger discount.
export const discountTiers = async (req, res) => {
  res.json({ success: true, data: { tiers: await getDiscountTiers() } });
};

// Where the visitor is and the currency they will see. The website asks this once.
export const geo = async (req, res) => {
  res.json({ success: true, data: { country: countryOf(req), currency: currencyOf(req) } });
};
