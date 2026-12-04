import { config } from "../config/env.js";

// Where a visitor is, and so which currency they see. The country comes from a header set by the edge in front of the
// server (Cloudflare sends CF-IPCountry; Vercel sends x-vercel-ip-country). Egypt pays in EGP, everyone else in USD.
// When the country is not known (no proxy, local development) the answer is EGP, the home market.
const HEADERS = ["cf-ipcountry", "x-vercel-ip-country"];

export const countryOf = (req) => {
  // Development and tests only: DEV_COUNTRY (e.g. DEV_COUNTRY=US) pretends every visitor is from that country.
  if (!config.isProd && process.env.DEV_COUNTRY && !req.headers["cf-ipcountry"]) return process.env.DEV_COUNTRY.toUpperCase();
  for (const h of HEADERS) {
    const v = String(req.headers[h] ?? "").trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(v) && v !== "XX") return v; // XX = Cloudflare could not tell
  }
  return null;
};

export const currencyOf = (req) => {
  const country = countryOf(req);
  return country && country !== "EG" ? "USD" : "EGP";
};
