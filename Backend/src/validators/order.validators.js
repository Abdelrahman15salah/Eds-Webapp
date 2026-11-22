import { z } from "zod";
import { objectId } from "./user.validators.js";
import { PAYMENT_METHODS } from "../models/Order.model.js";

const cartItem = z
  .object({ courseId: objectId.optional(), moduleId: objectId.optional() })
  .refine((v) => Boolean(v.courseId) !== Boolean(v.moduleId), "Each item needs exactly one of courseId or moduleId");

// POST /orders and POST /orders/quote
export const cartSchema = z.object({ items: z.array(cartItem).min(1).max(50) });

export const payOrderSchema = z.object({
  method: z.enum(PAYMENT_METHODS.filter((m) => m !== "free")),
  reference: z.string().trim().min(1).max(120).optional(),
});

export const listOrdersQuery = z.object({
  status: z.enum(["pending", "paid", "cancelled"]).optional(),
  user: objectId.optional(), // SuperAdmin only
  currency: z.enum(["EGP", "USD"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const discountTiersSchema = z.object({
  tiers: z
    .array(
      z.object({
        minModules: z.number().int().min(2).max(100),
        percent: z.number().int().min(1).max(100),
      }),
    )
    .max(10)
    .refine((a) => new Set(a.map((t) => t.minModules)).size === a.length, "Duplicate minModules"),
});

// SuperAdmin manual grant
export const grantSchema = z
  .object({ userId: objectId, courseId: objectId.optional(), moduleId: objectId.optional() })
  .refine((v) => Boolean(v.courseId) !== Boolean(v.moduleId), "Provide exactly one of courseId or moduleId");

export const listEnrollmentsQuery = z.object({
  userId: objectId.optional(),
  courseId: objectId.optional(),
  status: z.enum(["active", "revoked"]).optional(),
  source: z.enum(["purchase", "grant"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
