import mongoose from "mongoose";

// A file stored in private storage (an instructor's case file or a student's upload).
// "key" never leaves the server; access is always a short-lived signed link.
export const fileEntrySchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    originalName: { type: String, required: true },
    ext: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    status: { type: String, enum: ["pending", "ready"], default: "pending" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const questionSchema = new mongoose.Schema({
  text: { type: String, required: true, trim: true, maxlength: 1000 },
  options: {
    type: [{ type: String, trim: true, maxlength: 500 }],
    validate: [(v) => v.length >= 2 && v.length <= 6, "A question needs 2 to 6 options"],
  },
  correctIndex: { type: Number, required: true, min: 0 },
  explanation: { type: String, trim: true, maxlength: 1000, default: "" },
});

// Work set by an instructor for a module: multiple-choice (graded instantly) or dental case files (graded by hand).
const assignmentSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    module: { type: mongoose.Schema.Types.ObjectId, ref: "Module", required: true },
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 150 },
    description: { type: String, trim: true, maxlength: 5000, default: "" },
    type: { type: String, enum: ["mcq", "file"], required: true },
    status: { type: String, enum: ["draft", "published", "archived"], default: "draft" },
    order: { type: Number, required: true, min: 1 },
    dueAt: Date, // late work is accepted but flagged
    passMark: { type: Number, default: 60, min: 0, max: 100 }, // set by the instructor, out of 100
    maxAttempts: { type: Number, default: 1, min: 1, max: 10 },
    isRequired: { type: Boolean, default: true }, // required assignments decide module completion
    questions: { type: [questionSchema], default: undefined },
    attachments: { type: [fileEntrySchema], default: [] }, // case files for students to download
    publishedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

assignmentSchema.index({ module: 1, order: 1 });
assignmentSchema.index({ course: 1, status: 1 });

export const Assignment = mongoose.model("Assignment", assignmentSchema);
