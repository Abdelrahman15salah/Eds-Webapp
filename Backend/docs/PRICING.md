# Prices and currencies by country

Visitors from **Egypt** see and pay **EGP**. Visitors from **any other country** see and pay **USD**. There is no currency switch. This covers the Academy and the Lab.

## How the country is found

The server reads a header set by the edge in front of it:

| Header | Set by |
|---|---|
| `CF-IPCountry` | Cloudflare (the free plan sends it once the domain's DNS is proxied through Cloudflare) |
| `x-vercel-ip-country` | Vercel |

`GET /public/geo` returns `{ country, currency }`. When the country is not known (no proxy, local development, Cloudflare's `XX`) the currency is **EGP**.

- **Production needs the edge.** Without Cloudflare (or similar) in front, every visitor is "unknown" and sees EGP. The origin server should only accept traffic from Cloudflare, so nobody can send a fake header directly to it.
- **Development and tests:** set `DEV_COUNTRY=US` before starting the API to pretend every visitor is from that country (ignored in production). Tests send `CF-IPCountry` themselves.
- The server decides the currency. A currency sent by the browser in an order or a Lab case is ignored.

## Academy: two prices per course and module

A course or module has a **main price** (`price` + `currency`, EGP by default) and an optional **second price** (`altPrice`, in the other currency). The API returns `prices: { EGP, USD }` (`null` where there is none).

- **Students and visitors** get `price` and `currency` already resolved for their country, so screens just show them.
- **Staff** (SuperAdmin, instructors) get the main price in `price`/`currency` and both in `prices`.
- An item sold in only one currency shows that price to everybody. A visitor from abroad then pays it in EGP (card works; PayPal does not).
- An order has one currency. A cart that mixes an item sold in USD with one sold only in EGP is refused (`MIXED_CURRENCY`).
- SuperAdmin sets both prices in the course and module forms (price in Egypt, price elsewhere). The currency of a course with sales or enrollments cannot change.

## Lab

A case takes its currency from the customer's country when it is created and keeps it for its whole life (the price list already has an EGP and a USD price per service). `POST /public/lab/quote` answers with the `currency` it used.

## Payment methods by currency

| Currency | Methods |
|---|---|
| EGP (Egypt) | Card and Fawry (Paymob), InstaPay, Vodafone Cash, bank transfer |
| USD (everywhere else) | Card (Paymob), PayPal |

Card in USD needs a Paymob card integration and iframe that accept USD: set `PAYMOB_CARD_USD_INTEGRATION_ID` and `PAYMOB_USD_IFRAME_ID` (see `PAYMENTS.md`). PayPal also lets people pay with a card.
