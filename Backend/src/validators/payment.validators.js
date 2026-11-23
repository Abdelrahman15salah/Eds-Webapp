import { z } from "zod";
import { objectId } from "./user.validators.js";
import { PAYMENT_STATUSES } from "../models/Payment.model.js";
import { METHODS, MANUAL_METHODS } from "../services/payments/index.js";

const methodIds = Object.keys(METHODS);

export const checkoutSchema = z.object({ method: z.enum(methodIds) });

export const proofSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(100),
  size: z.number().int().min(1),
});

export const rejectSchema = z.object({ reason: z.string().trim().min(3).max(500) });

export const simulateSchema = z.object({ outcome: z.enum(["paid", "failed"]) });

export const methodsQuery = z.object({ currency: z.enum(["EGP", "USD"]) });

export const listPaymentsQuery = z.object({
  status: z.enum(PAYMENT_STATUSES).optional(),
  method: z.enum(methodIds).optional(),
  orderId: objectId.optional(),
  attention: z.enum(["true"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const manualEntry = z
  .object({
    enabled: z.boolean(),
    account: z.string().trim().max(200).default(""),
    note: z.string().trim().max(500).default(""),
  })
  .refine((v) => !v.enabled || v.account.length > 0, { message: "Give the account or number students should pay to before enabling this method", path: ["account"] });

// Only the manual methods are edited here. Online methods are switched on by server configuration.
export const paymentMethodsSettingSchema = z.object({
  methods: z.object(Object.fromEntries(MANUAL_METHODS.map((m) => [m, manualEntry.optional()]))).strict(),
});
