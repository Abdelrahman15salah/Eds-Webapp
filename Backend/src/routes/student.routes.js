import { Router } from "express";
import * as students from "../controllers/student.controller.js";
import { authenticate, csrfProtect, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(csrfProtect, authenticate);
router.get("/:id", requireRole("SuperAdmin", "Instructor"), students.getStudent);

export default router;
