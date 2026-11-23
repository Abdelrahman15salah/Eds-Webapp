import { z } from "zod";
import { objectId } from "./user.validators.js";
import { CERT_STATUSES } from "../models/Certificate.model.js";

export const markCompleteSchema = z.object({
  userId: objectId,
  note: z.string().trim().max(500).optional(),
});

export const revokeSchema = z.object({ reason: z.string().trim().min(3).max(500) });

export const issuingSettingSchema = z.object({ mode: z.enum(["auto", "approval"]) });

export const listCertificatesQuery = z.object({
  status: z.enum(CERT_STATUSES).optional(),
  courseId: objectId.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const codeParam = z.string().trim().toUpperCase().regex(/^EDS-[A-Z0-9]{5}-[A-Z0-9]{5}$/, "Invalid certificate code");
