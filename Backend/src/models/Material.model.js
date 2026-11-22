import mongoose from "mongoose";

const fileSchema = new mongoose.Schema(
  { key: String, originalName: String, ext: String, mimeType: String, size: Number },
  { _id: false },
);

const videoSchema = new mongoose.Schema(
  {
    provider: String,
    videoId: String,
    status: { type: String, enum: ["pending", "processing", "ready", "failed"], default: "pending" },
    durationSec: { type: Number, default: 0 },
    size: { type: Number, default: 0 },
  },
  { _id: false },
);

// Page-image conversion of a protected PDF (see services/pdfView.service.js).
const viewSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ["none", "processing", "ready", "failed"], default: "none" },
    pageCount: { type: Number, default: 0 },
    startedAt: Date,
    error: String,
  },
  { _id: false },
);

// A learning resource inside a module: a document/image stored in R2, or a video hosted on Bunny.
// The storage key is never sent to clients; access always goes through short-lived signed URLs.
const materialSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    module: { type: mongoose.Schema.Types.ObjectId, ref: "Module", required: true },
    title: { type: String, required: true, trim: true, minlength: 2, maxlength: 150 },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    kind: { type: String, enum: ["document", "image", "video"], required: true },
    status: { type: String, enum: ["draft", "published", "archived"], default: "draft" },
    order: { type: Number, required: true, min: 1 },
    // pending: waiting for the browser upload; ready: verified; failed: rejected or broken upload
    uploadStatus: { type: String, enum: ["pending", "ready", "failed"], default: "pending" },
    // Students may only VIEW protected materials. Set true to let them download the original file.
    allowDownload: { type: Boolean, default: false },
    file: fileSchema,
    view: viewSchema,
    video: videoSchema,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

materialSchema.index({ module: 1, order: 1 });
materialSchema.index({ module: 1, status: 1 });
materialSchema.index({ course: 1 });

export const Material = mongoose.model("Material", materialSchema);
