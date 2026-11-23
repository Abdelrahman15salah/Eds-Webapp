import mongoose from "mongoose";

// A task that must run at a specific time (e.g. "remind students 1 hour before a session").
// Stored in MongoDB so it survives restarts; the scheduler claims due jobs one at a time.
const jobSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true }, // same key = same job, never duplicated
    type: { type: String, enum: ["session.reminder"], required: true },
    runAt: { type: Date, required: true },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ["pending", "processing", "done", "failed", "cancelled"], default: "pending" },
    attempts: { type: Number, default: 0 },
    lockedUntil: Date,
    lastError: String,
    doneAt: Date,
  },
  { timestamps: true },
);

jobSchema.index({ status: 1, runAt: 1 });
jobSchema.index({ "payload.session": 1 });

export const Job = mongoose.model("Job", jobSchema);
