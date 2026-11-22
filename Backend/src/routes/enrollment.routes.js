import { Router } from "express";
import * as enrollments from "../controllers/enrollment.controller.js";
import { authenticate, csrfProtect, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(csrfProtect, authenticate);

router.get("/me", enrollments.mine);
router.get("/", requireRole("SuperAdmin"), enrollments.list);
router.post("/", requireRole("SuperAdmin"), enrollments.grant);
router.post("/:id/revoke", requireRole("SuperAdmin"), enrollments.revoke);

export default router;
