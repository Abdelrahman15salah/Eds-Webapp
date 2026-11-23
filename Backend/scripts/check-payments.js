// Usage: npm run check:payments
// Tries to sign in to the configured payment providers. Run it after setting the real keys and before launch.
// It moves no money. It only proves the keys are accepted.
import dotenv from "dotenv";
dotenv.config();
import { config } from "../src/config/env.js";

const step = async (label, fn) => {
  try {
    await fn();
    console.log(`OK    ${label}`);
    return true;
  } catch (e) {
    console.log(`FAIL  ${label}: ${e.message}`);
    return false;
  }
};

const results = [];
const online = config.payments.onlineDriver;
const paypal = config.payments.paypalDriver;
console.log(`Online (card, Fawry) driver: ${online}`);
console.log(`PayPal driver:               ${paypal}\n`);

if (online === "paymob") {
  const { paymobAuthToken } = await import("../src/services/payments/paymob.driver.js");
  results.push(await step("Paymob accepts the API key", async () => {
    config.payments.paymobHmacSecret;
    config.payments.paymobCardIntegrationId;
    config.payments.paymobFawryIntegrationId;
    config.payments.paymobIframeId;
    if (!(await paymobAuthToken())) throw new Error("no token returned");
  }));
} else {
  console.log("SKIP  Paymob (PAYMENT_ONLINE_DRIVER is not paymob)");
}

if (paypal === "paypal") {
  const { paypalAccessToken } = await import("../src/services/payments/paypal.driver.js");
  results.push(await step(`PayPal accepts the client id and secret (${process.env.PAYPAL_ENV === "live" ? "LIVE" : "sandbox"})`, async () => {
    if (!(await paypalAccessToken())) throw new Error("no token returned");
  }));
} else {
  console.log("SKIP  PayPal (PAYMENT_PAYPAL_DRIVER is not paypal)");
}

console.log(`\nThe webhook address to give Paymob is: <your server>/payments/webhook/paymob`);
console.log("After this passes, pay one small real test order end to end and check that the webhook marks it paid.");
if (results.some((r) => !r)) process.exitCode = 1;
