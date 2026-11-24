import mongoose from "mongoose";
import { fileEntrySchema } from "./Assignment.model.js";

// One student attempt at one assignment.
const submissionSchema = new mongoose.Schema(
  {
    assignment: { type: mongoose.Schema.Types.ObjectId, ref: "Assignment", required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    module: { type: mongoose.Schema.Types.ObjectId, ref: "Module", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ["mcq", "file"], required: true },
    attemptNo: { type: Number, required: true, min: 1 },
    // draft: files being added; submitted: waiting for the instructor; graded: has a score
    status: { type: String, enum: ["draft", "submitted", "graded"], default: "draft" },
    files: { type: [fileEntrySchema], default: [] }, // dental work
    answers: { type: [Number], default: undefined }, // MCQ: chosen option per question (-1 = unanswered)
    score: { type: Number, min: 0, max: 100 },
    passed: Boolean,
    feedback: { type: String, trim: true, maxlength: 3000 },
    late: { type: Boolean, default: false },
    submittedAt: Date,
    gradedAt: Date,
    gradedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, // empty for automatic MCQ grading
  },
  { timestamps: true },
);

submissionSchema.index({ assignment: 1, user: 1, attemptNo: 1 }, { unique: true });
submissionSchema.index({ assignment: 1, status: 1, submittedAt: 1 });
submissionSchema.index({ user: 1, module: 1 });
submissionSchema.index({ type: 1, status: 1, module: 1, submittedAt: 1 }); // the grading queue

export const Submission = mongoose.model("Submission", submissionSchema);
