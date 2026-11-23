import { Router } from "express";
import * as assignments from "../controllers/assignment.controller.js";
import * as submissions from "../controllers/submission.controller.js";
import { authenticate, csrfProtect } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { fileRequestSchema, gradeSchema, updateAssignmentSchema } from "../validators/assignment.validators.js";

// Creating and listing assignments live under /modules/:id/assignments.
const router = Router();
router.use(csrfProtect, authenticate);

router.get("/:id", assignments.getAssignment);
router.patch("/:id", validateBody(updateAssignmentSchema), assignments.updateAssignment);
router.post("/:id/archive", assignments.archiveAssignment);
router.post("/:id/restore", assignments.restoreAssignment);

// instructor case files
router.post("/:id/attachments", validateBody(fileRequestSchema), assignments.addAttachment);
router.post("/:id/attachments/:fileId/complete", assignments.completeAttachment);
router.delete("/:id/attachments/:fileId", assignments.removeAttachment);
router.get("/:id/attachments/:fileId/access", assignments.attachmentAccess);

// student: multiple choice
router.post("/:id/attempts", assignments.attemptMcq);

// student: dental files
router.post("/:id/submissions", submissions.startSubmission);
router.get("/:id/my-submissions", submissions.mySubmissions);

// instructor: everything handed in
router.get("/:id/submissions", submissions.listSubmissions);

export default router;
