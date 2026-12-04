import { money } from "./api";
import { toMajor, toMinor } from "./lab";

export type Currency = "EGP" | "USD";
export type Prices = { EGP: number | null; USD: number | null };

// Every course and module has a price for visitors from Egypt (EGP) and one for visitors from anywhere else (USD).
// The first one filled in is the item's main price (price + currency on the server); the other is altPrice.
export type PriceInput = { egp: string; usd: string };

export const priceInputs = (prices: Prices | undefined): PriceInput => ({ egp: toMajor(prices?.EGP), usd: toMajor(prices?.USD) });

const parse = (text: string): number | null | "bad" => {
  if (!text.trim()) return null;
  const n = toMinor(text);
  return Number.isFinite(n) && n >= 0 ? n : "bad";
};

// `primary` is the currency the item already has (a new item has none and takes whichever price is filled in, EGP first).
export function pricePayload(input: PriceInput, primary?: Currency): { body: { price: number; altPrice: number | null; currency?: Currency } } | { error: string } {
  const egp = parse(input.egp);
  const usd = parse(input.usd);
  if (egp === "bad" || usd === "bad") return { error: "Enter prices as numbers, for example 2500." };
  const main: Currency = primary ?? (egp !== null ? "EGP" : "USD");
  const [mainPrice, otherPrice] = main === "EGP" ? [egp, usd] : [usd, egp];
  if (mainPrice === null) return { error: `Enter the ${main} price (use 0 for free).` };
  return { body: { price: mainPrice, altPrice: otherPrice, ...(primary ? {} : { currency: main }) } };
}

// "EGP 6,000.00 · USD 120.00" for staff screens.
export const pricesLabel = (prices: Prices | undefined, fallback: { price: number; currency: Currency }) => {
  const parts = (["EGP", "USD"] as Currency[]).filter((c) => prices?.[c] != null).map((c) => money(prices![c], c));
  return parts.length ? parts.join(" · ") : money(fallback.price, fallback.currency);
};
