import { Job } from "../models/Job.model.js";
import { Session } from "../models/Session.model.js";
import { Module } from "../models/Module.model.js";
import { audienceOfModule, cairoTime, notifyUsers } from "./notification.service.js";

export const REMINDER_HOURS = [24, 1];

const jobKey = (session, hours) => `session:${session._id}:v${session.version}:${hours}h`;

// Creates one job per reminder that is still in the future. Safe to call again (same key = same job).
export const scheduleReminders = async (session, now = new Date()) => {
  for (const hours of REMINDER_HOURS) {
    const runAt = new Date(session.startsAt.getTime() - hours * 3600 * 1000);
    if (runAt <= now) continue; // e.g. a session in 3 hours gets no 24-hour reminder
    await Job.updateOne(
      { key: jobKey(session, hours) },
      { $setOnInsert: { key: jobKey(session, hours), type: "session.reminder", runAt, payload: { session: String(session._id), version: session.version, hours } } },
      { upsert: true },
    );
  }
};

// Called when a session is cancelled or moved: old reminders must not fire.
export const cancelReminders = (sessionId) =>
  Job.updateMany({ "payload.session": String(sessionId), status: { $in: ["pending", "processing"] } }, { $set: { status: "cancelled" } });

// Runs when a reminder job comes due. Returns a short result for the job log.
export const handleReminder = async (job, now = new Date()) => {
  const { session: id, version, hours } = job.payload;
  const session = await Session.findById(id);
  if (!session || session.status !== "scheduled" || session.version !== version) return "skipped (session changed)";
  if (now >= session.startsAt) return "skipped (already started)";
  const mod = await Module.findById(session.module);
  if (!mod) return "skipped (module missing)";
  const users = await audienceOfModule(mod);
  const when = hours === 24 ? "tomorrow" : "in 1 hour";
  const created = await notifyUsers({
    users,
    type: "session.reminder",
    title: `Reminder: "${session.title}" starts ${when}`,
    body: `${cairoTime(session.startsAt)}, ${session.durationMin} minutes.`,
    emailText: `"${session.title}" starts ${when}.\n\nWhen: ${cairoTime(session.startsAt)}\nDuration: ${session.durationMin} minutes\nJoin: ${session.meetUrl}`,
    link: { course: session.course, module: session.module, session: session._id },
    dedupeKey: `session:${session._id}:v${session.version}:remind${hours}`,
  });
  return `notified ${created}`;
};
