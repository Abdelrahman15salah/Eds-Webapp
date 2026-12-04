import mongoose from "mongoose";
import { CURRENCIES, DEFAULT_CURRENCY } from "../utils/currency.js";

const moduleSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    title: {
      type: String,
      required: [true, "Title is required"],
      trim: true,
      minlength: [3, "Title must be at least 3 characters"],
      maxlength: [120, "Title cannot exceed 120 characters"],
    },
    description: { type: String, trim: true, maxlength: 5000, default: "" },
    // Always equals the course currency (set by the server, never by the client).
    currency: { type: String, enum: CURRENCIES, default: DEFAULT_CURRENCY, required: true },
    // Integer minor units (100 = 1 EGP or 1 USD).
    price: {
      type: Number,
      required: [true, "Price is required"],
      min: [0, "Price cannot be negative"],
      validate: { validator: Number.isInteger, message: "Price must be an integer (piasters)" },
    },
    // Optional second price in the other currency (EGP <-> USD), shown to visitors from the other region.
    altPrice: { type: Number, min: 0, default: undefined, validate: { validator: (v) => v == null || Number.isInteger(v), message: "Price must be an integer (minor units)" } },
    // 1-based position inside the course.
    order: { type: Number, required: true, min: 1 },
    // Optional modules are a bonus: they do not affect course completion.
    isRequired: { type: Boolean, default: true },
    instructors: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    status: { type: String, enum: ["draft", "published", "archived"], default: "draft" },
  },
  { timestamps: true },
);

moduleSchema.index({ course: 1, order: 1 });
moduleSchema.index({ instructors: 1 });

export const Module = mongoose.model("Module", moduleSchema);
