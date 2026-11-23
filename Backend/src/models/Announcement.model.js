import mongoose from "mongoose";

// A message to the students of a course (or of one module when "module" is set).
const announcementSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    module: { type: mongoose.Schema.Types.ObjectId, ref: "Module" },
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 150 },
    body: { type: String, required: true, trim: true, minlength: 1, maxlength: 5000 },
    status: { type: String, enum: ["published", "archived"], default: "published" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

announcementSchema.index({ course: 1, createdAt: -1 });
announcementSchema.index({ module: 1, createdAt: -1 });

export const Announcement = mongoose.model("Announcement", announcementSchema);
