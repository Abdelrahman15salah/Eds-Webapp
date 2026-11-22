import mongoose from "mongoose";

// Small key/value store for SuperAdmin-editable configuration (e.g. discount tiers).
const settingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

export const Setting = mongoose.model("Setting", settingSchema);

// Auto-incrementing counters (used for human-friendly order numbers).
const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } });
export const Counter = mongoose.model("Counter", counterSchema);
