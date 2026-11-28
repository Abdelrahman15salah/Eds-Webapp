import { Session } from "../models/Session.model.js";
import { Module } from "../models/Module.model.js";
import { Enrollment } from "../models/Enrollment.model.js";
import { AppError, badRequest, conflict } from "../utils/AppError.js";
import { hasRole } from "../utils/roles.js";
import { objectId } from "../validators/user.validators.js";
import { listSessionsQuery } from "../validators/session.validators.js";
import { loadModuleFor } from "../services/catalog.service.js";
import { assertManage, assertView, materialRights } from "../services/material.service.js";
import { auditChange, recordAudit, snapshot } from "../services/audit.service.js";
import { audienceOfModule, cairoTime, notifyUsers } from "../services/notification.service.js";
import { cancelReminders, scheduleReminders } from "../services/reminder.service.js";

const AUDIT_FIELDS = ["title", "startsAt", "durationMin", "meetUrl", "status"];
const MIN_LEAD_MS = 60 * 1000;

export const publicSession = (s) => ({
  id: String(s._id),
  courseId: String(s.course),
  moduleId: String(s.module),
  title: s.title,
  description: s.description,
  startsAt: s.startsAt,
  endsAt: new Date(s.startsAt.getTime() + s.durationMin * 60 * 1000),
  durationMin: s.durationMin,
  meetUrl: s.meetUrl,
  status: s.status,
  cancelledAt: s.cancelledAt ?? null,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

const link = (s) => ({ course: s.course, module: s.module, session: s._id });
const detailsText = (s) => `When: ${cairoTime(s.startsAt)}\nDuration: ${s.durationMin} minutes\nJoin: ${s.meetUrl}`;

// Immediate notice to everyone in the module (students and assigned instructors).
const announce = async (session, mod, kind, dedupeKey) => {
  const users = await audienceOfModule(mod);
  const titles = {
    created: `New live session: ${session.title}`,
    rescheduled: `Session updated: ${session.title}`,
    cancelled: `Session cancelled: ${session.title}`,
  };
  const bodies = {
    created: `${cairoTime(session.startsAt)}, ${session.durationMin} minutes.`,
    rescheduled: `Now ${cairoTime(session.startsAt)}, ${session.durationMin} minutes.`,
    cancelled: `The session planned for ${cairoTime(session.startsAt)} was cancelled.`,
  };
  await notifyUsers({
    users,
    type: `session.${kind}`,
    title: titles[kind],
    body: bodies[kind],
    emailText: kind === "cancelled" ? bodies[kind] : `${titles[kind]}\n\n${detailsText(session)}`,
    link: link(session),
    dedupeKey,
  });
};

const load = async (user, id) => {
  const session = await Session.findById(objectId.parse(id));
  if (!session) throw new AppError(404, "SESSION_NOT_FOUND", "Session not found");
  const mod = await loadModuleFor(user, session.module); // hides unpublished modules from students
  return { session, mod, rights: await materialRights(user, mod) };
};

export const createSession = async (req, res) => {
  const mod = await loadModuleFor(req.user, objectId.parse(req.params.id));
  assertManage(await materialRights(req.user, mod));
  const { title, description, startsAt, durationMin, meetUrl } = req.body;
  if (startsAt.getTime() < Date.now() + MIN_LEAD_MS) throw badRequest("The session must start in the future", "SESSION_IN_PAST");

  const session = await Session.create({ course: mod.course, module: mod._id, title, description, startsAt, durationMin, meetUrl, createdBy: req.user._id });
  await scheduleReminders(session);
  await announce(session, mod, "created", `session:${session._id}:v1:created`);
  await recordAudit(req, {
    action: "session.create",
    entityType: "session",
    entityId: session._id,
    changes: Object.entries(snapshot(session, AUDIT_FIELDS)).map(([field, to]) => ({ field, from: null, to })),
    meta: { module: String(mod._id) },
  });
  res.status(201).json({ success: true, data: { session: publicSession(session) } });
};

export const listModuleSessions = async (req, res) => {
  const mod = await loadModuleFor(req.user, objectId.parse(req.params.id));
  assertView(await materialRights(req.user, mod));
  const { when, limit } = listSessionsQuery.parse(req.query);
  const now = new Date();
  const filter = { module: mod._id };
  if (when === "upcoming") filter.startsAt = { $gte: now };
  if (when === "past") filter.startsAt = { $lt: now };
  const sessions = await Session.find(filter).sort({ startsAt: when === "past" ? -1 : 1 }).limit(limit);
  res.json({ success: true, data: { sessions: sessions.map(publicSession) } });
};

// "My calendar": every session the signed-in user can attend or run.
export const mySessions = async (req, res) => {
  const { when, limit } = listSessionsQuery.parse(req.query);
  const user = req.user;
  const moduleIds = new Set();
  const courseIds = new Set();

  if (hasRole(user, "SuperAdmin")) {
    courseIds.add(null); // marker: everything
  } else {
    if (hasRole(user, "Instructor")) {
      for (const m of await Module.find({ instructors: user._id }).select("_id")) moduleIds.add(String(m._id));
    }
    if (hasRole(user, "Student")) {
      for (const e of await Enrollment.find({ user: user._id, status: "active" }).select("scope course module")) {
        if (e.scope === "course") courseIds.add(String(e.course));
        else moduleIds.add(String(e.module));
      }
    }
  }
  const now = new Date();
  const filter = courseIds.has(null) ? {} : { $or: [{ module: { $in: [...moduleIds] } }, { course: { $in: [...courseIds] } }] };
  if (when === "upcoming") filter.startsAt = { $gte: now };
  if (when === "past") filter.startsAt = { $lt: now };
  const students = !hasRole(user, "SuperAdmin") && !hasRole(user, "Instructor");
  // The sessions and the list of published modules do not depend on each other, so they are fetched together.
  const [sessions, published] = await Promise.all([
    Session.find(filter).sort({ startsAt: when === "past" ? -1 : 1 }).limit(limit),
    // Students only see sessions of published modules.
    students ? Module.find({ status: "published", $or: [{ _id: { $in: [...moduleIds] } }, { course: { $in: [...courseIds] } }] }).select("_id") : null,
  ]);
  const ok = published ? new Set(published.map((m) => String(m._id))) : null;
  const visible = ok ? sessions.filter((x) => ok.has(String(x.module))) : sessions;
  res.json({ success: true, data: { sessions: visible.map(publicSession) } });
};

export const getSession = async (req, res) => {
  const { session, rights } = await load(req.user, req.params.id);
  assertView(rights);
  res.json({ success: true, data: { session: publicSession(session) } });
};

export const updateSession = async (req, res) => {
  const { session, mod, rights } = await load(req.user, req.params.id);
  assertManage(rights);
  if (session.status === "cancelled") throw conflict("A cancelled session cannot be edited", "SESSION_CANCELLED");
  const { startsAt, durationMin, meetUrl } = req.body;
  if (startsAt && startsAt.getTime() < Date.now() + MIN_LEAD_MS) throw badRequest("The session must start in the future", "SESSION_IN_PAST");

  const before = snapshot(session, AUDIT_FIELDS);
  const timeMoved = startsAt && startsAt.getTime() !== session.startsAt.getTime();
  const detailsChanged = timeMoved || (durationMin !== undefined && durationMin !== session.durationMin) || (meetUrl !== undefined && meetUrl !== session.meetUrl);
  Object.assign(session, req.body);
  if (timeMoved) session.version += 1;
  await session.save();

  if (timeMoved) {
    await cancelReminders(session._id); // reminders of the old time must never fire
    await scheduleReminders(session);
  }
  if (detailsChanged) await announce(session, mod, "rescheduled", `session:${session._id}:v${session.version}:changed:${Date.now()}`);
  await auditChange(req, { action: "session.update", entityType: "session", doc: session, before, fields: AUDIT_FIELDS });
  res.json({ success: true, data: { session: publicSession(session) } });
};

export const cancelSession = async (req, res) => {
  const { session, mod, rights } = await load(req.user, req.params.id);
  assertManage(rights);
  if (session.status === "cancelled") throw conflict("Session is already cancelled", "ALREADY_CANCELLED");
  const before = snapshot(session, AUDIT_FIELDS);
  session.status = "cancelled";
  session.cancelledAt = new Date();
  await session.save();
  await cancelReminders(session._id);
  await announce(session, mod, "cancelled", `session:${session._id}:v${session.version}:cancelled`);
  await auditChange(req, { action: "session.cancel", entityType: "session", doc: session, before, fields: AUDIT_FIELDS });
  res.json({ success: true, data: { session: publicSession(session) } });
};
