import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { AppError } from "../utils/AppError.js";
import * as pay from "../controllers/payment.controller.js";
import { authenticate, csrfProtect, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { proofSchema, rejectSchema, simulateSchema } from "../validators/payment.validators.js";

const router = Router();
const admin = requireRole("SuperAdmin");

// Providers call this without a login; a signature proves it is really them. Limited per IP as a safety net.
router.post(
  "/webhook/:provider",
  rateLimit({
    windowMs: 60_000,
    limit: () => Number(process.env.WEBHOOK_RATE_LIMIT_MAX) || 120,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    handler: (req, res, next) => next(new AppError(429, "RATE_LIMITED", "Too many requests")),
  }),
  pay.webhook,
);

router.use(csrfProtect, authenticate);

router.get("/methods", pay.methods);
router.get("/", admin, pay.list);
router.get("/:id", pay.getPayment);
router.post("/:id/cancel", pay.cancel);
router.post("/:id/capture", pay.capture);
router.post("/:id/proof", validateBody(proofSchema), pay.requestProofUpload);
router.post("/:id/proof/complete", pay.completeProofUpload);
router.get("/:id/proof", admin, pay.proofAccess);
router.post("/:id/approve", admin, pay.approve);
router.post("/:id/reject", admin, validateBody(rejectSchema), pay.reject);
router.post("/:id/simulate", validateBody(simulateSchema), pay.simulate); // fake provider only, never in production

export default router;
