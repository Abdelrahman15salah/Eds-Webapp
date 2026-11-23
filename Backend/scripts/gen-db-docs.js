// Usage: npm run docs:db
// Generates docs/DATABASE.md (ERD + schema map) straight from the Mongoose models,
// so the documentation cannot drift from the code.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";

const here = path.dirname(fileURLToPath(import.meta.url));
const modelsDir = path.join(here, "../src/models");
for (const f of fs.readdirSync(modelsDir).filter((f) => f.endsWith(".js"))) {
  await import(path.join(modelsDir, f).replace(/\\/g, "/").replace(/^([A-Za-z]):/, "file:///$1:"));
}

// Order shown in the document (anything new is appended automatically).
const ORDER = ["User", "RefreshToken", "Course", "Module", "Material", "Assignment", "Submission", "Session", "Announcement", "Notification", "Job", "Order", "Enrollment", "Setting", "Counter", "AuditLog", "DailyStat", "PathStat", "VisitorDay"];
const GROUP = {
  User: "Identity", RefreshToken: "Identity",
  Course: "Academy catalog", Module: "Academy catalog", Material: "Academy catalog", Assignment: "Assignments", Submission: "Assignments", Session: "Live classes and messages", Announcement: "Live classes and messages", Notification: "Live classes and messages", Job: "Live classes and messages",
  Order: "Sales", Enrollment: "Sales", Setting: "Sales", Counter: "Sales",
  AuditLog: "Operations", DailyStat: "Operations", PathStat: "Operations", VisitorDay: "Operations",
};
const names = [...mongoose.modelNames()].sort((a, b) => {
  const ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
});

// Element descriptor of a primitive array, e.g. [{ type: String, enum: [...] }]
const elementOf = (p) => (Array.isArray(p.options?.type) ? p.options.type[0] : null);
const enumOf = (p) => {
  const el = elementOf(p);
  const e = p.enumValues?.length ? p.enumValues : el?.enum?.values ?? (Array.isArray(el?.enum) ? el.enum : null);
  return e?.length ? e.join(" | ") : "";
};
const refOf = (p) => p.options?.ref ?? elementOf(p)?.ref ?? null;
const base = (i) => ({ ObjectId: "ObjectId", String: "string", Number: "number", Date: "date", Boolean: "boolean", Mixed: "mixed" }[i] ?? i);
const typeOf = (p) => {
  if (p.instance === "Array") {
    if (p.schema) return "subdocument[]";
    const el = elementOf(p);
    const name = String(el?.type?.name ?? el?.name ?? "Mixed").replace(/^Schema/, "");
    return `${base(name)}[]`;
  }
  return base(p.instance);
};
const defaultOf = (p) => {
  const d = p.options?.default ?? p.defaultValue;
  if (d === undefined || p.instance === "Array" && Array.isArray(d) && d.length === 0) return "";
  if (typeof d === "function") return d === Date.now ? "now" : "computed";
  return JSON.stringify(d);
};

// Flattens a schema into rows. Embedded document arrays are expanded with a prefix.
const rows = (schema, prefix = "") => {
  const out = [];
  for (const [name, p] of Object.entries(schema.paths)) {
    if (name === "__v") continue;
    const full = prefix + name;
    const rq = p.options?.required;
    const required = (Array.isArray(rq) ? typeof rq[0] === "function" : typeof rq === "function") ? "conditional" : p.isRequired ? "yes" : "";
    out.push({
      field: full,
      type: typeOf(p),
      ref: refOf(p),
      required,
      unique: p.options?.unique ? "unique" : "",
      enums: enumOf(p),
      def: name === "_id" ? "" : defaultOf(p),
      select: [p.options?.select === false ? "hidden from queries" : "", required === "conditional" ? "required unless signed up with Google" : ""].filter(Boolean).join("; "),
      embedded: false,
    });
    if (p.schema) {
      out[out.length - 1].embedded = true;
      out.push(...rows(p.schema, `${full}[].`));
    }
  }
  return out;
};

const indexLine = ([spec, opts]) => {
  const keys = Object.entries(spec).map(([k, v]) => (v === 1 ? k : v === -1 ? `${k} (desc)` : `${k}:${v}`)).join(", ");
  const flags = [];
  if (opts?.unique) flags.push("UNIQUE");
  if (opts?.sparse) flags.push("sparse");
  if (opts?.expireAfterSeconds !== undefined) flags.push(`TTL ${opts.expireAfterSeconds}s`);
  if (opts?.partialFilterExpression) flags.push(`partial ${JSON.stringify(opts.partialFilterExpression)}`);
  return `| ${keys} | ${flags.join(", ") || "-"} |`;
};

const entity = (name) => name.replace(/[^A-Za-z0-9_]/g, "");
const md = (s) => String(s).replace(/\|/g, "\\|");

