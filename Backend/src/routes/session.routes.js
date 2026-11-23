import { Router } from "express";
import * as sessions from "../controllers/session.controller.js";
import { authenticate, csrfProtect } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { updateSessionSchema } from "../validators/session.validators.js";

const router = Router();
router.use(csrfProtect, authenticate);

router.get("/", sessions.mySessions); // my calendar: ?when=upcoming|past|all
router.get("/:id", sessions.getSession);
router.patch("/:id", validateBody(updateSessionSchema), sessions.updateSession);
router.post("/:id/cancel", sessions.cancelSession);

export default router;
