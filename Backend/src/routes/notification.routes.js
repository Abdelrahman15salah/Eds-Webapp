import { Router } from "express";
import * as notifications from "../controllers/notification.controller.js";
import { authenticate, csrfProtect } from "../middleware/auth.js";

const router = Router();
router.use(csrfProtect, authenticate);

router.get("/", notifications.list); // ?unread=true&page=1&limit=20
router.get("/unread-count", notifications.unreadCount);
router.post("/read-all", notifications.markAllRead);
router.post("/:id/read", notifications.markRead);

export default router;
