import { config } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";

// PayPal Orders v2 (USD).
//
// WARNING: written from PayPal's documented flow but NEVER run against a real account.
// Before launch: create a PayPal sandbox app, set PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET, run
// `npm run check:payments`, pay a small sandbox order, then repeat once in live mode (PAYPAL_ENV=live).
//
// Flow: we create a PayPal order and send the buyer to PayPal. When the buyer comes back, the frontend calls
// POST /payments/:id/capture and we ask PayPal to take the money. Nothing is charged unless that capture succeeds.

const request = async (path, { method = "POST", body, token, basic } = {}) => {
  const res = await fetch(`${config.payments.paypalBaseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": basic ? "application/x-www-form-urlencoded" : "application/json",
      Authorization: basic ? `Basic ${basic}` : `Bearer ${token}`,
    },
    body: basic ? "grant_type=client_credentials" : body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new AppError(502, "PAYMENT_PROVIDER_ERROR", `PayPal answered ${res.status}`);
  return json;
};

export const paypalAccessToken = async () => {
  const basic = Buffer.from(`${config.payments.paypalClientId}:${config.payments.paypalSecret}`).toString("base64");
  return (await request("/v1/oauth2/token", { basic })).access_token;
};

// Our integer cents <-> PayPal's decimal string.
const toValue = (minor) => (minor / 100).toFixed(2);
const toMinor = (value) => Math.round(Number(value) * 100);

export const paypalProvider = {
  name: "paypal",

  async createCheckout({ payment, order }) {
    const token = await paypalAccessToken();
    const back = `${config.frontendUrl}/payments/return?paymentId=${payment._id}`;
    const created = await request("/v2/checkout/orders", {
      token,
      body: {
        intent: "CAPTURE",
        purchase_units: [{ reference_id: String(payment._id), custom_id: payment.reference, description: `EDS Academy ${order.number}`, amount: { currency_code: payment.currency, value: toValue(payment.amount) } }],
        payment_source: { paypal: { experience_context: { return_url: back, cancel_url: `${back}&cancelled=1`, user_action: "PAY_NOW" } } },
      },
    });
    const link = (created.links || []).find((l) => l.rel === "payer-action" || l.rel === "approve");
    if (!link) throw new AppError(502, "PAYMENT_PROVIDER_ERROR", "PayPal did not return an approval link");
    return { providerRef: created.id, redirectUrl: link.href };
  },

  async capture(payment) {
    const token = await paypalAccessToken();
    const done = await request(`/v2/checkout/orders/${encodeURIComponent(payment.providerRef)}/capture`, { token });
    const cap = done?.purchase_units?.[0]?.payments?.captures?.[0];
    const ok = done.status === "COMPLETED" && cap?.status === "COMPLETED";
    return {
      providerRef: payment.providerRef,
      outcome: ok ? "paid" : "failed",
      amount: cap ? toMinor(cap.amount?.value) : 0,
      currency: cap?.amount?.currency_code ?? payment.currency,
    };
  },
};
