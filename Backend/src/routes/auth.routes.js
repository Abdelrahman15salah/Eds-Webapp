import { Router } from "express";
import * as auth from "../controllers/auth.controller.js";
import { authenticate, csrfProtect } from "../middleware/auth.js";
import { authLimiter, loginAccountLimiter, loginIpLimiter, mailLimiter } from "../middleware/rateLimit.js";
import { validateBody } from "../middleware/validate.js";
import {
  emailOnlySchema,
  resetPasswordSchema,
  tokenSchema,
  changePasswordSchema,
  loginSchema,
  registerSchema,
  updateMeSchema,
} from "../validators/auth.validators.js";

const router = Router();

router.use(authLimiter);

router.post("/register", validateBody(registerSchema), auth.register);
router.post(
  "/login",
  validateBody(loginSchema),
  loginIpLimiter,
  loginAccountLimiter,
  auth.login,
);
router.post("/verify-email", validateBody(tokenSchema), auth.verifyEmail);
router.post("/resend-verification", mailLimiter, validateBody(emailOnlySchema), auth.resendVerification);
router.post("/forgot-password", mailLimiter, validateBody(emailOnlySchema), auth.forgotPassword);
router.post("/reset-password", validateBody(resetPasswordSchema), auth.resetPassword);
router.post("/refresh", csrfProtect, auth.refresh);
router.post("/logout", csrfProtect, auth.logout);
router.get("/me", authenticate, auth.me);
router.patch("/me", csrfProtect, authenticate, validateBody(updateMeSchema), auth.updateMe);
router.post("/logout-all", csrfProtect, authenticate, auth.logoutAll);
router.post(
  "/change-password",
  csrfProtect,
  authenticate,
  loginIpLimiter,
  validateBody(changePasswordSchema),
  auth.changePassword,
);

router.get("/google", auth.googleStart);
router.get("/google/callback", auth.googleCallback);

export default router;
