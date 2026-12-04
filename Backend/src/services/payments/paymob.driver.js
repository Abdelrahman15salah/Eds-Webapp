import crypto from "node:crypto";
import { config } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";

// Paymob "Accept" (cards and Fawry, EGP).
//
// WARNING: written from Paymob's documented flow but NEVER run against a real account.
// Before launch: create a Paymob test account, set the PAYMOB_* variables, run `npm run check:payments`,
// then pay a small test order and confirm the webhook arrives and marks the order paid.
// Field names below (auth/tokens, ecommerce/orders, acceptance/payment_keys, the HMAC field list)
// must be compared with Paymob's current documentation at that time.

const call = async (path, body) => {
  const res = await fetch(`${config.payments.paymobBaseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new AppError(502, "PAYMENT_PROVIDER_ERROR", `Paymob answered ${res.status}`);
  return json;
};

export const paymobAuthToken = async () => (await call("/api/auth/tokens", { api_key: config.payments.paymobApiKey })).token;

// Order of fields Paymob uses to sign a "transaction processed" callback (concatenated values, sha512).
const HMAC_FIELDS = [
  "amount_cents", "created_at", "currency", "error_occured", "has_parent_transaction", "id", "integration_id",
  "is_3d_secure", "is_auth", "is_capture", "is_refunded", "is_standalone_payment", "is_voided", "order.id", "owner",
  "pending", "source_data.pan", "source_data.sub_type", "source_data.type", "success",
];
const pick = (obj, path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);

export const paymobProvider = {
  name: "paymob",

  async createCheckout({ payment, order, user }) {
    const token = await paymobAuthToken();
    const registered = await call("/api/ecommerce/orders", {
      auth_token: token,
      delivery_needed: false,
      amount_cents: payment.amount,
      currency: payment.currency,
      merchant_order_id: String(payment._id),
      items: [],
    });
    const fawry = payment.method === "fawry";
    const usd = payment.currency === "USD";
    const key = await call("/api/acceptance/payment_keys", {
      auth_token: token,
      amount_cents: payment.amount,
      expiration: config.payments.onlineExpiryMinutes * 60,
      order_id: registered.id,
      currency: payment.currency,
      integration_id: Number(fawry ? config.payments.paymobFawryIntegrationId : usd ? config.payments.paymobCardUsdIntegrationId : config.payments.paymobCardIntegrationId),
      billing_data: {
        first_name: user.userName, last_name: "NA", email: user.email, phone_number: user.phoneNumber || "NA",
        apartment: "NA", floor: "NA", street: "NA", building: "NA", shipping_method: "NA", postal_code: "NA", city: "NA", country: "EG", state: "NA",
      },
    });
    const providerRef = String(registered.id);
    if (!fawry) {
      return { providerRef, redirectUrl: `${config.payments.paymobBaseUrl}/api/acceptance/iframes/${usd ? config.payments.paymobUsdIframeId : config.payments.paymobIframeId}?payment_token=${key.token}` };
    }
    // Fawry: the student pays the returned bill number at a Fawry outlet or in the Fawry app.
    const bill = await call("/api/acceptance/payments/pay", { source: { identifier: "AGGREGATOR", subtype: "AGGREGATOR" }, payment_token: key.token });
    return { providerRef, instructions: { billReference: String(bill?.data?.bill_reference ?? "") } };
  },

  // Paymob posts { type, obj } and puts the signature in the ?hmac= query parameter.
  verifyWebhook(req) {
    const obj = req.body?.obj;
    const given = String(req.query?.hmac || "");
    if (!obj || !given) throw new AppError(401, "INVALID_SIGNATURE", "Webhook signature is missing");
    const text = HMAC_FIELDS.map((f) => String(pick(obj, f) ?? "")).join("");
    const want = crypto.createHmac("sha512", config.payments.paymobHmacSecret).update(text).digest("hex");
    const ok = given.length === want.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want));
    if (!ok) throw new AppError(401, "INVALID_SIGNATURE", "Webhook signature is invalid");

    const done = obj.success === true && !obj.pending && !obj.is_voided && !obj.is_refunded;
    return {
      providerRef: String(obj.order?.id),
      outcome: done ? "paid" : obj.pending ? "pending" : "failed",
      amount: Number(obj.amount_cents),
      currency: String(obj.currency),
    };
  },
};
