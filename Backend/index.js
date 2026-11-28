import dotenv from "dotenv";
dotenv.config();

// Links in emails (confirm your email, reset your password) are built from FRONTEND_URL. Without it they have no address and
// every one of them is broken, so refuse to start rather than send them.
if (process.env.MAIL_DRIVER === "smtp" && !process.env.FRONTEND_URL) {
  console.error("FRONTEND_URL is empty but MAIL_DRIVER=smtp. Set FRONTEND_URL in .env to the address of the website (for example http://localhost:3000 while testing), because emails link to it.");
  process.exit(1);
}

import { connectDB } from "./src/config/db.js";
import { createApp } from "./src/app.js";
import { startScheduler } from "./src/services/scheduler.service.js";

const PORT = process.env.PORT;
await connectDB();
const app = createApp();

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
  if (startScheduler()) console.log("Background jobs started (reminders, emails)");
});
