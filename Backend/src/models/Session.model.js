import mongoose from "mongoose";

// A live class for one module. The Google Meet (or other https) link is entered by hand.
// startsAt is stored in UTC; screens and emails show it in Africa/Cairo.
const sessionSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    module: { type: mongoose.Schema.Types.ObjectId, ref: "Module", required: true },
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 150 },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    startsAt: { type: Date, required: true },
    durationMin: { type: Number, required: true, min: 15, max: 480 },
    meetUrl: { type: String, required: true, trim: true, maxlength: 500 },
    status: { type: String, enum: ["scheduled", "cancelled"], default: "scheduled" },
    cancelledAt: Date,
    // Bumped when the time changes, so reminders and notices of an old time are never reused.
    version: { type: Number, default: 1 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

sessionSchema.index({ module: 1, startsAt: 1 });
sessionSchema.index({ course: 1, startsAt: 1 });
sessionSchema.index({ startsAt: 1, status: 1 });

export const Session = mongoose.model("Session", sessionSchema);
