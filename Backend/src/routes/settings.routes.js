import { Router } from "express";
import * as settings from "../controllers/settings.controller.js";
import { authenticate, csrfProtect, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { discountTiersSchema } from "../validators/order.validators.js";

const router = Router();
router.use(csrfProtect, authenticate);

// Any signed-in user may read the tiers (the cart shows them); only SuperAdmin edits.
router.get("/discount-tiers", settings.getTiers);
router.put("/discount-tiers", requireRole("SuperAdmin"), validateBody(discountTiersSchema), settings.putTiers);

export default router;
