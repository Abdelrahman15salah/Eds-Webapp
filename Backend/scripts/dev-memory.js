// Usage: npm run dev:memory
// Starts the API on http://localhost:4000 with a throwaway in-memory database and a few ready-made test accounts,
// so the frontend can be built and tried without touching your real database. Everything is lost when you stop it.
// Files go to the fake in-memory storage, emails are printed in this console, payments use the fake provider.
import dotenv from "dotenv";
dotenv.config();
import { MongoMemoryServer } from "mongodb-memory-server";

const mongod = await MongoMemoryServer.create();
Object.assign(process.env, {
  MONGODB_URI: mongod.getUri(),
  PORT: process.env.DEV_PORT || "4000",
  NODE_ENV: "development",
  FRONTEND_URL: process.env.DEV_FRONTEND_URL || "http://localhost:3000",
  CORS_ORIGINS: process.env.DEV_FRONTEND_URL || "http://localhost:3000",
  FRONTEND_SUCCESS_PATH: "/app",
  FRONTEND_LOGIN_PATH: "/signin",
  STORAGE_DRIVER: "fake",
  FAKE_STORAGE_BASE: "", // browser uploads and downloads work against the in-memory storage
  VIDEO_DRIVER: "fake",
  MAIL_DRIVER: "fake",
  PAYMENT_ONLINE_DRIVER: "fake",
  PAYMENT_PAYPAL_DRIVER: "fake",
  LOGIN_RATE_LIMIT_MAX: "1000",
  AUTH_RATE_LIMIT_MAX: "1000",
  MAIL_RATE_LIMIT_MAX: "1000",
});

await import("../index.js"); // connects, mounts the app and starts listening

const { User } = await import("../src/models/User.model.js");
const PASSWORD = "Passw0rdOk";
const accounts = [
  ["Admin Owner", "admin@eds.test", ["SuperAdmin"]],
  ["Dora Designer", "designer@eds.test", ["LabStaff"]],
  ["Ivy Instructor", "instructor@eds.test", ["Instructor"]],
  ["Sara Student", "student@eds.test", ["Student"]],
];
for (const [userName, email, roles] of accounts) {
  await User.create({ userName, email, roles, password: PASSWORD, emailVerified: true });
}
console.log("\nTest accounts (password for all: " + PASSWORD + ")");
for (const [name, email, roles] of accounts) console.log(`  ${email.padEnd(22)} ${roles.join(", ").padEnd(11)} ${name}`);
console.log("");

const stop = async () => {
  await mongod.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
