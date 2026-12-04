import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.model.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { clearDb, startDb, stopDb } from "./helpers.js";

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

let tok;
beforeEach(async () => {
  await clearDb();
  const admin = await User.create({ userName: "Admin", email: "admin@example.com", roles: ["SuperAdmin"], password: "Passw0rdOk" });
  const sara = await User.create({ userName: "Sara", email: "sara@example.com", roles: ["Student"], password: "Passw0rdOk" });
  tok = { admin: signAccessToken(admin), sara: signAccessToken(sara) };
});

const api = (method, path, who, body, country) => {
  const r = request(app)[method](path);
  if (who) r.set("Authorization", `Bearer ${tok[who]}`);
  if (country) r.set("CF-IPCountry", country);
  return body === undefined ? r : r.send(body);
};

const makeCourse = async (over = {}) => {
  const c = (await api("post", "/courses", "admin", { title: "Anatomy 101", price: 300000, altPrice: 6000, status: "published", ...over })).body.data.course;
  const m = (await api("post", `/courses/${c.id}/modules`, "admin", { title: "Module A", price: 100000, altPrice: 2500, status: "published" })).body.data.module;
  return { c, m };
};

describe("which country, which currency", () => {
  it("Egypt gets EGP, any other country gets USD, and an unknown one gets EGP", async () => {
    expect((await api("get", "/public/geo", null, undefined, "EG")).body.data).toEqual({ country: "EG", currency: "EGP" });
    expect((await api("get", "/public/geo", null, undefined, "us")).body.data).toEqual({ country: "US", currency: "USD" });
    expect((await api("get", "/public/geo", null, undefined, "SA")).body.data.currency).toBe("USD");
    expect((await api("get", "/public/geo")).body.data).toEqual({ country: null, currency: "EGP" });
    expect((await api("get", "/public/geo", null, undefined, "XX")).body.data.currency).toBe("EGP"); // Cloudflare could not tell
    expect((await api("get", "/public/geo", null, undefined, "nonsense")).body.data.currency).toBe("EGP");
  });
});

describe("course and module prices", () => {
  it("staff set both prices; the main price stays price/currency and prices shows both", async () => {
    const { c, m } = await makeCourse();
    expect(c).toMatchObject({ price: 300000, currency: "EGP", prices: { EGP: 300000, USD: 6000 } });
    expect(m).toMatchObject({ price: 100000, currency: "EGP", prices: { EGP: 100000, USD: 2500 } });
    const cleared = await api("patch", `/courses/${c.id}`, "admin", { altPrice: null });
    expect(cleared.body.data.course.prices).toEqual({ EGP: 300000, USD: null });
  });

  it("an Egyptian visitor sees EGP and anyone else sees USD, everywhere a student looks", async () => {
    const { c, m } = await makeCourse();
    const eg = await api("get", "/public/courses", null, undefined, "EG");
    expect(eg.body.data.courses[0]).toMatchObject({ price: 300000, currency: "EGP" });
    const us = await api("get", "/public/courses", null, undefined, "US");
    expect(us.body.data.courses[0]).toMatchObject({ price: 6000, currency: "USD" });
    const page = await api("get", `/public/courses/${c.id}`, null, undefined, "US");
    expect(page.body.data.course.modules[0]).toMatchObject({ price: 2500, currency: "USD" });

    const mine = await api("get", `/courses/${c.id}`, "sara", undefined, "DE");
    expect(mine.body.data.course).toMatchObject({ price: 6000, currency: "USD" });
    expect(mine.body.data.course.modules[0]).toMatchObject({ price: 2500, currency: "USD" });
    expect((await api("get", `/modules/${m.id}`, "sara", undefined, "DE")).body.data.module).toMatchObject({ price: 2500, currency: "USD" });
    // staff always see the main price and both
    const staff = await api("get", `/courses/${c.id}`, "admin", undefined, "DE");
    expect(staff.body.data.course).toMatchObject({ price: 300000, currency: "EGP", prices: { EGP: 300000, USD: 6000 } });
  });

  it("an item with only one price shows that price to everyone", async () => {
    const { c } = await makeCourse({ altPrice: undefined });
    expect((await api("get", "/public/courses", null, undefined, "US")).body.data.courses[0]).toMatchObject({ price: 300000, currency: "EGP" });
    expect(c.prices.USD).toBeNull();
  });
});

describe("orders follow the visitor's country", () => {
  it("prices and creates the order in USD for a foreigner and in EGP for an Egyptian", async () => {
    const { c, m } = await makeCourse();
    const q = await api("post", "/orders/quote", "sara", { items: [{ courseId: c.id }] }, "US");
    expect(q.body.data.quote).toMatchObject({ currency: "USD", total: 6000 });
    const e = await api("post", "/orders/quote", "sara", { items: [{ moduleId: m.id }] }, "EG");
    expect(e.body.data.quote).toMatchObject({ currency: "EGP", total: 100000 });
    const order = await api("post", "/orders", "sara", { items: [{ courseId: c.id }] }, "GB");
    expect(order.status).toBe(201);
    expect(order.body.data.order).toMatchObject({ currency: "USD", total: 6000 });
    // the client cannot choose the currency
    const sneaky = await api("post", "/orders/quote", "sara", { items: [{ moduleId: m.id }], currency: "USD" }, "EG");
    expect(sneaky.body.data.quote.currency).toBe("EGP");
  });

  it("a foreigner buying something sold only in EGP is charged that EGP price", async () => {
    const { c } = await makeCourse({ altPrice: undefined });
    const q = await api("post", "/orders/quote", "sara", { items: [{ courseId: c.id }] }, "US");
    expect(q.body.data.quote).toMatchObject({ currency: "EGP", total: 300000 });
  });
});

describe("Lab cases follow the customer's country", () => {
  const crown = { restoration: "Crown", material: "Zircon", teeth: ["UR1"] };
  it("quotes and creates the case in the visitor's currency, and the case keeps it", async () => {
    await api("post", "/lab/services", "admin", { name: "Crown", egp: 40000, usd: 800 }).catch(() => {});
    const eg = await api("post", "/public/lab/quote", null, { groups: [crown] }, "EG");
    const us = await api("post", "/public/lab/quote", null, { groups: [crown] }, "US");
    expect(eg.status).toBe(200);
    expect(us.status).toBe(200);
    expect(eg.body.data.quote.currency).toBe("EGP");
    expect(us.body.data.quote.currency).toBe("USD");
    const made = await api("post", "/lab/cases", "sara", { patient: "P1", groups: [crown], currency: "EGP" }, "US");
    expect(made.status).toBe(201);
    expect(made.body.data.case.currency).toBe("USD");
    const edited = await api("patch", `/lab/cases/${made.body.data.case.id}`, "sara", { patient: "P2", currency: "EGP" }, "EG");
    expect(edited.body.data.case.currency).toBe("USD");
  });
});
