import mongoose from "mongoose";

export const TIERS = ["bronze", "silver", "gold", "platinum"];
export const CERT_STATUSES = ["pending", "issued", "revoked"];

// One certificate per student per course. The tier can rise as more modules are completed.
const certificateSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true }, // public verification code
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    tier: { type: String, enum: TIERS, required: true },
    modulesCompleted: { type: Number, required: true },
    modulesTotal: { type: Number, required: true },
    // Printed on the PDF; kept as written at issue time so later renames do not change it.
    studentName: { type: String, required: true },
    courseTitle: { type: String, required: true },
    // pending = qualified, waiting for SuperAdmin approval (only when approval mode is on)
    status: { type: String, enum: CERT_STATUSES, required: true },
    issuedAt: Date,
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    revokedAt: Date,
    revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    revokedReason: { type: String, maxlength: 500 },
  },
  { timestamps: true },
);

certificateSchema.index({ user: 1, course: 1 }, { unique: true });
certificateSchema.index({ status: 1, createdAt: -1 });

export const Certificate = mongoose.model("Certificate", certificateSchema);

// An instructor's confirmation that a student finished a module (used when it has no required assignments).
const completionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    module: { type: mongoose.Schema.Types.ObjectId, ref: "Module", required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    markedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    note: { type: String, maxlength: 500 },
  },
  { timestamps: true },
);

completionSchema.index({ user: 1, module: 1 }, { unique: true });
completionSchema.index({ module: 1, createdAt: -1 });

export const ModuleCompletion = mongoose.model("ModuleCompletion", completionSchema);
