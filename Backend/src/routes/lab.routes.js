import { Router } from "express";
import * as lab from "../controllers/lab.controller.js";
import { authenticate, csrfProtect, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { checkoutSchema } from "../validators/payment.validators.js";
import {
  addressSchema, assignSchema, cancelSchema, createCaseSchema, deliverySchema, fileRequestSchema, labSettingsSchema, markPaidSchema,
  priceSchema, revisionSchema, serviceCreateSchema, serviceUpdateSchema, statusSchema, updateCaseSchema,
} from "../validators/lab.validators.js";

const router = Router();
const admin = requireRole("SuperAdmin");

router.use(csrfProtect, authenticate);

// The customer's delivery address (any signed-in user).
router.get("/address", lab.getMyAddress);
router.put("/address", validateBody(addressSchema), lab.putMyAddress);

// SuperAdmin: price list, rules and the designers.
router.get("/services", admin, lab.listServices);
router.post("/services", admin, validateBody(serviceCreateSchema), lab.createService);
router.patch("/services/:id", admin, validateBody(serviceUpdateSchema), lab.updateService);
router.get("/settings", admin, lab.getSettings);
router.put("/settings", admin, validateBody(labSettingsSchema), lab.putSettings);
router.get("/staff", admin, lab.listStaff);

// Cases. Any signed-in user may send one; staff reach theirs with ?scope=all.
router.get("/cases", lab.listCases);
router.post("/cases", validateBody(createCaseSchema), lab.createCase);
router.get("/cases/:id", lab.getCase);
router.patch("/cases/:id", validateBody(updateCaseSchema), lab.updateCase);
router.post("/cases/:id/submit", lab.submitCase);
router.post("/cases/:id/cancel", validateBody(cancelSchema), lab.cancelCase);

router.post("/cases/:id/files", validateBody(fileRequestSchema), lab.requestFile);
router.post("/cases/:id/files/:fileId/complete", lab.completeFile);
router.delete("/cases/:id/files/:fileId", lab.removeFile);
router.get("/cases/:id/files/:fileId/access", lab.fileAccess);

router.post("/cases/:id/price", admin, validateBody(priceSchema), lab.approvePrice);
router.post("/cases/:id/assign", admin, validateBody(assignSchema), lab.assign);
router.post("/cases/:id/status", validateBody(statusSchema), lab.setStatus); // admin or the assigned designer (checked inside)
router.post("/cases/:id/delivery", admin, validateBody(deliverySchema), lab.setDelivery);
router.post("/cases/:id/mark-paid", admin, validateBody(markPaidSchema), lab.markPaid);

router.post("/cases/:id/design/approve", lab.approveDesign);
router.post("/cases/:id/design/revision", validateBody(revisionSchema), lab.requestRevision);

router.post("/cases/:id/checkout", validateBody(checkoutSchema), lab.checkout);
router.get("/cases/:id/payments", lab.listCasePayments);

export default router;
