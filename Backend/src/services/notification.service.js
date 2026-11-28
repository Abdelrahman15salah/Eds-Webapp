import { Notification } from "../models/Notification.model.js";
import { User } from "../models/User.model.js";
import { Enrollment } from "../models/Enrollment.model.js";
import { getMailer } from "./mail/index.js";
import { renderEmail as renderBrandedEmail, siteUrl } from "./mail/template.js";

const MAX_EMAIL_ATTEMPTS = 5;
const EMAIL_RETRY_MS = 60 * 1000;
const STUCK_MS = 10 * 60 * 1000;

const cairo = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", dateStyle: "full", timeStyle: "short" });
export const cairoTime = (d) => `${cairo.format(new Date(d))} (Cairo time)`;


// ---- who should hear about something ----

const activeUsers = (ids) => User.find({ _id: { $in: ids }, isActive: true }).select("_id emailNotifications");

// Students who own a module: a single-module enrollment, or the whole course.
export const studentsOfModule = async (mod) => {
  const rows = await Enrollment.find({
    status: "active",
    $or: [{ scope: "module", module: mod._id }, { scope: "course", course: mod.course }],
  }).select("user");
  return [...new Set(rows.map((r) => String(r.user)))];
};

export const studentsOfCourse = async (courseId) => {
  const rows = await Enrollment.find({ status: "active", course: courseId }).select("user");
  return [...new Set(rows.map((r) => String(r.user)))];
};

// Students of the module plus the instructors assigned to it.
export const audienceOfModule = async (mod, { instructors = true } = {}) => {
  const ids = new Set(await studentsOfModule(mod));
  if (instructors) for (const i of mod.instructors ?? []) ids.add(String(i._id ?? i));
  return activeUsers([...ids]);
};

export const audienceOfCourse = async (courseId) => activeUsers(await studentsOfCourse(courseId));

// ---- creating notifications ----

// Idempotent: the same (user, dedupeKey) is stored once, however many times this runs.
// Returns how many notifications were newly created.
export const notifyUsers = async ({ users, type, title, body = "", link, dedupeKey, emailText }) => {
  if (!users.length) return 0;
  const ops = users.map((u) => ({
    updateOne: {
      filter: { user: u._id, dedupeKey },
      update: {
        $setOnInsert: {
          user: u._id,
          dedupeKey,
          type,
          title,
          body,
          link,
          emailStatus: u.emailNotifications === false ? "none" : "pending",
          emailText: emailText ?? body,
        },
      },
      upsert: true,
    },
  }));
  const res = await Notification.bulkWrite(ops, { ordered: false });
  return res.upsertedCount;
};

// ---- email delivery (runs in the background tick) ----

const renderEmail = (n) => {
  const open = siteUrl("/app/notifications");
  return renderBrandedEmail({
    subject: n.title,
    preheader: String(n.body ?? "").slice(0, 110),
    eyebrow: "Notification",
    heading: n.title,
    paragraphs: String(n.emailText || n.body || "").split(/\n{2,}/),
    ...(open ? { button: { label: "Open Exotic Dental Solutions", url: open } } : {}),
    unsubscribe: true,
  });
};

export const renderNotificationEmail = renderEmail; // for the email preview script

// Sends pending emails one by one. A failure is retried a few times, then marked failed.
export const sendPendingEmails = async ({ limit = 50, now = new Date() } = {}) => {
  await Notification.updateMany(
    { emailStatus: "sending", emailClaimedAt: { $lt: new Date(now.getTime() - STUCK_MS) } },
    { $set: { emailStatus: "pending" } },
  );
  let sent = 0;
  for (let i = 0; i < limit; i++) {
    const n = await Notification.findOneAndUpdate(
      {
        emailStatus: "pending",
        emailAttempts: { $lt: MAX_EMAIL_ATTEMPTS },
        $or: [{ emailClaimedAt: null }, { emailClaimedAt: { $lte: new Date(now.getTime() - EMAIL_RETRY_MS) } }],
      },
      { $set: { emailStatus: "sending", emailClaimedAt: now }, $inc: { emailAttempts: 1 } },
      { sort: { createdAt: 1 }, returnDocument: "after" },
    );
    if (!n) break;
    const user = await User.findById(n.user).select("email isActive emailNotifications");
    if (!user || !user.isActive || user.emailNotifications === false) {
      await Notification.updateOne({ _id: n._id }, { $set: { emailStatus: "none" } });
      continue;
    }
    try {
      await getMailer().send({ to: user.email, ...renderEmail(n) });
      await Notification.updateOne({ _id: n._id }, { $set: { emailStatus: "sent", emailSentAt: new Date() } });
      sent += 1;
    } catch {
      await Notification.updateOne(
        { _id: n._id },
        { $set: { emailStatus: n.emailAttempts >= MAX_EMAIL_ATTEMPTS ? "failed" : "pending" } },
      );
    }
  }
  return sent;
};

export const publicNotification = (n) => ({
  id: String(n._id),
  type: n.type,
  title: n.title,
  body: n.body,
  link: {
    courseId: n.link?.course ? String(n.link.course) : null,
    moduleId: n.link?.module ? String(n.link.module) : null,
    sessionId: n.link?.session ? String(n.link.session) : null,
    announcementId: n.link?.announcement ? String(n.link.announcement) : null,
    assignmentId: n.link?.assignment ? String(n.link.assignment) : null,
    submissionId: n.link?.submission ? String(n.link.submission) : null,
    certificateId: n.link?.certificate ? String(n.link.certificate) : null,
    orderId: n.link?.order ? String(n.link.order) : null,
    paymentId: n.link?.payment ? String(n.link.payment) : null,
    labCaseId: n.link?.labCase ? String(n.link.labCase) : null,
  },
  read: Boolean(n.readAt),
  readAt: n.readAt ?? null,
  createdAt: n.createdAt,
});
