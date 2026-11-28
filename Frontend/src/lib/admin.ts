// Wording for the admin screens.

const LABELS: Record<string, string> = {
  "course.create": "Course created",
  "course.update": "Course edited",
  "course.archive": "Course archived",
  "course.restore": "Course restored",
  "course.thumbnail": "Course thumbnail changed",
  "module.create": "Module created",
  "module.update": "Module edited",
  "module.archive": "Module archived",
  "module.restore": "Module restored",
  "module.mark-complete": "Module marked complete for a student",
  "module.unmark-complete": "Module completion withdrawn",
  "order.pay": "Order marked paid",
  "order.cancel": "Order cancelled",
  "enrollment.grant": "Access granted",
  "enrollment.revoke": "Access revoked",
  "setting.discount-tiers": "Discount tiers changed",
  "setting.payment-methods": "Transfer payment details changed",
  "setting.certificate-issuing": "Certificate issuing mode changed",
  "setting.lab": "Lab rules changed",
  "user.update": "Person edited (roles, access or name)",
  "user.delete": "Account deleted",
  "payment.approve": "Transfer approved",
  "payment.reject": "Transfer rejected",
  "certificate.approve": "Certificate approved",
  "certificate.revoke": "Certificate revoked",
  "certificate.reinstate": "Certificate reinstated",
  "labcase.price": "Lab case price set",
  "labcase.assign": "Lab case assigned",
  "labcase.cancel": "Lab case cancelled",
  "labcase.delivery": "Lab case delivery updated",
  "labcase.mark-paid": "Lab case marked paid",
  "labservice.create": "Lab service added",
  "labservice.update": "Lab service changed",
  "submission.grade": "Work graded",
  "submission.regrade": "Work regraded",
};

export const humanAction = (a: string) => LABELS[a] ?? a.replace(/[.-]/g, " ").replace(/^./, (c) => c.toUpperCase());

export const ENTITY_TYPES = ["course", "module", "order", "enrollment", "setting", "material", "session", "announcement", "assignment", "submission", "certificate", "payment", "labcase", "labservice", "user"];

export const ENTITY_LABEL: Record<string, string> = {
  course: "Course", module: "Module", order: "Order", enrollment: "Enrollment", setting: "Setting", material: "Material", session: "Live session",
  announcement: "Announcement", assignment: "Assignment", submission: "Submission", certificate: "Certificate", payment: "Payment", labcase: "Lab case", labservice: "Lab service", user: "Person",
};

export const uptime = (seconds: number) => {
  const d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.floor((seconds % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};

// Roles a person can hold, in the order they are shown.
export const ALL_ROLES = ["Student", "Instructor", "LabStaff", "SuperAdmin"] as const;
export const ROLE_HELP: Record<string, string> = {
  Student: "Buys and studies courses",
  Instructor: "Teaches the modules they are assigned to",
  LabStaff: "A designer: works on the Lab cases assigned to them",
  SuperAdmin: "Full control of the platform",
};

// What needs the SuperAdmin's attention, from the dashboard numbers. Used by the dashboard and by the side panel.
type AttentionSource = {
  sales: { payments: { underReview: number; needsAttention: number } };
  lab: { needsAttention: { unassigned: number; awaitingPrice: number; awaitingPayment: number; awaitingDesignApproval: number } };
  catalog: { certificates: { pending: number } };
};
export const attentionItems = (d: AttentionSource) => {
  const lab = d.lab.needsAttention;
  return [
    { n: d.sales.payments.underReview, text: "transfers to review", href: "/app/admin/payments?tab=review" },
    { n: d.sales.payments.needsAttention, text: "payments that need a decision (money that could not be used)", href: "/app/admin/payments?tab=attention" },
    { n: lab.awaitingPrice, text: "lab cases waiting for a price", href: "/app/admin/lab-cases?attention=awaiting_price" },
    { n: lab.unassigned, text: "lab cases without a designer", href: "/app/admin/lab-cases?attention=unassigned" },
    { n: lab.awaitingPayment, text: "lab cases waiting for payment", href: "/app/admin/lab-cases?attention=awaiting_payment" },
    { n: lab.awaitingDesignApproval, text: "designs waiting for the customer to approve", href: "/app/admin/lab-cases?attention=awaiting_design_approval" },
    { n: d.catalog.certificates.pending, text: "certificates waiting for approval", href: "/app/admin/certificates" },
  ].filter((a) => a.n > 0);
};
