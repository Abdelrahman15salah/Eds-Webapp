// Usage: npm run preview:mail
// Writes the site's emails as web pages into Backend/email-previews/ so you can look at them in a browser
// without sending anything. Open the .html files. (In a real email the logo travels inside the message.)
import dotenv from "dotenv";
dotenv.config();
process.env.MAIL_DRIVER = "fake"; // never sends
process.env.FRONTEND_URL ||= "https://your-site.example";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fakeMailer } from "../src/services/mail/index.js";
import { sendVerificationEmail, sendResetEmail, sendPasswordChangedEmail } from "../src/services/authToken.service.js";
import { renderNotificationEmail } from "../src/services/notification.service.js";

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "email-previews");
fs.mkdirSync(out, { recursive: true });

const user = { userName: "Dr. Mona Ahmed", email: "mona@example.com" };
await sendVerificationEmail(user, "sample-token-123");
await sendResetEmail(user, "sample-token-456");
await sendPasswordChangedEmail(user);
fakeMailer.outbox.push(
  renderNotificationEmail({
    title: "Live session tomorrow: Margin design workshop",
    body: "Your live session starts tomorrow at 21:00.",
    emailText: "Your live session \"Margin design workshop\" starts tomorrow at 21:00 (Cairo time).\n\nJoin here: https://meet.example.com/margins\n\nBring a prepared molar if you can.",
  }),
);

const logo = "data:image/png;base64," + fs.readFileSync(new URL("../src/assets/email-logo.png", import.meta.url)).toString("base64");
const names = ["1-confirm-email", "2-reset-password", "3-password-changed", "4-notification"];
fakeMailer.outbox.forEach((m, i) => {
  fs.writeFileSync(path.join(out, `${names[i]}.html`), m.html.replace("cid:eds-logo", logo));
  fs.writeFileSync(path.join(out, `${names[i]}.txt`), `Subject: ${m.subject}\n\n${m.text}\n`);
});
console.log(`\nWrote ${fakeMailer.outbox.length} previews to ${out}\nOpen the .html files in a browser.\n`);
