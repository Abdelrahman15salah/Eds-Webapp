import { config } from "../../config/env.js";
import { fakeProvider } from "./fake.driver.js";
import { paymobProvider } from "./paymob.driver.js";
import { paypalProvider } from "./paypal.driver.js";

// Every way a student can pay. "online" methods go through a provider; "manual" ones are bank-style
// transfers that a SuperAdmin approves after seeing the student's proof.
export const METHODS = {
  card: { label: "Card", kind: "online", group: "online", currencies: ["EGP"] },
  fawry: { label: "Fawry", kind: "online", group: "online", currencies: ["EGP"] },
  paypal: { label: "PayPal", kind: "online", group: "paypal", currencies: ["USD"] },
  instapay: { label: "InstaPay", kind: "manual", currencies: ["EGP"] },
  vodafone_cash: { label: "Vodafone Cash", kind: "manual", currencies: ["EGP"] },
  bank_transfer: { label: "Bank transfer", kind: "manual", currencies: ["EGP", "USD"] },
};
export const MANUAL_METHODS = Object.keys(METHODS).filter((m) => METHODS[m].kind === "manual");

const DRIVERS = { fake: fakeProvider, paymob: paymobProvider, paypal: paypalProvider };

// The provider object that handles an online method, chosen by PAYMENT_ONLINE_DRIVER / PAYMENT_PAYPAL_DRIVER.
export const providerForMethod = (method) => {
  const m = METHODS[method];
  if (!m || m.kind !== "online") return null;
  const name = m.group === "paypal" ? config.payments.paypalDriver : config.payments.onlineDriver;
  const driver = DRIVERS[name];
  if (!driver) throw new Error(`Unknown payment driver "${name}"`);
  return driver;
};

// The provider allowed to send webhooks under /payments/webhook/:provider (only the configured ones).
export const webhookProvider = (name) => {
  const configured = [config.payments.onlineDriver, config.payments.paypalDriver];
  return configured.includes(name) && DRIVERS[name]?.verifyWebhook ? DRIVERS[name] : null;
};

export { fakeProvider };
