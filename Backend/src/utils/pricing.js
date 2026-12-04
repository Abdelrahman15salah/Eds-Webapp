// A course or module has a main price in its own currency (price + currency) and optionally a second price in the other
// currency (altPrice). A visitor sees the price in the currency of their country; if the item is not sold in that
// currency they see its main price.
export const otherCurrency = (c) => (c === "EGP" ? "USD" : "EGP");

export const pricesOf = (doc) => {
  const out = { EGP: null, USD: null };
  out[doc.currency] = doc.price;
  if (doc.altPrice !== undefined && doc.altPrice !== null) out[otherCurrency(doc.currency)] = doc.altPrice;
  return out;
};

export const priceFor = (doc, currency) => {
  const prices = pricesOf(doc);
  return currency && prices[currency] !== null ? { price: prices[currency], currency } : { price: doc.price, currency: doc.currency };
};
