import mongoose from "mongoose";
import { CURRENCIES } from "../utils/currency.js";
import { LAB_FILE_CATEGORIES, NOTATIONS } from "../utils/labCatalog.js";

export const LAB_STATUSES = [
  "draft", "submitted", "under_review", "assigned", "in_progress", "quality_check",
  "design_ready", "revision_requested", "completed", "cancelled",
];
export const DELIVERY_STATUSES = ["none", "ready_for_delivery", "out_for_delivery", "delivered"];
export const DESIGN_APPROVAL = ["none", "pending", "approved", "revision_requested"];

// ---- the price list, edited by SuperAdmin ----
const labServiceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 80 },
    usd: { type: Number, required: true, min: 0, validate: Number.isInteger }, // cents
    egp: { type: Number, required: true, min: 0, validate: Number.isInteger }, // piasters
    unit: { type: String, enum: ["unit", "arch"], default: "unit" }, // priced per tooth or per arch
    active: { type: Boolean, default: true },
    order: { type: Number, default: 100 },
  },
  { timestamps: true },
);
export const LabService = mongoose.model("LabService", labServiceSchema);

// ---- a customer's saved delivery address ----
const addressFields = {
  organization: { type: String, trim: true, maxlength: 200, required: true },
  recipient: { type: String, trim: true, maxlength: 200, required: true },
  phone: { type: String, trim: true, maxlength: 30, required: true },
  governorate: { type: String, trim: true, maxlength: 100, required: true },
  city: { type: String, trim: true, maxlength: 100, required: true },
  street: { type: String, trim: true, maxlength: 300, required: true },
  unit: { type: String, trim: true, maxlength: 200, default: "" },
  maps: { type: String, trim: true, maxlength: 500, default: "" },
  instructions: { type: String, trim: true, maxlength: 500, default: "" },
};
export const addressSchema = new mongoose.Schema(addressFields, { _id: false });
const labAddressSchema = new mongoose.Schema({ user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true }, ...addressFields }, { timestamps: true });
export const LabAddress = mongoose.model("LabAddress", labAddressSchema);

// ---- the case ----
const bridgeSchema = new mongoose.Schema(
  {
    connection: { type: String, enum: ["Bridge", "Splinted"], required: true },
    ponticDesign: String,
    notes: { type: String, maxlength: 1000, default: "" },
    roles: { type: [new mongoose.Schema({ tooth: String, role: String }, { _id: false })], default: [] },
  },
  { _id: false },
);

const groupSchema = new mongoose.Schema({
  restoration: { type: String, required: true },
  material: { type: String, required: true },
  teeth: { type: [String], validate: (v) => v.length >= 1 },
  waxupPurpose: { type: String, maxlength: 200, default: "" },
  bridge: { type: bridgeSchema, default: undefined },
});

const lineSchema = new mongoose.Schema(
  { service: String, units: Number, unitPrice: Number, amount: Number, group: Number },
  { _id: false },
);

const fileSchema = new mongoose.Schema(
  {
    category: { type: String, enum: LAB_FILE_CATEGORIES, required: true },
    key: { type: String, required: true }, // never leaves the server
    originalName: { type: String, required: true },
    ext: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    status: { type: String, enum: ["pending", "ready"], default: "pending" },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const eventSchema = new mongoose.Schema({ at: Date, kind: String, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, note: String }, { _id: false });

const labCaseSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true }, // EDS-D-0001
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    patient: { type: String, required: true, trim: true, maxlength: 150 }, // patient name or the doctor's case id
    doctor: { type: String, trim: true, maxlength: 150, default: "" },
    clinic: { type: String, trim: true, maxlength: 150, default: "" },
    currency: { type: String, enum: CURRENCIES, required: true },
    notation: { type: String, enum: NOTATIONS, default: "fdi" },
    groups: { type: [groupSchema], validate: (v) => v.length >= 1 && v.length <= 40 },
    implantLibrary: { type: String, trim: true, maxlength: 200, default: "" },
    scanbody: { type: String, trim: true, maxlength: 200, default: "" },
    occlusion: { type: String, trim: true, maxlength: 200, default: "" },
    contacts: { type: String, trim: true, maxlength: 200, default: "" },
    pinkPorcelain: { type: Boolean, default: false },
    rush: { type: Boolean, default: false },
    instructions: { type: String, trim: true, maxlength: 4000, default: "" },
    requireDesignApproval: { type: Boolean, default: false },
    physicalDelivery: { type: Boolean, default: false },
    status: { type: String, enum: LAB_STATUSES, default: "draft" },

    // Price: the system's estimate, then SuperAdmin's approved amount (nothing is payable before approval).
    lines: { type: [lineSchema], default: [] },
    unpriced: { type: [String], default: [] }, // restoration types with no published price
    subtotal: { type: Number, default: 0 },
    rushPercent: { type: Number, default: 0 },
    rushAmount: { type: Number, default: 0 },
    estimate: { type: Number, default: null }, // null while something is unpriced
    approvedTotal: { type: Number, default: null },
    priceApprovedAt: Date,
    priceApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    paymentTiming: { type: String, enum: ["before_work", "on_delivery"] }, // the rule in force when the price was approved

    paid: { type: Boolean, default: false },
    paidAt: Date,
    paymentMethod: String,
    paymentReference: String,

    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    assignedAt: Date,

    files: { type: [fileSchema], default: [] },

    designApproval: {
      status: { type: String, enum: DESIGN_APPROVAL, default: "none" },
      decidedAt: Date,
    },
    revisions: { type: [new mongoose.Schema({ at: Date, note: { type: String, maxlength: 2000 }, resolvedAt: Date }, { _id: false })], default: [] },

    delivery: {
      status: { type: String, enum: DELIVERY_STATUSES, default: "none" },
      tracking: { type: String, maxlength: 200, default: "" },
      address: { type: addressSchema, default: undefined },
      updatedAt: Date,
    },

    submittedAt: Date,
    completedAt: Date,
    cancelledAt: Date,
    cancelReason: { type: String, maxlength: 500 },
    events: { type: [eventSchema], default: [] },
  },
  { timestamps: true },
);

labCaseSchema.index({ user: 1, createdAt: -1 });
labCaseSchema.index({ status: 1, createdAt: -1 });
labCaseSchema.index({ assignedTo: 1, status: 1 });
labCaseSchema.index({ patient: 1 });

export const LabCase = mongoose.model("LabCase", labCaseSchema);
