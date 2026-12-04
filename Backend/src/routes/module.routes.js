import { Router } from "express";
import * as modules from "../controllers/module.controller.js";
import * as materials from "../controllers/material.controller.js";
import * as sessions from "../controllers/session.controller.js";
import * as assignments from "../controllers/assignment.controller.js";
import * as certs from "../controllers/certificate.controller.js";
import { markCompleteSchema } from "../validators/certificate.validators.js";
import { authenticate, csrfProtect, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { setInstructorsSchema, updateModuleSchema } from "../validators/course.validators.js";
import { createMaterialSchema, reorderMaterialsSchema } from "../validators/material.validators.js";
import { createSessionSchema } from "../validators/session.validators.js";
import { createAssignmentSchema } from "../validators/assignment.validators.js";

const router = Router();

router.use(csrfProtect, authenticate);

router.get("/", requireRole("SuperAdmin", "Instructor"), modules.listMine);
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
// Assignments of a module, and a student's progress in it.
router.get("/:id/assignments", assignments.listModuleAssignments);
router.post("/:id/assignments", validateBody(createAssignmentSchema), assignments.createAssignment);
router.get("/:id/progress", assignments.myProgress);
// Instructors confirm a student finished the module (the way to finish one with no required assignments).
router.get("/:id/students", certs.listStudents);
router.get("/:id/completions", certs.listCompletions);
router.post("/:id/completions", validateBody(markCompleteSchema), certs.markComplete);
router.delete("/:id/completions/:userId", certs.unmarkComplete);
router.put("/:id/instructors", requireRole("SuperAdmin"), validateBody(setInstructorsSchema), modules.setModuleInstructors);
router.post("/:id/archive", requireRole("SuperAdmin"), modules.archiveModule);
router.post("/:id/restore", requireRole("SuperAdmin"), modules.restoreModule);
router.delete("/:id", requireRole("SuperAdmin"), modules.deleteModule);

export default router;
