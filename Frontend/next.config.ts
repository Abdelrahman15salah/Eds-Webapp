import type { NextConfig } from "next";

// The browser talks to ONE address (the website). These paths are forwarded to the EDS API, so cookies, the CSRF
// token and file links all work without CORS. In production a reverse proxy does the same job.
const BACKEND = process.env.BACKEND_URL || "http://localhost:4000";
const API_PATHS = [
  "auth", "users", "courses", "modules", "materials", "sessions", "assignments", "submissions", "announcements",
  "notifications", "orders", "payments", "certificates", "enrollments", "students", "settings", "admin", "analytics", "lab",
  "public", "audit-logs", "fake-storage", "fake-video",
];

// Headers every page is sent with. The Content-Security-Policy is deliberately limited to the rules that cannot break
// Next.js's own inline scripts: no framing, no plugins, no foreign form targets. A full script policy needs per-request nonces.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Content-Security-Policy", value: "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'" },
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  // the browser tests build into their own folder so they never disturb a running dev server
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // The brand pictures almost never change, so browsers keep them for a week instead of re-checking on every page.
      { source: "/brand/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
    ];
  },
  images: { minimumCacheTTL: 604800 },
  async rewrites() {
    return API_PATHS.map((p) => ({ source: `/${p}/:path*`, destination: `${BACKEND}/${p}/:path*` }));
  },
};

export default nextConfig;
