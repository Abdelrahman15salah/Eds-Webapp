import { z } from "zod";
import { objectId } from "./user.validators.js";
import { LAB_STATUSES } from "../models/LabCase.model.js";
import {
  BRIDGE_CONNECTIONS, BRIDGE_ROLES, LAB_FILE_CATEGORIES, MATERIALS, NOTATIONS, PONTIC_DESIGNS, RESTORATIONS, TEETH,
} from "../utils/labCatalog.js";

const text = (max) => z.string().trim().max(max);
const toothId = z.enum(TEETH.map((t) => t.id));

const bridge = z.object({
  connection: z.enum(BRIDGE_CONNECTIONS),
  ponticDesign: z.enum(PONTIC_DESIGNS).optional(),
  notes: text(1000).optional(),
  roles: z.array(z.object({ tooth: toothId, role: z.enum(BRIDGE_ROLES) })).max(32),
});

const group = z.object({
  restoration: z.enum(Object.keys(RESTORATIONS)),
  material: z.enum(MATERIALS),
  teeth: z.array(toothId).min(1).max(32),
  waxupPurpose: text(200).optional(),
  bridge: bridge.optional(),
});

const caseFields = {
  currency: z.enum(["EGP", "USD"]).optional(), // ignored: the server decides from the visitor's country
  patient: z.string().trim().min(1, "Patient or case ID is required").max(150),
  doctor: text(150).optional(),
  clinic: text(150).optional(),
  notation: z.enum(NOTATIONS).optional(),
  groups: z.array(group).min(1).max(40),
  implantLibrary: text(200).optional(),
  scanbody: text(200).optional(),
  occlusion: text(200).optional(),
  contacts: text(200).optional(),
  pinkPorcelain: z.boolean().optional(),
  rush: z.boolean().optional(),
  instructions: text(4000).optional(),
  requireDesignApproval: z.boolean().optional(),
  physicalDelivery: z.boolean().optional(),
};

export const createCaseSchema = z.object(caseFields);
export const updateCaseSchema = z.object(caseFields).partial().refine((v) => Object.keys(v).length > 0, "Send at least one field to change");
export const quoteSchema = z.object({ currency: caseFields.currency, groups: caseFields.groups, pinkPorcelain: caseFields.pinkPorcelain, rush: caseFields.rush });

export const fileRequestSchema = z.object({
  category: z.enum(LAB_FILE_CATEGORIES),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(100),
  size: z.number().int().min(1),
});

export const priceSchema = z.object({ amount: z.number().int().min(0).max(1_000_000_000).optional() });
export const assignSchema = z.object({ userId: objectId });
export const statusSchema = z.object({
  status: z.enum(["under_review", "in_progress", "quality_check", "design_ready", "completed"]),
  note: text(500).optional(),
});
export const cancelSchema = z.object({ reason: text(500).optional() });
export const revisionSchema = z.object({ note: z.string().trim().min(3).max(2000) });
export const deliverySchema = z.object({ status: z.enum(["ready_for_delivery", "out_for_delivery", "delivered"]), tracking: text(200).optional() });
export const markPaidSchema = z.object({
  method: z.enum(["cash", "bank_transfer", "instapay", "vodafone_cash", "other"]),
  reference: z.string().trim().min(1).max(120).optional(),
});

export const addressSchema = z.object({
  organization: z.string().trim().min(1).max(200),
  recipient: z.string().trim().min(1).max(200),
  phone: z.string().trim().regex(/^[+0-9 ()-]{7,25}$/, "Enter a valid phone number"),
  governorate: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).max(100),
  street: z.string().trim().min(1).max(300),
  unit: text(200).optional(),
  maps: z.string().trim().max(500).regex(/^$|^https:\/\/(www\.)?(google\.[^/]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)(\/|\?|$)/i, "Use a Google Maps link starting with https://").optional(),
  instructions: text(500).optional(),
});

export const labSettingsSchema = z.object({
  rushPercent: z.number().int().min(0).max(100),
  paymentTiming: z.enum(["before_work", "on_delivery"]),
});

export const serviceCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  usd: z.number().int().min(0),
  egp: z.number().int().min(0),
  unit: z.enum(["unit", "arch"]).default("unit"),
  active: z.boolean().optional(),
  order: z.number().int().min(1).max(1000).optional(),
});
// Written out (not .partial() of the create schema) so the create default for "unit" can never overwrite a service by accident.
export const serviceUpdateSchema = z
  .object({ usd: z.number().int().min(0), egp: z.number().int().min(0), unit: z.enum(["unit", "arch"]), active: z.boolean(), order: z.number().int().min(1).max(1000) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Send at least one field to change");

export const listCasesQuery = z.object({
  scope: z.enum(["mine", "all"]).default("mine"),
  status: z.enum(LAB_STATUSES).optional(),
  assignedTo: objectId.optional(),
  customer: objectId.optional(),
  search: z.string().trim().max(100).optional(),
  attention: z.enum(["unassigned", "awaiting_price", "awaiting_payment", "awaiting_design_approval"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
