import mongoose from "mongoose";
import { CURRENCIES } from "../utils/currency.js";

export const PAYMENT_STATUSES = ["created", "awaiting_proof", "under_review", "succeeded", "rejected", "failed", "cancelled", "expired"];
// Statuses in which the payment can still become paid.
export const OPEN_STATUSES = ["created", "awaiting_proof", "under_review"];

const proofSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    originalName: { type: String, required: true },
    ext: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    status: { type: String, enum: ["pending", "ready"], default: "pending" },
  },
  { _id: false },
);

// "type" is a field here, so it must be declared as { type: String } or Mongoose reads it as the schema type.
const eventSchema = new mongoose.Schema({ at: Date, type: { type: String }, note: String }, { _id: false });

// One attempt to pay one order. An order can have several (a failed card, then a bank transfer).
const paymentSchema = new mongoose.Schema(
  {
    // Exactly one of order (a course purchase) or labCase (a Lab design case).
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
    labCase: { type: mongoose.Schema.Types.ObjectId, ref: "LabCase" },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    method: { type: String, enum: ["card", "fawry", "paypal", "instapay", "vodafone_cash", "bank_transfer"], required: true },
    provider: { type: String, enum: ["fake", "paymob", "paypal", "manual"], required: true },
    // Always copied from the order on the server. Never taken from the browser.
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, enum: CURRENCIES, required: true },
    status: { type: String, enum: PAYMENT_STATUSES, required: true },
    reference: { type: String, required: true, unique: true }, // PAY-XXXXXX, shown to the student and written in the transfer note
    providerRef: String, // the provider's own id for this payment
    redirectUrl: String,
    instructions: { type: new mongoose.Schema({ account: String, note: String, billReference: String }, { _id: false }), default: undefined },
    expiresAt: Date,
    proof: { type: proofSchema, default: undefined },
    paidAt: Date,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    rejectReason: { type: String, maxlength: 500 },
    failureReason: { type: String, maxlength: 200 },
    // Money arrived but the order could not take it (cancelled or already paid). A SuperAdmin must act.
    attention: { type: new mongoose.Schema({ code: String, note: String, at: Date }, { _id: false }), default: undefined },
    events: { type: [eventSchema], default: [] },
  },
  { timestamps: true },
);

paymentSchema.index({ order: 1, createdAt: -1 });
paymentSchema.index({ labCase: 1, createdAt: -1 });
paymentSchema.pre("validate", function () {
  if (Boolean(this.order) === Boolean(this.labCase)) this.invalidate("order", "A payment is for exactly one order or one lab case");
});
paymentSchema.index({ user: 1, createdAt: -1 });
paymentSchema.index({ status: 1, createdAt: -1 });
paymentSchema.index({ provider: 1, providerRef: 1 }, { unique: true, partialFilterExpression: { providerRef: { $type: "string" } } });
paymentSchema.index({ status: 1, expiresAt: 1 });
paymentSchema.index({ "attention.code": 1 }, { sparse: true });

export const Payment = mongoose.model("Payment", paymentSchema);
