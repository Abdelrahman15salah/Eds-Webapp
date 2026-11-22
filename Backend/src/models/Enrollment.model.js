import mongoose from "mongoose";
import { CURRENCIES } from "../utils/currency.js";

// A student's access to one module, or to a whole course (including modules added later).
const enrollmentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    module: { type: mongoose.Schema.Types.ObjectId, ref: "Module" }, // only for scope "module"
    scope: { type: String, enum: ["course", "module"], required: true },
    scopeKey: { type: String, required: true }, // "course:<id>" or "module:<id>"
    source: { type: String, enum: ["purchase", "grant"], required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
    currency: { type: String, enum: CURRENCIES },
    // Amount actually paid for this enrollment; used as upgrade credit. 0 for grants.
    paidAmount: { type: Number, default: 0, min: 0 },
    grantedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    status: { type: String, enum: ["active", "revoked"], default: "active" },
    revokedAt: Date,
    revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

// One active enrollment per user per scope; revoked ones may be re-granted.
enrollmentSchema.index({ user: 1, scopeKey: 1 }, { unique: true, partialFilterExpression: { status: "active" } });
enrollmentSchema.index({ course: 1, status: 1 });
enrollmentSchema.index({ user: 1, status: 1, createdAt: -1 });

export const scopeKeyFor = (type, id) => `${type}:${id}`;

export const Enrollment = mongoose.model("Enrollment", enrollmentSchema);
