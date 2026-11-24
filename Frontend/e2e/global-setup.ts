import { execFileSync } from "node:child_process";

// Runs once, after both servers are up: puts a demo course, a quiz, a case-work assignment and a live session into the
// throwaway database (the same script used for development).
export default function globalSetup() {
  execFileSync("node", ["scripts/seed-demo.js"], { cwd: "../Backend", env: { ...process.env, API: "http://localhost:4100" }, stdio: "pipe" });
}
