import crypto from "node:crypto";
import { config } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";

// Pretend provider for development and tests: no money moves.
// "Paying" means calling POST /payments/:id/simulate, or sending a signed event to /payments/webhook/fake.

const sign = (e) =>
  crypto.createHmac("sha256", config.payments.fakeSecret).update(`${e.providerRef}|${e.outcome}|${e.amount}|${e.currency}`).digest("hex");

export const fakeProvider = {
  name: "fake",

  async createCheckout({ payment }) {
    const providerRef = `fake_${crypto.randomBytes(8).toString("hex")}`;
    const base = config.frontendUrl || "";
    return { providerRef, redirectUrl: `${base}/pay/fake/${providerRef}` };
  },

  // Accepts { providerRef, outcome: "paid" | "failed", amount, currency } with header x-fake-signature.
  verifyWebhook(req) {
    const e = req.body ?? {};
    const given = String(req.get("x-fake-signature") || "");
    const want = sign(e);
    const ok = given.length === want.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want));
    if (!ok) throw new AppError(401, "INVALID_SIGNATURE", "Webhook signature is invalid");
    return { providerRef: String(e.providerRef), outcome: e.outcome, amount: Number(e.amount), currency: e.currency };
  },

  // PayPal-style return step: the fake always says the buyer approved.
  async capture(payment) {
    return { providerRef: payment.providerRef, outcome: "paid", amount: payment.amount, currency: payment.currency };
  },

  // --- test helper ---
  sign,
};
