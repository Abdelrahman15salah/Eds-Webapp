import { z } from "zod";
import { objectId } from "./user.validators.js";

const title = z.string().trim().min(3).max(150);
const description = z.string().trim().max(5000);
const dueAt = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

const question = z
  .object({
    text: z.string().trim().min(1).max(1000),
    options: z.array(z.string().trim().min(1).max(500)).min(2).max(6),
    correctIndex: z.number().int().min(0),
    explanation: z.string().trim().max(1000).optional(),
  })
  .refine((q) => q.correctIndex < q.options.length, "correctIndex must point to one of the options");

const questions = z.array(question).min(1).max(100);

const common = {
  description: description.optional(),
  passMark: z.number().int().min(0).max(100).optional(), // set by the instructor; default 60
  maxAttempts: z.number().int().min(1).max(10).optional(),
  isRequired: z.boolean().optional(),
};

export const createAssignmentSchema = z
  .object({
    title,
    type: z.enum(["mcq", "file"]),
    dueAt: dueAt.optional(),
    questions: questions.optional(),
    status: z.enum(["draft", "published"]).optional(),
    ...common,
  })
  .superRefine((v, ctx) => {
    if (v.type === "mcq" && !v.questions) ctx.addIssue({ code: "custom", path: ["questions"], message: "A multiple-choice assignment needs questions" });
    if (v.type === "file" && v.questions) ctx.addIssue({ code: "custom", path: ["questions"], message: "File assignments have no questions" });
  });

export const updateAssignmentSchema = z
  .object({
    title: title.optional(),
    dueAt: dueAt.nullable().optional(),
    questions: questions.optional(),
    status: z.enum(["draft", "published"]).optional(),
    ...common,
  })
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update");

export const fileRequestSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(100),
  size: z.number().int().positive(),
});

export const attemptSchema = z.object({ answers: z.array(z.number().int().min(-1).max(5)).min(1).max(100) });

export const gradeSchema = z.object({
  score: z.number().min(0).max(100).multipleOf(0.5),
  feedback: z.string().trim().max(3000).optional(),
});

export const listSubmissionsQuery = z.object({
  status: z.enum(["draft", "submitted", "graded"]).optional(),
  userId: objectId.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const progressQuery = z.object({ userId: objectId.optional() });
