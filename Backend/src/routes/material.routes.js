import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { AppError } from "../utils/AppError.js";
import * as materials from "../controllers/material.controller.js";
import { authenticate, csrfProtect } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { updateMaterialSchema } from "../validators/material.validators.js";

const router = Router();
router.use(csrfProtect, authenticate);

// Slows anyone trying to scrape a whole course: counted per signed-in user.
const viewLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: () => Number(process.env.MATERIAL_VIEW_RATE_LIMIT_MAX) || 300,
  standardHeaders: false,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user ? String(req.user._id) : ipKeyGenerator(req.ip)),
  handler: (req, res, next) => next(new AppError(429, "RATE_LIMITED", "Too many requests, please slow down")),
});

// Rights (manage / view) depend on the module, so they are checked in the controller.
router.get("/:id", materials.getMaterial);
router.get("/:id/access", viewLimiter, materials.getAccess); // how to view or download this material
router.get("/:id/pages", viewLimiter, materials.getPages); // signed page images of a view-only PDF
router.get("/:id/pages/:n/image", viewLimiter, materials.getPageImage); // one stamped page
router.get("/:id/image", viewLimiter, materials.getImage); // a view-only image, stamped
router.get("/:id/download", viewLimiter, materials.downloadFile); // a downloadable PDF or image, stamped
router.patch("/:id", validateBody(updateMaterialSchema), materials.updateMaterial);
router.post("/:id/upload-url", materials.reissueUpload);
router.post("/:id/complete", materials.completeUpload);
router.post("/:id/archive", materials.archiveMaterial);
router.post("/:id/restore", materials.restoreMaterial);
router.delete("/:id", materials.discardUpload); // only for unverified uploads

export default router;
