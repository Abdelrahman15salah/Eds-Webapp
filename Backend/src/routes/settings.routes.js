import { Router } from "express";
import * as settings from "../controllers/settings.controller.js";
import { authenticate, csrfProtect, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import * as payments from "../controllers/payment.controller.js";
import { paymentMethodsSettingSchema } from "../validators/payment.validators.js";
import * as certs from "../controllers/certificate.controller.js";
import { issuingSettingSchema } from "../validators/certificate.validators.js";
import { discountTiersSchema } from "../validators/order.validators.js";

const router = Router();
router.use(csrfProtect, authenticate);

// Any signed-in user may read the tiers (the cart shows them); only SuperAdmin edits.
router.get("/discount-tiers", settings.getTiers);
router.put("/discount-tiers", requireRole("SuperAdmin"), validateBody(discountTiersSchema), settings.putTiers);

// How certificates are issued: "auto" or "approval" (SuperAdmin approves each one).
router.get("/certificates", requireRole("SuperAdmin"), certs.getIssuing);
router.put("/certificates", requireRole("SuperAdmin"), validateBody(issuingSettingSchema), certs.putIssuing);

// Account numbers and notes students see for InstaPay, Vodafone Cash and bank transfer.
router.get("/payment-methods", requireRole("SuperAdmin"), payments.getMethodSettings);
router.put("/payment-methods", requireRole("SuperAdmin"), validateBody(paymentMethodsSettingSchema), payments.putMethodSettings);

export default router;
