import { Router } from "express";
import * as submissions from "../controllers/submission.controller.js";
import { authenticate, csrfProtect, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { fileRequestSchema, gradeSchema } from "../validators/assignment.validators.js";

const router = Router();
router.use(csrfProtect, authenticate);

router.get("/", requireRole("SuperAdmin", "Instructor"), submissions.listWaiting);
router.get("/:id", submissions.getSubmission);
router.post("/:id/files", validateBody(fileRequestSchema), submissions.addFile);
router.post("/:id/files/:fileId/complete", submissions.completeFile);
router.delete("/:id/files/:fileId", submissions.removeFile);
router.get("/:id/files/:fileId/access", submissions.fileAccess);
router.post("/:id/submit", submissions.submit);
router.post("/:id/reopen", submissions.reopen);
router.post("/:id/grade", validateBody(gradeSchema), submissions.grade);

export default router;
