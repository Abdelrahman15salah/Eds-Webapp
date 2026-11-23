const ok = (desc, data) => ({
  description: desc,
  content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, data } } } },
});
const err = { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
const body = (properties, required = Object.keys(properties)) => ({
  required: true,
  content: { "application/json": { schema: { type: "object", required, properties } } },
});
const str = { type: "string" };
const userRef = { type: "object", properties: { user: { $ref: "#/components/schemas/User" } } };
const csrf = [{ cookieAuth: [] }];
const idParam = { name: "id", in: "path", required: true, schema: str };

export const openapi = {
  openapi: "3.0.3",
  info: { title: "EDS Backend API", version: "1.0.0" },
  components: {
    securitySchemes: {
      cookieAuth: { type: "apiKey", in: "cookie", name: "access_token" },
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          success: { type: "boolean", example: false },
          error: { type: "object", properties: { code: str, message: str, details: { type: "array", items: { type: "object" } } } },
        },
      },
      User: {
        type: "object",
        properties: {
          id: str, name: str, email: str,
          roles: { type: "array", items: { type: "string", enum: ["Student", "Instructor", "SuperAdmin", "LabStaff"] } },
          phoneNumber: { type: "string", nullable: true },
          isActive: { type: "boolean" },
          authProviders: { type: "array", items: str },
          emailVerified: { type: "boolean" },
          createdAt: str, updatedAt: str,
        },
      },
    },
  },
  paths: {
    "/health": { get: { tags: ["System"], summary: "Liveness + database status", responses: { 200: { description: "OK" }, 503: { description: "Database down" } } } },
    "/auth/register": { post: { tags: ["Auth"], summary: "Register", requestBody: body({ name: str, email: str, password: str }), responses: { 201: ok("Created", userRef), 400: err, 409: err } } },
    "/auth/login": { post: { tags: ["Auth"], summary: "Login (sets cookies)", requestBody: body({ email: str, password: str }), responses: { 200: ok("OK", userRef), 401: err, 429: err } } },
    "/auth/refresh": { post: { tags: ["Auth"], summary: "Rotate refresh token (needs X-CSRF-Token)", responses: { 200: ok("OK", userRef), 401: err, 403: err } } },
    "/auth/logout": { post: { tags: ["Auth"], summary: "Log out this session", responses: { 200: { description: "OK" } } } },
    "/auth/logout-all": { post: { tags: ["Auth"], summary: "Log out every session", security: csrf, responses: { 200: { description: "OK" }, 401: err } } },
    "/auth/me": {
      get: { tags: ["Auth"], summary: "Current user", security: csrf, responses: { 200: ok("OK", userRef), 401: err } },
      patch: { tags: ["Auth"], summary: "Update own name / phone", security: csrf, requestBody: body({ name: str, phoneNumber: { type: "string", nullable: true } }, []), responses: { 200: ok("OK", userRef), 400: err, 401: err } },
    },
    "/auth/change-password": { post: { tags: ["Auth"], summary: "Change password; signs out other sessions", security: csrf, requestBody: body({ currentPassword: str, newPassword: str }), responses: { 200: { description: "OK" }, 400: err, 403: err } } },
    "/auth/google": { get: { tags: ["Auth"], summary: "Start Google sign-in (redirect)", responses: { 302: { description: "Redirect to Google" } } } },
    "/auth/google/callback": { get: { tags: ["Auth"], summary: "Google OAuth callback", responses: { 200: { description: "Signed in" }, 302: { description: "Redirect to frontend" }, 400: err, 409: err } } },
    "/courses": {
      get: { tags: ["Courses"], summary: "List courses (students: published only)", security: csrf, parameters: [
        { name: "status", in: "query", schema: str, description: "Staff only" },
        { name: "category", in: "query", schema: str },
        { name: "search", in: "query", schema: str },
        { name: "page", in: "query", schema: { type: "integer" } },
        { name: "limit", in: "query", schema: { type: "integer" } },
        { name: "sort", in: "query", schema: str },
      ], responses: { 200: { description: "OK" } } },
      post: { tags: ["Courses"], summary: "Create course (SuperAdmin). price is integer piasters (100 = 1 EGP)", security: csrf, requestBody: body({ title: str, description: str, category: str, price: { type: "integer" }, instructors: { type: "array", items: str }, status: str }, ["title", "price"]), responses: { 201: { description: "Created" }, 400: err, 403: err } },
    },
    "/courses/{id}": {
      get: { tags: ["Courses"], summary: "Course with its modules", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 404: err } },
      patch: { tags: ["Courses"], summary: "Update course (SuperAdmin)", security: csrf, parameters: [idParam], requestBody: body({ title: str, description: str, category: str, price: { type: "integer" }, status: str }, []), responses: { 200: { description: "OK" }, 403: err } },
    },
    "/courses/{id}/archive": { post: { tags: ["Courses"], summary: "Archive course (SuperAdmin). Never hard-deleted.", security: csrf, parameters: [idParam], responses: { 200: { description: "Archived" }, 403: err, 409: err } } },
    "/courses/{id}/restore": { post: { tags: ["Courses"], summary: "Restore archived course as draft (SuperAdmin)", security: csrf, parameters: [idParam], responses: { 200: { description: "Restored" }, 403: err, 409: err } } },
    "/modules/{id}/archive": { post: { tags: ["Modules"], summary: "Archive module (SuperAdmin)", security: csrf, parameters: [idParam], responses: { 200: { description: "Archived" }, 403: err, 409: err } } },
    "/modules/{id}/restore": { post: { tags: ["Modules"], summary: "Restore archived module as draft (SuperAdmin)", security: csrf, parameters: [idParam], responses: { 200: { description: "Restored" }, 403: err, 409: err } } },
    "/admin/dashboard": { get: { tags: ["Dashboard"], summary: "Everything for the admin dashboard: server, traffic, users, catalog, recent activity (SuperAdmin). ?days=1..90", security: csrf, responses: { 200: { description: "OK" }, 403: err } } },
    "/admin/server": { get: { tags: ["Dashboard"], summary: "Live server health: uptime, memory, CPU, database (SuperAdmin)", security: csrf, responses: { 200: { description: "OK" }, 403: err } } },
    "/admin/traffic": { get: { tags: ["Dashboard"], summary: "Visits and API traffic with daily series and top pages (SuperAdmin). ?days=1..90", security: csrf, responses: { 200: { description: "OK" }, 403: err } } },
    "/analytics/visit": { post: { tags: ["Dashboard"], summary: "Public: frontend reports a page view once per navigation", requestBody: body({ path: str }), responses: { 202: { description: "Recorded" }, 400: err, 429: err } } },
    "/settings/discount-tiers": {
      get: { tags: ["Orders"], summary: "Multi-module discount tiers [{minModules, percent}]", security: csrf, responses: { 200: { description: "OK" } } },
      put: { tags: ["Orders"], summary: "Replace discount tiers (SuperAdmin)", security: csrf, requestBody: body({ tiers: { type: "array", items: { type: "object" } } }), responses: { 200: { description: "OK" }, 400: err, 403: err } },
    },
    "/orders/quote": { post: { tags: ["Orders"], summary: "Price a cart without creating an order (Student). Items: {courseId} or {moduleId}; one currency per order", security: csrf, requestBody: body({ items: { type: "array", items: { type: "object" } } }), responses: { 200: { description: "OK" }, 400: err, 409: err } } },
    "/orders": {
      post: { tags: ["Orders"], summary: "Create an order (Student). Total 0 is paid immediately", security: csrf, requestBody: body({ items: { type: "array", items: { type: "object" } } }), responses: { 201: { description: "Created" }, 400: err, 403: err, 409: err } },
      get: { tags: ["Orders"], summary: "Own orders (SuperAdmin: all). Filters: status, user, currency, page, limit", security: csrf, responses: { 200: { description: "OK" } } },
    },
    "/orders/{id}": { get: { tags: ["Orders"], summary: "Get an order (owner or SuperAdmin)", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 404: err } } },
    "/orders/{id}/cancel": { post: { tags: ["Orders"], summary: "Cancel a pending order (owner or SuperAdmin)", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 409: err } } },
    "/orders/{id}/pay": { post: { tags: ["Orders"], summary: "Mark paid and create enrollments (SuperAdmin)", security: csrf, parameters: [idParam], requestBody: body({ method: str, reference: str }, ["method"]), responses: { 200: { description: "OK" }, 409: err } } },
    "/enrollments/me": { get: { tags: ["Enrollments"], summary: "My active enrollments", security: csrf, responses: { 200: { description: "OK" } } } },
    "/enrollments": {
      get: { tags: ["Enrollments"], summary: "All enrollments (SuperAdmin). Filters: userId, courseId, status, source", security: csrf, responses: { 200: { description: "OK" } } },
      post: { tags: ["Enrollments"], summary: "Grant access without an order (SuperAdmin). Body: userId + courseId or moduleId", security: csrf, requestBody: body({ userId: str, courseId: str, moduleId: str }, ["userId"]), responses: { 201: { description: "Created" }, 400: err, 409: err } },
    },
    "/enrollments/{id}/revoke": { post: { tags: ["Enrollments"], summary: "Revoke access (SuperAdmin)", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 404: err } } },
    "/modules/{id}/materials": {
      get: { tags: ["Materials"], summary: "List a module's materials (students: published and verified only; needs enrollment)", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 403: err } },
      post: { tags: ["Materials"], summary: "Create a material and get a signed upload link (SuperAdmin or assigned instructor). Files up to 50 MB, videos up to 500 MB", security: csrf, parameters: [idParam], requestBody: body({ title: str, kind: { type: "string", enum: ["file", "video"] }, fileName: str, mimeType: str, size: { type: "integer" }, allowDownload: { type: "boolean" } }, ["title", "kind", "fileName", "mimeType", "size"]), responses: { 201: { description: "Created, with upload instructions" }, 400: err, 403: err } },
    },
    "/modules/{id}/materials/order": { put: { tags: ["Materials"], summary: "Reorder materials (list every material once)", security: csrf, parameters: [idParam], requestBody: body({ materialIds: { type: "array", items: str } }), responses: { 200: { description: "OK" }, 400: err } } },
    "/materials/{id}": {
      get: { tags: ["Materials"], summary: "Get a material", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 403: err, 404: err } },
      patch: { tags: ["Materials"], summary: "Edit title/description/status (only verified uploads can be published)", security: csrf, parameters: [idParam], requestBody: body({ title: str, description: str, status: str, allowDownload: { type: "boolean" } }, []), responses: { 200: { description: "OK" }, 409: err } },
      delete: { tags: ["Materials"], summary: "Discard an unverified upload", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 409: err } },
    },
    "/materials/{id}/access": { get: { tags: ["Materials"], summary: "How to view a material. Students: page images (view-only PDF), inline image link or signed video player, each with a watermark; or a download link only when allowDownload is true. Staff: download link", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 403: err, 409: err } } },
    "/materials/{id}/pages": { get: { tags: ["Materials"], summary: "Signed page images of a view-only PDF. ?from=1&to=20 (max 50 per call). Includes the watermark text for students", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 409: err } } },
    "/materials/{id}/upload-url": { post: { tags: ["Materials"], summary: "New upload link for a pending or failed upload", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 409: err } } },
    "/materials/{id}/complete": { post: { tags: ["Materials"], summary: "Verify the finished upload (size and content type)", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 409: err, 422: err } } },
    "/materials/{id}/archive": { post: { tags: ["Materials"], summary: "Archive a material", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 409: err } } },
    "/materials/{id}/restore": { post: { tags: ["Materials"], summary: "Restore an archived material as a draft", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 409: err } } },
    "/courses/{id}/thumbnail": {
      post: { tags: ["Courses"], summary: "Request a signed upload link for the course thumbnail (SuperAdmin, images up to 5 MB)", security: csrf, parameters: [idParam], requestBody: body({ fileName: str, mimeType: str, size: { type: "integer" } }), responses: { 200: { description: "OK" }, 400: err } },
      delete: { tags: ["Courses"], summary: "Remove the course thumbnail (SuperAdmin)", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 404: err } },
    },
    "/courses/{id}/thumbnail/complete": { post: { tags: ["Courses"], summary: "Verify the uploaded thumbnail and make it live (SuperAdmin)", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 409: err, 422: err } } },
    "/modules/{id}/sessions": {
      get: { tags: ["Sessions"], summary: "A module's live sessions. ?when=upcoming|past|all (needs enrollment, or assigned instructor / SuperAdmin)", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 403: err } },
      post: { tags: ["Sessions"], summary: "Schedule a session (SuperAdmin or assigned instructor). Notifies the module's students and schedules 24h and 1h reminders", security: csrf, parameters: [idParam], requestBody: body({ title: str, description: str, startsAt: { type: "string", format: "date-time" }, durationMin: { type: "integer" }, meetUrl: str }, ["title", "startsAt", "durationMin", "meetUrl"]), responses: { 201: { description: "Created" }, 400: err, 403: err } },
    },
    "/sessions": { get: { tags: ["Sessions"], summary: "My calendar: every session I can attend or run. ?when=upcoming|past|all", security: csrf, responses: { 200: { description: "OK" } } } },
    "/sessions/{id}": {
      get: { tags: ["Sessions"], summary: "Get a session (includes the meeting link)", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 403: err } },
      patch: { tags: ["Sessions"], summary: "Edit a session. Changing the time re-schedules reminders; time, duration or link changes notify students", security: csrf, parameters: [idParam], requestBody: body({ title: str, startsAt: { type: "string", format: "date-time" }, durationMin: { type: "integer" }, meetUrl: str }, []), responses: { 200: { description: "OK" }, 409: err } },
    },
    "/sessions/{id}/cancel": { post: { tags: ["Sessions"], summary: "Cancel a session and notify students", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 409: err } } },
    "/courses/{id}/announcements": {
      get: { tags: ["Announcements"], summary: "A course's announcements (students: course-wide plus modules they own). ?moduleId&status=published|archived&page&limit", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 403: err } },
      post: { tags: ["Announcements"], summary: "Post an announcement (SuperAdmin or the course's instructor). Optional moduleId limits it to one module. Notifies the audience", security: csrf, parameters: [idParam], requestBody: body({ title: str, body: str, moduleId: str }, ["title", "body"]), responses: { 201: { description: "Created" }, 403: err } },
    },
    "/announcements/{id}": { patch: { tags: ["Announcements"], summary: "Edit an announcement (does not notify again)", security: csrf, parameters: [idParam], requestBody: body({ title: str, body: str }, []), responses: { 200: { description: "OK" }, 409: err } } },
    "/announcements/{id}/archive": { post: { tags: ["Announcements"], summary: "Archive an announcement", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 409: err } } },
    "/notifications": { get: { tags: ["Notifications"], summary: "My notifications, newest first. ?unread=true&page&limit. Includes unreadCount", security: csrf, responses: { 200: { description: "OK" } } } },
    "/notifications/unread-count": { get: { tags: ["Notifications"], summary: "Number of unread notifications", security: csrf, responses: { 200: { description: "OK" } } } },
    "/notifications/read-all": { post: { tags: ["Notifications"], summary: "Mark all my notifications read", security: csrf, responses: { 200: { description: "OK" } } } },
    "/notifications/{id}/read": { post: { tags: ["Notifications"], summary: "Mark one notification read", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 404: err } } },
    "/audit-logs": { get: { tags: ["Audit"], summary: "Audit trail (SuperAdmin). Filters: entityType, entityId, actor, action, page, limit", security: csrf, responses: { 200: { description: "OK" }, 403: err } } },
    "/courses/{id}/instructors": { put: { tags: ["Courses"], summary: "Replace course instructors (SuperAdmin)", security: csrf, parameters: [idParam], requestBody: body({ instructors: { type: "array", items: str } }), responses: { 200: { description: "OK" }, 400: err } } },
    "/courses/{id}/modules": {
      get: { tags: ["Modules"], summary: "List a course's modules in order", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" } } },
      post: { tags: ["Modules"], summary: "Create module (SuperAdmin); appended at the end", security: csrf, parameters: [idParam], requestBody: body({ title: str, description: str, price: { type: "integer" }, isRequired: { type: "boolean" }, instructors: { type: "array", items: str }, status: str }, ["title", "price"]), responses: { 201: { description: "Created" }, 400: err, 403: err } },
    },
    "/courses/{id}/modules/order": { put: { tags: ["Modules"], summary: "Reorder modules (list every module id exactly once)", security: csrf, parameters: [idParam], requestBody: body({ moduleIds: { type: "array", items: str } }), responses: { 200: { description: "OK" }, 400: err } } },
    "/modules/{id}": {
      get: { tags: ["Modules"], summary: "Get module", security: csrf, parameters: [idParam], responses: { 200: { description: "OK" }, 404: err } },
      patch: { tags: ["Modules"], summary: "Update module. SuperAdmin: any field. Assigned instructor: title/description only", security: csrf, parameters: [idParam], requestBody: body({ title: str, description: str, price: { type: "integer" }, isRequired: { type: "boolean" }, status: str }, []), responses: { 200: { description: "OK" }, 403: err } },
    },
    "/modules/{id}/instructors": { put: { tags: ["Modules"], summary: "Replace module instructors (SuperAdmin)", security: csrf, parameters: [idParam], requestBody: body({ instructors: { type: "array", items: str } }), responses: { 200: { description: "OK" }, 400: err } } },
    "/users": { get: { tags: ["Users (SuperAdmin)"], summary: "List users", security: csrf, parameters: [
      { name: "role", in: "query", schema: str, description: "Comma separated roles; matches users holding any of them" },
      { name: "isActive", in: "query", schema: { type: "boolean" } },
      { name: "search", in: "query", schema: str },
      { name: "page", in: "query", schema: { type: "integer" } },
      { name: "limit", in: "query", schema: { type: "integer" } },
      { name: "sort", in: "query", schema: str },
    ], responses: { 200: { description: "OK" }, 403: err } } },
    "/users/{id}": {
      get: { tags: ["Users (SuperAdmin)"], summary: "Get user", security: csrf, parameters: [idParam], responses: { 200: ok("OK", userRef), 404: err } },
      patch: { tags: ["Users (SuperAdmin)"], summary: "Update roles (replaces the list) / active status / profile", security: csrf, parameters: [idParam], requestBody: body({ roles: { type: "array", items: str }, isActive: { type: "boolean" }, name: str, phoneNumber: { type: "string", nullable: true } }, []), responses: { 200: ok("OK", userRef), 403: err, 404: err } },
      delete: { tags: ["Users (SuperAdmin)"], summary: "Permanently delete user", security: csrf, parameters: [idParam], responses: { 200: { description: "Deleted" }, 403: err, 404: err } },
    },
  },
};
