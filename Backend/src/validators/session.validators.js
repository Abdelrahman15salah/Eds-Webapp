import { z } from "zod";
import { objectId } from "./user.validators.js";

const title = z.string().trim().min(3).max(150);
const description = z.string().trim().max(2000);
// Accepts "2026-12-01T18:00:00+02:00" or "...Z". Stored as UTC.
const startsAt = z.iso.datetime({ offset: true }).transform((s) => new Date(s));
const durationMin = z.number().int().min(15).max(480);
const meetUrl = z
  .string()
  .trim()
  .max(500)
  .url()
  .refine((u) => u.startsWith("https://"), "The meeting link must start with https://");

export const createSessionSchema = z.object({ title, description: description.optional(), startsAt, durationMin, meetUrl });

export const updateSessionSchema = z
  .object({
    title: title.optional(),
    description: description.optional(),
    startsAt: startsAt.optional(),
    durationMin: durationMin.optional(),
    meetUrl: meetUrl.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update");

export const listSessionsQuery = z.object({
  when: z.enum(["upcoming", "past", "all"]).default("upcoming"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const createAnnouncementSchema = z.object({
  title,
  body: z.string().trim().min(1).max(5000),
  moduleId: objectId.optional(),
});

export const updateAnnouncementSchema = z
  .object({ title: title.optional(), body: z.string().trim().min(1).max(5000).optional() })
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update");

export const listAnnouncementsQuery = z.object({
  moduleId: objectId.optional(),
  status: z.enum(["published", "archived"]).default("published"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const listNotificationsQuery = z.object({
  unread: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
