import { Router } from "express";
import * as orders from "../controllers/order.controller.js";
import * as payments from "../controllers/payment.controller.js";
import { checkoutSchema } from "../validators/payment.validators.js";
import { authenticate, csrfProtect, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { cartSchema, payOrderSchema } from "../validators/order.validators.js";

const router = Router();
router.use(csrfProtect, authenticate);

router.post("/quote", validateBody(cartSchema), orders.quote);
router.post("/", validateBody(cartSchema), orders.create);
router.get("/", orders.list); // own orders; SuperAdmin sees all
router.get("/:id", orders.get);
router.post("/:id/cancel", orders.cancel); // owner (pending only) or SuperAdmin
router.post("/:id/checkout", validateBody(checkoutSchema), payments.checkout); // student starts paying with a chosen method
router.get("/:id/payments", payments.listForOrder);
router.post("/:id/pay", requireRole("SuperAdmin"), validateBody(payOrderSchema), orders.pay);

export default router;
