import mongoose from "mongoose";
import { CURRENCIES } from "../utils/currency.js";

export const PAYMENT_METHODS = ["cash", "bank_transfer", "instapay", "vodafone_cash", "fawry", "paypal", "card", "other", "free"];

const money = { type: Number, required: true, min: 0, validate: { validator: Number.isInteger, message: "Must be an integer" } };

// Snapshot of what was bought and at what price, so later price edits never change old orders.
const itemSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["course", "module"], required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    module: { type: mongoose.Schema.Types.ObjectId, ref: "Module" },
    title: { type: String, required: true },
    courseTitle: { type: String, required: true },
    unitPrice: money, // list price at order time
    discount: money, // multi-module discount on this line
    credit: money, // upgrade credit (previously paid modules of the same course)
    amount: money, // what the student pays for this line
  },
  { _id: false },
);

const orderSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true }, // ORD-000001
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    currency: { type: String, enum: CURRENCIES, required: true },
    items: { type: [itemSchema], validate: (v) => v.length >= 1 },
    subtotal: money,
    discountPercent: { type: Number, default: 0, min: 0, max: 100 },
    discountTotal: money,
    creditTotal: money,
    total: money,
    status: { type: String, enum: ["pending", "paid", "cancelled"], default: "pending" },
    paidAt: Date,
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, // null = system (free orders)
    paymentMethod: { type: String, enum: PAYMENT_METHODS },
    paymentReference: { type: String, trim: true, maxlength: 120 },
    fulfilledAt: Date, // set once enrollments have been created
    cancelledAt: Date,
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ "items.course": 1 });
orderSchema.index({ "items.module": 1 });
orderSchema.index({ status: 1, paidAt: -1 });

export const Order = mongoose.model("Order", orderSchema);
