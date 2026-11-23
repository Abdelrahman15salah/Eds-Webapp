import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { AppError } from "../utils/AppError.js";
import * as certs from "../controllers/certificate.controller.js";
import { authenticate, csrfProtect, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { revokeSchema } from "../validators/certificate.validators.js";

const router = Router();
const admin = requireRole("SuperAdmin");

// Public check of a certificate code. Limited per IP so codes cannot be guessed in bulk.
const verifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: () => Number(process.env.CERT_VERIFY_RATE_LIMIT_MAX) || 60,
  standardHeaders: false,
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(req.ip),
  handler: (req, res, next) => next(new AppError(429, "RATE_LIMITED", "Too many requests, please slow down")),
});
router.get("/verify/:code", verifyLimiter, certs.verify);

router.use(csrfProtect, authenticate);

router.get("/me", certs.myCertificates);
router.get("/", admin, certs.listCertificates);
router.get("/:id", certs.getCertificate);
router.get("/:id/pdf", certs.downloadPdf);
router.post("/:id/approve", admin, certs.approve);
router.post("/:id/revoke", admin, validateBody(revokeSchema), certs.revoke);
router.post("/:id/reinstate", admin, certs.reinstate);

export default router;
