import os from "node:os";
import mongoose from "mongoose";
import { User } from "../models/User.model.js";
import { Course } from "../models/Course.model.js";
import { Module } from "../models/Module.model.js";
import { RefreshToken } from "../models/RefreshToken.model.js";
import { AuditLog } from "../models/AuditLog.model.js";
import { Order } from "../models/Order.model.js";
import { Material } from "../models/Material.model.js";
import { Assignment } from "../models/Assignment.model.js";
import { Submission } from "../models/Submission.model.js";
import { Payment } from "../models/Payment.model.js";
import { LabCase } from "../models/LabCase.model.js";
import { Certificate } from "../models/Certificate.model.js";
import { Enrollment } from "../models/Enrollment.model.js";
import { DailyStat, PathStat } from "../models/Traffic.model.js";
import { cairoDay, lastDays, live } from "./traffic.service.js";

const TZ = "Africa/Cairo";
const countBy = (rows) => Object.fromEntries(rows.map((r) => [r._id ?? "none", r.count]));
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000);
const mb = (b) => Math.round((b / 1024 / 1024) * 10) / 10;

export const serverInfo = async () => {
  const mem = process.memoryUsage();
  let db = {
    state: ["disconnected", "connected", "connecting", "disconnecting"][mongoose.connection.readyState] ?? "unknown",
  };
  try {
    const s = await mongoose.connection.db.stats();
    db = {
      ...db,
      name: s.db,
      collections: s.collections,
      documents: s.objects,
      dataSizeMB: mb(s.dataSize),
      storageSizeMB: mb(s.storageSize),
      indexes: s.indexes,
    };
  } catch {
    /* stats unavailable */
  }
  return {
    status: db.state === "connected" ? "ok" : "degraded",
    environment: process.env.NODE_ENV ?? "development",
    nodeVersion: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    pid: process.pid,
    startedAt: new Date(live.startedAt),
    uptimeSeconds: Math.round(process.uptime()),
    memory: {
      rssMB: mb(mem.rss),
      heapUsedMB: mb(mem.heapUsed),
      heapTotalMB: mb(mem.heapTotal),
      systemTotalMB: mb(os.totalmem()),
      systemFreeMB: mb(os.freemem()),
    },
    cpu: { cores: os.cpus().length, loadAverage: os.loadavg().map((n) => Math.round(n * 100) / 100) },
    database: db,
    sinceBoot: {
      requests: live.requests,
      serverErrors: live.errors5xx,
      avgResponseMs: live.requests ? Math.round(live.totalMs / live.requests) : 0,
    },
  };
};

export const trafficSummary = async (days = 30) => {
  const range = lastDays(days);
  const [rows, topPaths] = await Promise.all([
    DailyStat.find({ day: { $in: range } }).lean(),
    PathStat.aggregate([
      { $match: { day: { $in: range } } },
      { $group: { _id: "$path", views: { $sum: "$views" } } },
      { $sort: { views: -1 } },
      { $limit: 10 },
    ]),
  ]);
  const byDay = Object.fromEntries(rows.map((r) => [r.day, r]));
  const series = range.map((day) => {
    const r = byDay[day] ?? {};
    return {
      day,
      pageViews: r.pageViews ?? 0,
      uniqueVisitors: r.uniqueVisitors ?? 0,
      requests: r.requests ?? 0,
      errors4xx: r.status4xx ?? 0,
      errors5xx: r.status5xx ?? 0,
      avgResponseMs: r.requests ? Math.round(r.totalMs / r.requests) : 0,
    };
  });
  const sum = (arr, k) => arr.reduce((a, r) => a + r[k], 0);
  const window = (n) => {
    const s = series.slice(-n);
    const requests = sum(s, "requests");
    const errors5xx = sum(s, "errors5xx");
    return {
      pageViews: sum(s, "pageViews"),
      // Sum of daily uniques: a person visiting on 3 days counts 3 times.
      uniqueVisitorDays: sum(s, "uniqueVisitors"),
      requests,
      errors5xx,
      errorRatePct: requests ? Math.round((errors5xx / requests) * 10000) / 100 : 0,
    };
  };
  return {
    timezone: TZ,
    today: window(1),
    last7Days: window(Math.min(7, days)),
    last30Days: window(Math.min(30, days)),
    topPages: topPaths.map((p) => ({ path: p._id, views: p.views })),
    daily: series,
  };
};

