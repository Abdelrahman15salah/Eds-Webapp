import mongoose from "mongoose";
import { CURRENCIES, DEFAULT_CURRENCY } from "../utils/currency.js";

const thumbSchema = new mongoose.Schema({ key: String, ext: String, mimeType: String, size: Number }, { _id: false });

// All money is stored as integer piasters (100 = 1 EGP). Never floats.
const courseSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Title is required"],
      trim: true,
      minlength: [3, "Title must be at least 3 characters"],
      maxlength: [120, "Title cannot exceed 120 characters"],
    },
    // URL-friendly unique identifier, e.g. "endodontics-101".
    slug: { type: String, trim: true, lowercase: true, maxlength: 90 },
    description: { type: String, trim: true, maxlength: 5000, default: "" },
    category: { type: String, trim: true, maxlength: 60 },
    // All modules of a course share the course currency.
    currency: { type: String, enum: CURRENCIES, default: DEFAULT_CURRENCY, required: true },
    // Fixed discounted price for enrolling in the whole course (all modules).
    price: {
      type: Number,
      required: [true, "Price is required"],
      min: [0, "Price cannot be negative"],
      validate: { validator: Number.isInteger, message: "Price must be an integer (piasters)" },
    },
    // Optional second price in the other currency (EGP <-> USD), shown to visitors from the other region.
    altPrice: { type: Number, min: 0, default: undefined, validate: { validator: (v) => v == null || Number.isInteger(v), message: "Price must be an integer (minor units)" } },
    // Cover image in private storage. A new upload waits in thumbnailPending until verified.
    thumbnail: { type: thumbSchema, default: undefined },
    thumbnailPending: { type: thumbSchema, default: undefined },
    instructors: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    status: { type: String, enum: ["draft", "published", "archived"], default: "draft" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

courseSchema.index({ status: 1, createdAt: -1 });
courseSchema.index({ category: 1 });
courseSchema.index({ slug: 1 }, { unique: true, sparse: true });

export const Course = mongoose.model("Course", courseSchema);
