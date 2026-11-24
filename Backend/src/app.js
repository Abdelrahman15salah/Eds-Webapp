import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import mongoose from "mongoose";
import swaggerUi from "swagger-ui-express";
import { openapi } from "./docs/openapi.js";
import { config } from "./config/env.js";
import authRoutes from "./routes/auth.routes.js";
import devStorageRoutes from "./routes/devStorage.routes.js";
import studentRoutes from "./routes/student.routes.js";
import devVideoRoutes from "./routes/devVideo.routes.js";
import publicRoutes from "./routes/public.routes.js";
import userRoutes from "./routes/user.routes.js";
import courseRoutes from "./routes/course.routes.js";
import auditRoutes from "./routes/audit.routes.js";
import moduleRoutes from "./routes/module.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import materialRoutes from "./routes/material.routes.js";
import sessionRoutes from "./routes/session.routes.js";
import assignmentRoutes from "./routes/assignment.routes.js";
import submissionRoutes from "./routes/submission.routes.js";
import certificateRoutes from "./routes/certificate.routes.js";
import announcementRoutes from "./routes/announcement.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import labRoutes from "./routes/lab.routes.js";
import paymentRoutes from "./routes/payment.routes.js";
import orderRoutes from "./routes/order.routes.js";
import enrollmentRoutes from "./routes/enrollment.routes.js";
import settingsRoutes from "./routes/settings.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import { trafficMiddleware } from "./services/traffic.service.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";

export const createApp = () => {
  const app = express();

  // Needed for correct req.ip (rate limiting) behind a reverse proxy.
  if (config.trustProxy) app.set("trust proxy", config.trustProxy);

  // Log method, path (NOT the query string: OAuth callbacks carry codes), status, time.
  morgan.token("safe-url", (req) => req.originalUrl.split("?")[0]);
  if (!config.isTest) {
    app.use(morgan(":method :safe-url :status :res[content-length] - :response-time ms"));
  }

  // API docs are mounted before helmet (Swagger UI needs inline scripts); off in production unless ENABLE_DOCS=true.
  if (!config.isProd || process.env.ENABLE_DOCS === "true") {
    app.get("/docs.json", (req, res) => res.json(openapi));
    app.use("/docs", swaggerUi.serve, swaggerUi.setup(openapi));
  }

  app.use(trafficMiddleware);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => {
        // Non-browser clients send no Origin header.
        if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
    }),
  );
  // A Lab case (many restoration groups plus notes) is larger than the 10 KB default. This parser must come first.
  app.use(["/lab", "/public/lab", "/assignments", "/modules"], express.json({ limit: "64kb" })); // long quizzes are bigger than 10 KB too
  app.use(express.json({ limit: "10kb" }));
  app.use(cookieParser());

  app.get("/", (req, res) => {
    res.json({ message: "Express server running with ES Modul-es" });
  });

  app.get("/health", (req, res) => {
    const dbUp = mongoose.connection.readyState === 1;
    res.status(dbUp ? 200 : 503).json({
      status: dbUp ? "ok" : "degraded",
      db: dbUp ? "up" : "down",
      uptime: Math.round(process.uptime()),
    });
  });

  app.use("/auth", authRoutes);
  // Development only: real upload and download against the in-memory fake storage (see scripts/dev-memory.js).
  if (!config.isProd && process.env.FAKE_STORAGE_BASE !== undefined) app.use("/fake-storage", devStorageRoutes);
  if (!config.isProd && process.env.FAKE_STORAGE_BASE !== undefined) app.use("/fake-video/tusupload", devVideoRoutes);
  app.use("/public", publicRoutes);
  app.use("/users", userRoutes);
  app.use("/courses", courseRoutes);
  app.use("/audit-logs", auditRoutes);
  app.use("/modules", moduleRoutes);
  app.use("/materials", materialRoutes);
  app.use("/sessions", sessionRoutes);
  app.use("/assignments", assignmentRoutes);
  app.use("/submissions", submissionRoutes);
  app.use("/certificates", certificateRoutes);
  app.use("/announcements", announcementRoutes);
  app.use("/notifications", notificationRoutes);
  app.use("/orders", orderRoutes);
  app.use("/payments", paymentRoutes);
  app.use("/lab", labRoutes);
  app.use("/enrollments", enrollmentRoutes);
  app.use("/students", studentRoutes);
  app.use("/settings", settingsRoutes);
  app.use("/admin", adminRoutes);
  app.use("/analytics", analyticsRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
};
