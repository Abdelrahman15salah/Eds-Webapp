import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { AppError } from "../utils/AppError.js";
import * as pub from "../controllers/public.controller.js";

const router = Router();

// No sign-in needed, so limit per IP.
router.use(
  rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: () => Number(process.env.PUBLIC_RATE_LIMIT_MAX) || 300,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    handler: (req, res, next) => next(new AppError(429, "RATE_LIMITED", "Too many requests, please slow down")),
  }),
);

router.get("/courses", pub.listCourses);
router.get("/courses/:idOrSlug", pub.getCourse);
router.get("/discount-tiers", pub.discountTiers);

export default router;
