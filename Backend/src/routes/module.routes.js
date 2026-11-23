import { Router } from "express";
import * as modules from "../controllers/module.controller.js";
import * as materials from "../controllers/material.controller.js";
import * as sessions from "../controllers/session.controller.js";
import { authenticate, csrfProtect, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { setInstructorsSchema, updateModuleSchema } from "../validators/course.validators.js";
import { createMaterialSchema, reorderMaterialsSchema } from "../validators/material.validators.js";
import { createSessionSchema } from "../validators/session.validators.js";

const router = Router();

router.use(csrfProtect, authenticate);

router.get("/:id", modules.getModule);
// SuperAdmin: any field. Instructor: title/description of modules they are assigned to (checked in controller).
router.patch(
  "/:id",
  requireRole("SuperAdmin", "Instructor"),
  validateBody(updateModuleSchema),
  modules.updateModule,
);
// Materials of a module. Assigned instructors and SuperAdmin manage; enrolled students read.
router.get("/:id/materials", materials.listMaterials);
router.post("/:id/materials", validateBody(createMaterialSchema), materials.createMaterial);
router.put("/:id/materials/order", validateBody(reorderMaterialsSchema), materials.reorderMaterials);
// Live sessions of a module. Assigned instructors and SuperAdmin schedule; enrolled students attend.
router.get("/:id/sessions", sessions.listModuleSessions);
router.post("/:id/sessions", validateBody(createSessionSchema), sessions.createSession);
router.put("/:id/instructors", requireRole("SuperAdmin"), validateBody(setInstructorsSchema), modules.setModuleInstructors);
router.post("/:id/archive", requireRole("SuperAdmin"), modules.archiveModule);
router.post("/:id/restore", requireRole("SuperAdmin"), modules.restoreModule);

export default router;
