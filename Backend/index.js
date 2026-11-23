import dotenv from "dotenv";
dotenv.config();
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