// ---------- Mermaid ERD ----------
const mermaid = () => {
  const lines = ["erDiagram"];
  const rel = [];
  for (const n of names) {
    const model = mongoose.model(n);
    const rs = rows(model.schema);
    lines.push(`  ${entity(n)} {`);
    for (const r of rs) {
      if (r.field.includes("[].")) continue;
      const key = r.field === "_id" ? "PK" : r.ref ? "FK" : r.unique ? "UK" : "";
      const t = r.type.replace("subdocument[]", "embedded[]").replace("[]", "_list");
      lines.push(`    ${t} ${r.field.replace(/[^A-Za-z0-9_]/g, "_")}${key ? " " + key : ""}`);
    }
    lines.push("  }");
    for (const r of rs) {
      if (!r.ref || r.field.includes("[].")) continue;
      const isArr = r.type.endsWith("[]");
      const left = isArr ? "}o--o{" : r.required === "yes" ? "}o--||" : "}o--o|";
      rel.push(`  ${entity(n)} ${left} ${entity(r.ref)} : "${r.field}"`);
    }
  }
  // Embedded order items are shown as their own entity.
  const orderSchema = mongoose.model("Order").schema.path("items").schema;
  lines.push("  OrderItem {");
  for (const r of rows(orderSchema)) {
    const key = r.ref ? "FK" : "";
    lines.push(`    ${r.type} ${r.field}${key ? " " + key : ""}`);
  }
  lines.push("  }");
  rel.push(`  Order ||--|{ OrderItem : "items (embedded snapshot)"`);
  rel.push(`  OrderItem }o--|| Course : "course"`);
  rel.push(`  OrderItem }o--o| Module : "module"`);
  // AuditLog.entityId points to course/module/order/enrollment/setting depending on entityType.
  rel.push(`  AuditLog }o..o| Course : "entityId when entityType=course"`);
  rel.push(`  AuditLog }o..o| Module : "entityId when entityType=module"`);
  rel.push(`  AuditLog }o..o| Order : "entityId when entityType=order"`);
  rel.push(`  AuditLog }o..o| Enrollment : "entityId when entityType=enrollment"`);
  rel.push(`  AuditLog }o..o| Setting : "entityId when entityType=setting"`);
  return [...lines, ...rel].join("\n");
};

// ---------- Mermaid: per-area diagrams (smaller, easier to read) ----------
const partial = (ents, extraRel = []) => {
  const lines = ["erDiagram"];
  for (const n of ents) {
    lines.push(`  ${entity(n)} {`);
    const rs = n === "OrderItem" ? rows(mongoose.model("Order").schema.path("items").schema) : rows(mongoose.model(n).schema);
    for (const r of rs) {
      if (r.field.includes("[].")) continue;
      const key = r.field === "_id" ? "PK" : r.ref ? "FK" : r.unique ? "UK" : "";
      const t = r.type.replace("subdocument[]", "embedded[]").replace("[]", "_list");
      lines.push(`    ${t} ${r.field.replace(/[^A-Za-z0-9_]/g, "_")}${key ? " " + key : ""}`);
    }
    lines.push("  }");
  }
  return [...lines, ...extraRel.map((r) => "  " + r)].join("\n");
};

// ---------- Document ----------
const out = [];
out.push(`# Database map (ERD and schema)

> Generated by \`npm run docs:db\` from the Mongoose models in \`src/models\`. Do not edit by hand: change the model, then regenerate.
> Database: MongoDB through Mongoose. ${names.length} collections.

## How to read this

- **PK** primary key (\`_id\`, an ObjectId), **FK** reference to another collection (stored as an ObjectId, MongoDB does not enforce it), **UK** unique value.
- Relationship lines use crow's-foot notation: \`}o--||\` many-to-one (required), \`}o--o|\` many-to-one (optional), \`}o--o{\` many-to-many through an array of ids, \`||--|{\` one-to-many embedded inside the parent document, dotted lines are polymorphic references.
- Money is always an **integer in minor units** (piasters for EGP, cents for USD: 100 = 1.00) next to a \`currency\` field. Day buckets use the **Africa/Cairo** calendar. Dates are stored in UTC.
- Mongoose adds \`createdAt\` / \`updatedAt\` where the schema uses timestamps.

## 1. Full ERD

\`\`\`mermaid
${mermaid()}
\`\`\`

## 2. ERD by area

### Identity

\`\`\`mermaid
${partial(["User", "RefreshToken"], [`User ||--o{ RefreshToken : "user"`])}
\`\`\`

### Academy catalog

\`\`\`mermaid
${partial(["User", "Course", "Module"], [
  `User ||--o{ Course : "createdBy"`,
  `Course }o--o{ User : "instructors"`,
  `Course ||--o{ Module : "course"`,
  `Module }o--o{ User : "instructors"`,
])}
\`\`\`

### Sales and access

\`\`\`mermaid
${partial(["User", "Course", "Module", "Order", "OrderItem", "Enrollment"], [
  `User ||--o{ Order : "user"`,
  `Order ||--|{ OrderItem : "items (embedded snapshot)"`,
  `OrderItem }o--|| Course : "course"`,
  `OrderItem }o--o| Module : "module"`,
  `User ||--o{ Enrollment : "user"`,
  `Enrollment }o--|| Course : "course"`,
  `Enrollment }o--o| Module : "module (module scope only)"`,
  `Enrollment }o--o| Order : "order (purchases only)"`,
])}
\`\`\`

### Operations (audit and analytics)

\`\`\`mermaid
${partial(["User", "AuditLog", "DailyStat", "PathStat", "VisitorDay", "Setting", "Counter"], [
  `AuditLog }o--|| User : "actor"`,
  `Setting }o--o| User : "updatedBy"`,
])}
\`\`\`

\`DailyStat\`, \`PathStat\`, \`VisitorDay\` and \`Counter\` have no references: they are standalone counters keyed by day, path or name.

## 3. Collections
`);

