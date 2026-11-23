// Fixed reference data for the Lab (EDS Design Solutions): the tooth chart, restoration types and materials.
// Prices are NOT here: they live in the LabService collection and are edited by SuperAdmin.

// 32 permanent tooth ids. Numbering systems are only labels, so a case never changes when the display system does.
const quadrant = (q, n, fdi, universal) => ({ id: `${q}${n}`, quadrant: q, position: n, arch: q[0] === "U" ? "upper" : "lower", fdi, universal });
export const TEETH = [
  ...[8, 7, 6, 5, 4, 3, 2, 1].map((n) => quadrant("UR", n, `1${n}`, String(9 - n))),
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => quadrant("UL", n, `2${n}`, String(8 + n))),
  ...[8, 7, 6, 5, 4, 3, 2, 1].map((n) => quadrant("LR", n, `4${n}`, String(24 + n))),
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => quadrant("LL", n, `3${n}`, String(25 - n))),
];
export const TOOTH_BY_ID = Object.fromEntries(TEETH.map((t) => [t.id, t]));
export const NOTATIONS = ["fdi", "palmer", "universal"];

// restoration type -> the service it is priced under (null = needs a manual price from EDS).
export const RESTORATIONS = {
  Crown: { service: "C&B" },
  Bridge: { service: "C&B", bridge: true },
  Veneer: { service: "C&B" },
  "Inlay / Onlay": { service: null },
  "Implant Crown": { service: "Implant Prosthetic Design", implant: true },
  "Implant Bridge": { service: "Implant Prosthetic Design", implant: true, bridge: true },
  "Custom Abutment": { service: "Custom Abutment", implant: true },
  "Wax-up / Mock-up": { service: "Mockup", waxup: true },
  "Full Arch / All-on-X": { service: "Full Arch / All-on-X" },
  Splint: { service: "Splint" },
  "Surgical Guide": { service: "Surgical Guide" },
  "Gingivectomy Guide": { service: "Gingivectomy Guide" },
};

export const MATERIALS = [
  "Zircon", "Translucent Zirconia", "PFZ", "Emax", "Emax Cutback", "Coping",
  "PMMA Temporary", "PMMA Try In", "3D Print", "Digital Waxup", "Physical Waxup", "Composite Stent",
];

export const BRIDGE_ROLES = ["Retainer", "Pontic", "Maryland Wing", "Implant Retainer"];
export const BRIDGE_CONNECTIONS = ["Bridge", "Splinted"];
export const PONTIC_DESIGNS = ["Modified ridge lap", "Ovate", "Ridge lap", "Hygienic", "Let EDS recommend"];

// "Additional Gingival" is added per unit when pink porcelain is requested.
export const GINGIVAL_SERVICE = "Additional Gingival";

// Starting price list (taken from the EDS website). USD in cents. EGP starts at the 50:1 rate in piasters
// and is edited by SuperAdmin. unit: "unit" = per tooth, "arch" = per arch (upper and lower count separately).
export const DEFAULT_SERVICES = [
  { name: "C&B", usd: 400, unit: "unit" },
  { name: "Implant Prosthetic Design", usd: 500, unit: "unit" },
  { name: "Mockup", usd: 600, unit: "unit" },
  { name: "Custom Abutment", usd: 700, unit: "unit" },
  { name: "Full Arch / All-on-X", usd: 5000, unit: "arch" },
  { name: "Additional Gingival", usd: 200, unit: "unit" },
  { name: "Surgical Guide", usd: 2000, unit: "arch" },
  { name: "Additional Implant", usd: 1000, unit: "unit" },
  { name: "Gingivectomy Guide", usd: 800, unit: "arch" },
  { name: "Splint", usd: 1000, unit: "arch" },
].map((s, i) => ({ ...s, egp: s.usd * 50, order: i + 1 }));

// Which file types each kind of Lab file may be. Sizes are per file.
const MB = 1024 * 1024;
const IMAGES = ["jpg", "jpeg", "png", "webp", "heic"];
export const LAB_FILE_RULES = {
  scan: { exts: ["stl", "obj", "ply", "dcm", "zip"], max: 100 * MB, by: "customer" },
  photo: { exts: IMAGES, max: 100 * MB, by: "customer" },
  xray: { exts: [...IMAGES, "dcm", "pdf"], max: 100 * MB, by: "customer" },
  preview: { exts: ["stl", "obj", "ply", "zip", "pdf", "png", "jpg", "jpeg", "webp"], max: 100 * MB, by: "staff" },
  final: { exts: ["stl", "obj", "ply", "dcm", "zip", "pdf", "png", "jpg", "jpeg"], max: 100 * MB, by: "staff" },
};
export const LAB_FILE_CATEGORIES = Object.keys(LAB_FILE_RULES);
export const LAB_FILES_PER_CASE = 60;

// Content types accepted per extension (the declared type must be one of these).
const OCTET = "application/octet-stream";
export const LAB_MIMES = {
  stl: ["model/stl", "application/sla", "application/vnd.ms-pki.stl", OCTET],
  ply: ["model/ply", "application/ply", "text/plain", OCTET],
  obj: ["model/obj", "text/plain", OCTET],
  dcm: ["application/dicom", OCTET],
  zip: ["application/zip", "application/x-zip-compressed", OCTET],
  pdf: ["application/pdf"],
  png: ["image/png"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  webp: ["image/webp"],
  heic: ["image/heic", "image/heif"],
};
