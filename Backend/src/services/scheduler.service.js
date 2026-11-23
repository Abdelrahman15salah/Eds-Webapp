import { config } from "../config/env.js";
import { Job } from "../models/Job.model.js";
import { sendPendingEmails } from "./notification.service.js";
import { expireStalePayments } from "./payment.service.js";
import { handleReminder } from "./reminder.service.js";

const HANDLERS = { "session.reminder": handleReminder };
const LOCK_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;

// Claims and runs every job that is due, one at a time. Safe to run from several processes.
export const runDueJobs = async ({ now = new Date(), limit = 100 } = {}) => {
  // A job whose runner died (server restart) becomes claimable again.
  await Job.updateMany({ status: "processing", lockedUntil: { $lt: now } }, { $set: { status: "pending" } });
  let ran = 0;
  for (let i = 0; i < limit; i++) {
    const job = await Job.findOneAndUpdate(
      { status: "pending", runAt: { $lte: now } },
      { $set: { status: "processing", lockedUntil: new Date(now.getTime() + LOCK_MS) }, $inc: { attempts: 1 } },
      { sort: { runAt: 1 }, returnDocument: "after" },
    );
    if (!job) break;
    ran += 1;
    try {
      const note = await HANDLERS[job.type](job, now);
      await Job.updateOne({ _id: job._id, status: "processing" }, { $set: { status: "done", doneAt: new Date(), lastError: note } });
    } catch (e) {
      const giveUp = job.attempts >= MAX_ATTEMPTS;
      await Job.updateOne(
        { _id: job._id, status: "processing" },
        { $set: { status: giveUp ? "failed" : "pending", lastError: String(e.message).slice(0, 300), runAt: new Date(now.getTime() + job.attempts * 60 * 1000) } },
      );
    }
  }
  return ran;
};

// One round of background work.
export const tick = async (now = new Date()) => {
  const jobs = await runDueJobs({ now });
  const emails = await sendPendingEmails({ now });
  const expired = await expireStalePayments(now);
  return { jobs, emails, expired };
};

let timer;
let running = false;

// Starts the in-process loop (called from index.js, never from tests).
export const startScheduler = () => {
  if (!config.scheduler.enabled || timer) return false;
  timer = setInterval(async () => {
    if (running) return; // never overlap two rounds
    running = true;
    try {
      await tick();
    } catch (e) {
      console.error("scheduler tick failed:", e.message);
    } finally {
      running = false;
    }
  }, config.scheduler.intervalMs);
  timer.unref();
  return true;
};

export const stopScheduler = () => {
  clearInterval(timer);
  timer = undefined;
};
