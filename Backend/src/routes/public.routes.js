import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { AppError } from "../utils/AppError.js";
import express from "express";
import * as pub from "../controllers/public.controller.js";
import * as lab from "../controllers/lab.controller.js";
import { validateBody } from "../middleware/validate.js";
import { quoteSchema } from "../validators/lab.validators.js";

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
router.get("/geo", pub.geo);
// The Lab form needs the tooth chart, services and prices before anyone signs in.
router.get("/lab/catalog", lab.catalog);
router.post("/lab/quote", express.json({ limit: "20kb" }), validateBody(quoteSchema), lab.quote);

export default router;
