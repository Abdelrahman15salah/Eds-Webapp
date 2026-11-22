import { z } from "zod";
import { objectId } from "./user.validators.js";

const title = z.string().trim().min(2).max(150);
const description = z.string().trim().max(2000);

// What the browser is about to upload. Size and type are validated against the whitelist.
const upload = {
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(100),
  size: z.number().int().positive(),
};

export const createMaterialSchema = z.object({
  title,
  description: description.optional(),
  kind: z.enum(["file", "video"]),
  allowDownload: z.boolean().optional(),
  status: z.enum(["draft", "published"]).optional(),
  ...upload,
});

export const updateMaterialSchema = z
  .object({
    title: title.optional(),
    description: description.optional(),
    status: z.enum(["draft", "published"]).optional(),
    allowDownload: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update");

export const reorderMaterialsSchema = z.object({ materialIds: z.array(objectId).min(1).max(500) });

// Replacement upload for a pending/failed material, or a course thumbnail.
export const uploadRequestSchema = z.object(upload);

export const accessQuery = z.object({ inline: z.enum(["true", "false"]).transform((v) => v === "true").optional() });
