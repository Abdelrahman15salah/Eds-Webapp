import type { NextConfig } from "next";

// The browser talks to ONE address (the website). These paths are forwarded to the EDS API, so cookies, the CSRF
// token and file links all work without CORS. In production a reverse proxy does the same job.
const BACKEND = process.env.BACKEND_URL || "http://localhost:4000";
const API_PATHS = [
  "auth", "users", "courses", "modules", "materials", "sessions", "assignments", "submissions", "announcements",
  "notifications", "orders", "payments", "certificates", "enrollments", "settings", "admin", "analytics", "lab",
  "public", "audit-logs", "fake-storage",
];

const nextConfig: NextConfig = {
  async rewrites() {
    return API_PATHS.map((p) => ({ source: `/${p}/:path*`, destination: `${BACKEND}/${p}/:path*` }));
  },
};

export default nextConfig;