export const usersSummary = async () => {
  const since30 = daysAgo(30);
  const [total, byRole, active, new7, new30, signups, sessions] = await Promise.all([
    User.countDocuments(),
    User.aggregate([{ $unwind: "$roles" }, { $group: { _id: "$roles", count: { $sum: 1 } } }]),
    User.countDocuments({ isActive: true }),
    User.countDocuments({ createdAt: { $gte: daysAgo(7) } }),
    User.countDocuments({ createdAt: { $gte: since30 } }),
    User.aggregate([
      { $match: { createdAt: { $gte: since30 } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: TZ } },
          count: { $sum: 1 },
        },
      },
    ]),
    RefreshToken.countDocuments({ revokedAt: null, expiresAt: { $gt: new Date() } }),
  ]);
  const sg = Object.fromEntries(signups.map((s) => [s._id, s.count]));
  return {
    total,
    active,
    inactive: total - active,
    byRole: { Student: 0, Instructor: 0, SuperAdmin: 0, LabStaff: 0, ...countBy(byRole) },
    newLast7Days: new7,
    newLast30Days: new30,
    activeSessions: sessions,
    signupsPerDay: lastDays(30).map((day) => ({ day, count: sg[day] ?? 0 })),
  };
};

export const catalogSummary = async () => {
  const [cs, ms, cats, optional, noInstructors, matKind, matStatus, asgType, asgStatus, waiting, certRows] = await Promise.all([
    Course.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Module.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Course.aggregate([{ $group: { _id: "$category", count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    Module.countDocuments({ isRequired: false }),
    Course.countDocuments({ status: "published", instructors: { $size: 0 } }),
    Material.aggregate([{ $group: { _id: "$kind", count: { $sum: 1 } } }]),
    Material.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Assignment.aggregate([{ $group: { _id: "$type", count: { $sum: 1 } } }]),
    Assignment.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Submission.countDocuments({ status: "submitted" }),
    Certificate.aggregate([{ $group: { _id: { status: "$status", tier: "$tier" }, count: { $sum: 1 } } }]),
  ]);
  const certs = { pending: 0, issued: 0, revoked: 0, byTier: { bronze: 0, silver: 0, gold: 0, platinum: 0 } };
  for (const r of certRows) {
    certs[r._id.status] += r.count;
    if (r._id.status === "issued") certs.byTier[r._id.tier] += r.count;
  }
  const courses = { draft: 0, published: 0, archived: 0, ...countBy(cs) };
  const modules = { draft: 0, published: 0, archived: 0, ...countBy(ms) };
  const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  return {
    courses: { total: total(courses), ...courses },
    modules: { total: total(modules), ...modules, optional },
    byCategory: cats.map((c) => ({ category: c._id ?? "Uncategorised", courses: c.count })),
    publishedWithoutInstructors: noInstructors,
    assignments: {
      total: total(countBy(asgType)),
      mcq: 0,
      file: 0,
      ...countBy(asgType),
      draft: 0,
      published: 0,
      archived: 0,
      ...countBy(asgStatus),
      waitingForGrading: waiting,
    },
    certificates: certs,
    materials: {
      total: total(countBy(matKind)),
      document: 0,
      image: 0,
      video: 0,
      ...countBy(matKind),
      draft: 0,
      published: 0,
      archived: 0,
      ...countBy(matStatus),
    },
  };
};

// Money is per currency: EGP and USD are never added together.
export const salesSummary = async () => {
  const today = cairoDay();
  const days30 = lastDays(30);
  const [statusRows, paidRows, pendingRows, enrollBySource, topCourses, payRows, underReview, attention] = await Promise.all([
    Order.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Order.aggregate([
      { $match: { status: "paid", paidAt: { $gte: daysAgo(31) } } },
      {
        $group: {
          _id: {
            day: { $dateToString: { format: "%Y-%m-%d", date: "$paidAt", timezone: TZ } },
            currency: "$currency",
          },
          revenue: { $sum: "$total" },
          orders: { $sum: 1 },
        },
      },
    ]),
    Order.aggregate([{ $match: { status: "pending" } }, { $group: { _id: "$currency", amount: { $sum: "$total" }, orders: { $sum: 1 } } }]),
    Enrollment.aggregate([{ $match: { status: "active" } }, { $group: { _id: "$source", count: { $sum: 1 } } }]),
    Enrollment.aggregate([
      { $match: { status: "active" } },
      { $group: { _id: "$course", enrollments: { $sum: 1 } } },
      { $sort: { enrollments: -1 } },
      { $limit: 5 },
      { $lookup: { from: "courses", localField: "_id", foreignField: "_id", as: "course" } },
      { $unwind: "$course" },
      { $project: { _id: 0, courseId: "$_id", title: "$course.title", enrollments: 1 } },
    ]),
    Payment.aggregate([
      { $match: { status: "succeeded", paidAt: { $gte: daysAgo(30) } } },
      { $group: { _id: { method: "$method", currency: "$currency" }, amount: { $sum: "$amount" }, payments: { $sum: 1 } } },
    ]),
    Payment.countDocuments({ status: "under_review" }),
    Payment.countDocuments({ "attention.code": { $exists: true } }),
  ]);
  const payments = { underReview, needsAttention: attention, last30DaysByMethod: {} };
  for (const r of payRows) {
    (payments.last30DaysByMethod[r._id.method] ??= { EGP: 0, USD: 0, payments: 0 })[r._id.currency] += r.amount;
    payments.last30DaysByMethod[r._id.method].payments += r.payments;
  }

  const rev = (cur, days) =>
    paidRows
      .filter((r) => r._id.currency === cur && days.includes(r._id.day))
      .reduce((a, r) => a + r.revenue, 0);
  const cnt = (days) => paidRows.filter((r) => days.includes(r._id.day)).reduce((a, r) => a + r.orders, 0);
  const windows = { today: [today], last7Days: days30.slice(-7), last30Days: days30 };
  const byWindow = Object.fromEntries(
    Object.entries(windows).map(([k, d]) => [k, { paidOrders: cnt(d), revenue: { EGP: rev("EGP", d), USD: rev("USD", d) } }]),
  );
  const status = { pending: 0, paid: 0, cancelled: 0, ...countBy(statusRows) };
  return {
    orders: { total: status.pending + status.paid + status.cancelled, ...status },
    revenue: byWindow,
    pending: Object.fromEntries(pendingRows.map((r) => [r._id, { amount: r.amount, orders: r.orders }])),
    payments,
    enrollments: { purchase: 0, grant: 0, ...countBy(enrollBySource) },
    topCourses,
    revenueDaily: days30.map((day) => ({
      day,
      EGP: paidRows.find((r) => r._id.day === day && r._id.currency === "EGP")?.revenue ?? 0,
      USD: paidRows.find((r) => r._id.day === day && r._id.currency === "USD")?.revenue ?? 0,
    })),
  };
};

// The Lab: where cases are stuck and what was earned. Money is per currency.
export const labSummary = async () => {
  const sent = { status: { $nin: ["draft", "cancelled"] } };
  const [byStatus, unassigned, awaitingPrice, awaitingPayment, awaitingApproval, paidRows, perDesigner] = await Promise.all([
    LabCase.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    LabCase.countDocuments({ assignedTo: null, status: { $in: ["submitted", "under_review"] } }),
    LabCase.countDocuments({ approvedTotal: null, status: { $in: ["submitted", "under_review", "assigned"] } }),
    LabCase.countDocuments({ ...sent, paid: false, approvedTotal: { $gt: 0 } }),
    LabCase.countDocuments({ "designApproval.status": "pending" }),
    LabCase.aggregate([
      { $match: { paid: true, paidAt: { $gte: daysAgo(30) } } },
      { $group: { _id: "$currency", amount: { $sum: "$approvedTotal" }, cases: { $sum: 1 } } },
    ]),
    LabCase.aggregate([
      { $match: { assignedTo: { $ne: null }, status: { $in: ["assigned", "in_progress", "quality_check", "design_ready", "revision_requested"] } } },
      { $group: { _id: "$assignedTo", open: { $sum: 1 } } },
      { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "u" } },
      { $unwind: "$u" },
      { $project: { _id: 0, id: "$_id", name: "$u.userName", open: 1 } },
      { $sort: { open: -1 } },
    ]),
  ]);
  const status = Object.fromEntries(byStatus.map((r) => [r._id, r.count]));
  return {
    byStatus: status,
    total: Object.values(status).reduce((a, b) => a + b, 0),
    needsAttention: { unassigned, awaitingPrice, awaitingPayment, awaitingDesignApproval: awaitingApproval },
    paidLast30Days: Object.fromEntries(paidRows.map((r) => [r._id, { amount: r.amount, cases: r.cases }])),
    openCasesPerDesigner: perDesigner,
  };
};

export const recentActivity = async (limit = 10) => {
  const logs = await AuditLog.find().sort({ createdAt: -1, _id: -1 }).limit(limit).populate("actor", "userName");
  return logs.map((l) => ({
    id: String(l._id),
    action: l.action,
    entityType: l.entityType,
    entityId: String(l.entityId),
    actor: { id: String(l.actor?._id ?? l.actor), name: l.actor?.userName ?? null, roles: l.actorRoles },
    createdAt: l.createdAt,
  }));
};

export const fullDashboard = async (days = 30) => {
  const [server, traffic, users, catalog, sales, lab, activity] = await Promise.all([
    serverInfo(),
    trafficSummary(days),
    usersSummary(),
    catalogSummary(),
    salesSummary(),
    labSummary(),
    recentActivity(),
  ]);
  return { generatedAt: new Date(), today: cairoDay(), server, traffic, users, catalog, sales, lab, recentActivity: activity };
};
