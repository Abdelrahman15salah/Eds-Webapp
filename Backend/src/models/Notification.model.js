import mongoose from "mongoose";

export const NOTIFICATION_TYPES = [
  "session.created",
  "session.rescheduled",
  "session.cancelled",
  "session.reminder",
  "announcement.created",
  "assignment.published",
  "assignment.graded",
  "certificate.issued",
  "certificate.upgraded",
  "payment.confirmed",
  "payment.rejected",
  "payment.review",
  "payment.attention",
  "lab.submitted",
  "lab.price_approved",
  "lab.assigned",
  "lab.status",
  "lab.design_ready",
  "lab.revision_requested",
  "lab.design_approved",
];

// One in-app message for one user, with an optional email copy that is sent in the background.
const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, maxlength: 200 },
    body: { type: String, default: "", maxlength: 2000 },
    link: {
      type: new mongoose.Schema(
        {
          course: mongoose.Schema.Types.ObjectId,
          module: mongoose.Schema.Types.ObjectId,
          session: mongoose.Schema.Types.ObjectId,
          announcement: mongoose.Schema.Types.ObjectId,
          assignment: mongoose.Schema.Types.ObjectId,
          submission: mongoose.Schema.Types.ObjectId,
          certificate: mongoose.Schema.Types.ObjectId,
          order: mongoose.Schema.Types.ObjectId,
          payment: mongoose.Schema.Types.ObjectId,
          labCase: mongoose.Schema.Types.ObjectId,
        },
        { _id: false },
      ),
      default: undefined,
    },
    // Stops the same event reaching the same user twice (retries, double clicks).
    dedupeKey: { type: String, required: true },
    readAt: Date,
    emailStatus: { type: String, enum: ["none", "pending", "sending", "sent", "failed"], default: "none" },
    emailText: { type: String, maxlength: 4000 },
    emailAttempts: { type: Number, default: 0 },
    emailClaimedAt: Date,
    emailSentAt: Date,
  },
  { timestamps: true },
);

notificationSchema.index({ user: 1, dedupeKey: 1 }, { unique: true });
notificationSchema.index({ user: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ emailStatus: 1, createdAt: 1 });

export const Notification = mongoose.model("Notification", notificationSchema);
