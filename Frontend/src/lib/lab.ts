// Shapes and wording shared by every Lab screen.

export type Notation = "fdi" | "palmer" | "universal";
export type Currency = "EGP" | "USD";

export type Tooth = { id: string; quadrant: "UR" | "UL" | "LR" | "LL"; position: number; arch: "upper" | "lower"; fdi: string; universal: string };

export type RestorationDef = { name: string; service: string | null; bridge: boolean; implant: boolean; waxup: boolean; priced: boolean };

export type Catalog = {
  teeth: Tooth[];
  notations: Notation[];
  restorations: RestorationDef[];
  materials: string[];
  bridge: { connections: string[]; roles: string[]; ponticDesigns: string[] };
  services: { id: string; name: string; usd: number; egp: number; unit: "unit" | "arch" }[];
  rushPercent: number;
  fileRules: Record<string, { extensions: string[]; maxBytes: number; uploadedBy: "customer" | "staff" }>;
  maxFilesPerCase: number;
};

export type BridgeInput = { connection: string; ponticDesign?: string; notes?: string; roles: { tooth: string; role: string }[] };
export type GroupInput = { restoration: string; material: string; teeth: string[]; waxupPurpose?: string; bridge?: BridgeInput | null };

export type Quote = {
  lines: { service: string; units: number; unitPrice: number; amount: number }[];
  unpriced: string[];
  subtotal: number;
  rushPercent: number;
  rushAmount: number;
  estimate: number | null;
};

export type LabFile = { id: string; category: "scan" | "photo" | "xray" | "preview" | "final"; originalName: string; ext: string; size: number; ready: boolean; locked?: boolean; createdAt: string };

export type LabCase = {
  id: string;
  number: string;
  customerId?: string;
  patient: string;
  doctor: string;
  clinic: string;
  currency: Currency;
  notation: Notation;
  groups: { restoration: string; material: string; teeth: string[]; waxupPurpose: string | null; bridge: (BridgeInput & { notes: string }) | null }[];
  implantLibrary: string;
  scanbody: string;
  occlusion: string;
  contacts: string;
  pinkPorcelain: boolean;
  rush: boolean;
  instructions: string;
  requireDesignApproval: boolean;
  physicalDelivery: boolean;
  status: string;
  pricing: { lines: Quote["lines"]; unpriced: string[]; subtotal: number; rushPercent: number; rushAmount: number; estimate: number | null; approvedTotal: number | null; priceApproved: boolean; paymentTiming: string | null };
  payment: { paid: boolean; paidAt: string | null; method: string | null; payable: boolean; reason: string | null };
  assignedTo: { id: string; name?: string } | null;
  files: LabFile[];
  designApproval: { status: "none" | "pending" | "approved" | "revision_requested"; decidedAt: string | null };
  revisions: { at: string; note: string; resolved: boolean }[];
  delivery: { status: "none" | "ready_for_delivery" | "out_for_delivery" | "delivered"; tracking: string; address: Record<string, string> | null; updatedAt: string | null };
  submittedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
};

export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  submitted: "Sent",
  under_review: "Under review",
  assigned: "Assigned",
  in_progress: "In progress",
  quality_check: "Quality check",
  design_ready: "Design ready",
  revision_requested: "Changes requested",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const DELIVERY_LABEL: Record<string, string> = {
  none: "Not scheduled",
  ready_for_delivery: "Ready for delivery",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
};

// The steps a case normally moves through, in order.
export const FLOW = ["submitted", "under_review", "assigned", "in_progress", "quality_check", "design_ready", "completed"] as const;

export const FILE_LABEL: Record<string, string> = { scan: "Scan", photo: "Photo", xray: "X-ray", preview: "Design preview", final: "Final file" };

const PALMER: Record<string, (n: number) => string> = { UR: (n) => `${n} ┘`, UL: (n) => `└ ${n}`, LR: (n) => `${n} ┐`, LL: (n) => `┌ ${n}` };

export const toothLabel = (t: Tooth, notation: Notation) => (notation === "fdi" ? t.fdi : notation === "universal" ? t.universal : PALMER[t.quadrant](t.position));

export const labelFor = (ids: string[], teeth: Tooth[], notation: Notation) => {
  const by = Object.fromEntries(teeth.map((t) => [t.id, t]));
  return ids.map((id) => (by[id] ? toothLabel(by[id], notation) : id)).join(" · ");
};

export const GROUP_COLORS = ["#d8b46a", "#a96bc9", "#6fd1a0", "#6fb8ee", "#ee7a86", "#f0c654", "#9aa0ff", "#ff9d6b"];

export const fileSize = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export const VIEWABLE = ["stl", "ply", "obj"];

// What a case is waiting for from the customer, in plain words. Null when nothing is needed.
export const nextStep = (c: LabCase): string | null => {
  if (c.status === "draft") return "Finish and send it";
  if (c.status === "design_ready" && c.designApproval.status === "pending") return "Review the design";
  if (c.payment.payable) return "Pay for the case";
  if (c.status === "completed" && c.files.some((f) => f.category === "final" && f.locked)) return "Pay to unlock your files";
  return null;
};

// What staff see about a case on top of what the customer sees.
export type StaffCase = LabCase & {
  customer?: { id: string; name: string; email: string };
  events?: { at: string; kind: string; by: string | null; note: string | null }[];
};

export const EVENT_LABEL: Record<string, string> = {
  created: "Draft created",
  submitted: "Case sent by the customer",
  price_approved: "Price approved",
  assigned: "Assigned to a designer",
  paid: "Payment received",
  cancelled: "Case cancelled",
  "status.under_review": "Moved to under review",
  "status.in_progress": "Work in progress",
  "status.quality_check": "Quality check",
  "status.design_ready": "Design ready for review",
  "status.completed": "Case completed",
  "design.approved": "Customer approved the design",
  "revision.requested": "Customer asked for changes",
  "file.scan": "Scan added",
  "file.photo": "Photo added",
  "file.xray": "X-ray added",
  "file.preview": "Design preview uploaded",
  "file.final": "Final file uploaded",
  "file.removed": "File removed",
  "delivery.ready_for_delivery": "Ready for delivery",
  "delivery.out_for_delivery": "Out for delivery",
  "delivery.delivered": "Delivered",
};

// Money is typed in whole units (12.50) and stored in cents / piasters.
export const toMinor = (text: string) => Math.round(Number.parseFloat(text.replace(",", ".")) * 100);
export const toMajor = (minor: number | null | undefined) => (minor === null || minor === undefined ? "" : (minor / 100).toFixed(2));

export const STAFF_FILE_STATUSES = ["assigned", "in_progress", "quality_check", "design_ready", "revision_requested", "completed"];

// The same moves the server allows. A designer works only along these steps; SuperAdmin can also open a review.
export const DESIGNER_FLOW: Record<string, string[]> = {
  assigned: ["in_progress"],
  in_progress: ["quality_check", "design_ready"],
  quality_check: ["in_progress", "design_ready"],
  revision_requested: ["in_progress"],
  design_ready: ["completed", "in_progress"],
};
export const ADMIN_FLOW: Record<string, string[]> = { ...DESIGNER_FLOW, submitted: ["under_review"] };