let lastGroup = "";
for (const n of names) {
  const model = mongoose.model(n);
  const g = GROUP[n] ?? "Other";
  if (g !== lastGroup) {
    out.push(`### ${g}\n`);
    lastGroup = g;
  }
  out.push(`#### \`${n}\`  (collection \`${model.collection.name}\`)\n`);
  out.push("| Field | Type | Refs | Required | Unique | Allowed values | Default | Notes |");
  out.push("|---|---|---|---|---|---|---|---|");
  for (const r of rows(model.schema)) {
    out.push(
      `| \`${r.field}\` | ${r.type}${r.embedded ? " (embedded)" : ""} | ${r.ref ? "`" + r.ref + "`" : ""} | ${r.required} | ${r.unique} | ${md(r.enums)} | ${md(r.def)} | ${r.select} |`,
    );
  }
  const idx = model.schema.indexes();
  out.push("\n**Indexes**\n");
  out.push("| Keys | Flags |");
  out.push("|---|---|");
  out.push("| _id | PRIMARY |");
  for (const i of idx) out.push(indexLine(i));
  out.push("");
}

out.push(`## 4. Rules the schema cannot express

These are enforced in the application code (\`src/services\`, \`src/controllers\`), not by MongoDB.

**Identity**
- A user holds one or more roles (Student, Instructor, SuperAdmin, LabStaff). Every account starts as Student, and a role list cannot be empty or contain duplicates.
- Refresh tokens are stored only as SHA-256 hashes. Rotated tokens share a \`family\`; reusing an old token revokes the whole family. \`User.tokenVersion\` invalidates all access tokens at once.
- \`googleId\` and \`password\` are never returned by the API (\`select: false\` / stripped in \`toJSON\`).

**Catalog**
- A module always has the same \`currency\` as its course. Courses and modules are archived, never deleted. \`slug\` is unique per course. \`order\` is the 1-based position inside a course.
- A course's currency cannot change once it has orders or enrollments. Instructors must be active users holding the Instructor role.

**Sales**
- An order holds items of **one currency**. Each item keeps a snapshot of title and prices, so later price edits never change old orders.
- \`Order.status\` moves \`pending -> paid\` or \`pending -> cancelled\` only. Paying creates the enrollments and then sets \`fulfilledAt\`; the step is safe to repeat after a crash.
- An enrollment is either \`scope: course\` (all modules, including future ones) or \`scope: module\`. Only one **active** enrollment per user and scope exists (partial unique index); revoked ones can be granted again.
- \`Enrollment.paidAmount\` is the upgrade credit when a student later buys the full course. Granted enrollments carry 0.
- A user with orders or enrollments cannot be deleted (deactivate instead).
- Discount tiers live in \`Setting\` with key \`discountTiers\` as \`[{ minModules, percent }]\`.

**Operations**
- \`AuditLog\` is append-only (no update or delete endpoints). \`entityType\` says which collection \`entityId\` refers to.
- \`VisitorDay\` rows expire after 48 hours, and \`RefreshToken\` rows expire at \`expiresAt\`, both through TTL indexes. They hold no raw IP addresses for analytics.
- \`DailyStat.day\` and \`PathStat.day\` are Cairo-calendar strings (\`YYYY-MM-DD\`).

## 5. Not built yet (planned)

Collections that the roadmap will add: the Lab area (\`LabCase\`, pricing rules, case files and status history). They will appear here automatically once their models exist.
`);

const dest = path.join(here, "../docs/DATABASE.md");
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, out.join("\n"));
console.log(`Wrote ${dest} (${names.length} collections)`);
