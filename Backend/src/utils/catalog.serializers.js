// Instructors are exposed by id + name only (never email/phone) to every viewer.
const person = (u) =>
  u && u.userName !== undefined
    ? { id: String(u._id), name: u.userName }
    : { id: String(u?._id ?? u) };

import { priceFor, pricesOf } from "./pricing.js";

// `view` = { currency } for students: price/currency then show the price for their region. Staff get the main price
// (price/currency) plus both prices in `prices`.
export const publicModule = (m, view) => ({
  id: String(m._id),
  courseId: String(m.course?._id ?? m.course),
  title: m.title,
  description: m.description,
  ...(view ? priceFor(m, view.currency) : { price: m.price, currency: m.currency }),
  prices: pricesOf(m),
  order: m.order,
  isRequired: m.isRequired,
  status: m.status,
  instructors: (m.instructors ?? []).map(person),
  createdAt: m.createdAt,
  updatedAt: m.updatedAt,
});

export const publicCourse = (c, modules, view) => ({
  id: String(c._id),
  slug: c.slug ?? null,
  hasThumbnail: Boolean(c.thumbnail?.key),
  title: c.title,
  description: c.description,
  category: c.category ?? null,
  ...(view ? priceFor(c, view.currency) : { price: c.price, currency: c.currency }),
  prices: pricesOf(c),
  status: c.status,
  instructors: (c.instructors ?? []).map(person),
  ...(modules ? { modules: modules.map((m) => publicModule(m, view)) } : {}),
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});
