# Payments

Students pay for an order (the cart you already have). The order stays `pending` until a payment succeeds. Then it becomes `paid` and the courses open, exactly as when a SuperAdmin used to press "mark paid" (that endpoint still exists as a manual override).

## Methods

| Method | Kind | Currency | How it works |
|---|---|---|---|
| `card` | online (Paymob) | EGP, USD | redirect to the provider's page. USD needs its own Paymob card integration: `PAYMOB_CARD_USD_INTEGRATION_ID` and `PAYMOB_USD_IFRAME_ID` |
| `fawry` | online (Paymob) | EGP | the student gets a Fawry bill number and pays at an outlet or in the app |
| `paypal` | online (PayPal) | USD | redirect to PayPal, then a capture step |
| `instapay` | manual | EGP | transfer, screenshot, SuperAdmin approves |
| `vodafone_cash` | manual | EGP | transfer, screenshot, SuperAdmin approves |
| `bank_transfer` | manual | EGP | transfer, screenshot, SuperAdmin approves |

Which currency a customer pays in follows their country (Egypt: EGP, elsewhere: USD), see `PRICING.md`. `GET /payments/methods?currency=EGP` lists what is on offer. A manual method appears only after SuperAdmin enables it with the account details (`PUT /settings/payment-methods`). Online methods are switched on by server configuration.

## The student flow

1. `POST /orders` creates the order (unchanged).
2. `POST /orders/:id/checkout` with `{ "method" }` starts a payment. **The amount is always the order total.** Anything the browser sends about the amount is ignored. Choosing another method closes the earlier unpaid attempt.
3. **Online:** the response has `redirectUrl` (or `instructions.billReference` for Fawry). The student pays there. The provider then calls our webhook and the order is settled. For PayPal the frontend also calls `POST /payments/:id/capture` when the buyer returns.
4. **Transfer:** the response has `instructions` (the account or number and a note), the exact `amount` and a `reference` like `PAY-7K2M9Q` to write in the transfer. The student:
   - `POST /payments/:id/proof` with the screenshot's name, type and size, and uploads it to the returned link (png, jpg, webp or pdf, up to 10 MB),
   - `POST /payments/:id/proof/complete`, which checks the real content (a disguised file is rejected and deleted) and sends it for review.
5. Every status change reaches the student as a notification.

Payment statuses: `created` (online, waiting), `awaiting_proof` (transfer, waiting for the screenshot), `under_review`, `succeeded`, `rejected`, `failed`, `cancelled`, `expired`.

## SuperAdmin

- `GET /payments?status=under_review` is the review queue. `?attention=true` lists payments that need a human (see below). Counts per status come with every list.
- `GET /payments/:id/proof` gives a short-lived link to the screenshot.
- `POST /payments/:id/approve` marks the order paid and opens the courses. `POST /payments/:id/reject` needs a reason, tells the student, and leaves the order open for another try.
- A transfer for an order that was cancelled meanwhile cannot be approved, only rejected.
- Approving, rejecting and changing the account details are in the audit log. The dashboard shows `sales.payments`: waiting for review, needing attention, and takings per method for the last 30 days.

## Safety rules

- **Webhooks** (`POST /payments/webhook/:provider`) need no login. The provider's signature proves who is calling. A wrong signature is `401` and changes nothing. A repeated event changes nothing.
- **The amount and currency in a webhook must equal the payment's.** If not, the payment is marked failed (`AMOUNT_MISMATCH`), the order stays pending, and SuperAdmins are alerted.
- **Money that arrives when the order cannot use it** (the order was cancelled, or already paid by another attempt) is recorded as succeeded with an `attention` flag (`ORDER_CANCELLED` or `ORDER_ALREADY_PAID`). No courses open, SuperAdmins are notified, and the money must be **refunded by hand outside the system**. There is no automatic refund.
- Unpaid attempts **expire** (online 60 minutes, transfers 48 hours, `PAYMENT_ONLINE_EXPIRY_MINUTES` and `PAYMENT_MANUAL_EXPIRY_HOURS`). A provider confirmation that arrives after expiry is still honoured, because the money was really taken.
- Cancelling an order closes its unpaid attempts. Free orders need no payment.
- Students see only their own payments. Proof files stay in private storage.
- Each attempt keeps an event history (staff only).

## Development without real money

While `PAYMENT_ONLINE_DRIVER=fake` and `PAYMENT_PAYPAL_DRIVER=fake` (the defaults outside production), nothing is charged:

- `POST /payments/:id/simulate` with `{ "outcome": "paid" | "failed" }` plays the provider. It is disabled in production.
- `POST /payments/webhook/fake` accepts events signed with `PAYMENT_FAKE_SECRET`, which is how the tests exercise the webhook path.

Production refuses to start payments with the fake drivers.

## What is NOT proven yet (do before launch)

The real adapters are written from the providers' documented flows but **have never talked to the real services**, the same status Cloudflare R2 and Bunny have. Do this once you have accounts:

1. **Paymob:** create a test account, fill `PAYMOB_*` in `.env`, set `PAYMENT_ONLINE_DRIVER=paymob`, run `npm run check:payments`. Give Paymob the callback address `<server>/payments/webhook/paymob`. Pay a small test order with a test card, and again with Fawry. Compare the code in `src/services/payments/paymob.driver.js` (request fields and the list of fields used for the signature) with Paymob's current documentation. Fawry here goes through Paymob, not directly through Fawry.
2. **PayPal:** create a sandbox app, fill `PAYPAL_*`, set `PAYMENT_PAYPAL_DRIVER=paypal`, run `npm run check:payments`, pay a sandbox order, then repeat once in live mode (`PAYPAL_ENV=live`) with a small real amount.
3. **Currency:** confirm with each provider that your account supports the currency (EGP for Paymob, USD for PayPal).
4. **InstaPay and Vodafone Cash** have no merchant API here. They are manual on purpose, so SuperAdmin must check the real bank or wallet statement against each screenshot before approving.

## Not built

Automatic refunds (refunds are done at the provider or the bank and noted by hand), partial payments or installments, saved cards, recurring payments, direct Fawry (without Paymob), payouts to instructors, invoices and receipts as PDFs.
