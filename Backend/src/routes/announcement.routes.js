import { Router } from "express";
import * as announcements from "../controllers/announcement.controller.js";
import { authenticate, csrfProtect } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { updateAnnouncementSchema } from "../validators/session.validators.js";

const router = Router();
router.use(csrfProtect, authenticate);

// Creating and listing live under /courses/:id/announcements.
router.patch("/:id", validateBody(updateAnnouncementSchema), announcements.updateAnnouncement);
router.post("/:id/archive", announcements.archiveAnnouncement);

export default router;
