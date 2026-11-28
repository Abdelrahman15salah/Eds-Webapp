// Usage: npm run check:mail -- you@example.com
// Sends ONE real test email through the SMTP settings in .env (the same code the app uses for sign-up and
// password-reset emails) and tells you in plain words what went wrong if it fails. Never prints the password.
import dotenv from "dotenv";
dotenv.config();
import nodemailer from "nodemailer";
import { config } from "../src/config/env.js";
import { renderEmail, siteUrl } from "../src/services/mail/template.js";

const to = process.argv[2];
if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
  console.log("Tell me where to send the test: npm run check:mail -- you@example.com");
  process.exit(1);
}
if (config.mail.driver !== "smtp") {
  console.log("Set MAIL_DRIVER=smtp and the SMTP_* and MAIL_FROM variables in .env first (see .env.example).");
  process.exit(1);
}

if (!config.frontendUrl) {
  console.log("FAIL  FRONTEND_URL is empty in .env. Emails link to the website, so every link in them (confirm email, reset password) would be broken.");
  console.log("      Set it to the website address, for example FRONTEND_URL=http://localhost:3000 while testing.");
  process.exit(1);
}

const { host, port, secure, user, pass, from } = config.mail;
console.log(`\nSending through ${host}:${port} as ${user}, from ${from}\n`);

const transport = nodemailer.createTransport({ host, port, secure, auth: { user, pass } });
try {
  await transport.verify();
  console.log("  PASS  the mail server accepted the login");
} catch (e) {
  const why =
    e.responseCode === 535 || /auth/i.test(e.message)
      ? "The login was refused. SMTP_USER and SMTP_PASS must be the SMTP login and SMTP key from the provider (for Brevo: the SMTP tab, not your account email and password)."
      : /ENOTFOUND|EAI_AGAIN/.test(e.code ?? "")
        ? "The server name was not found. Check SMTP_HOST."
        : /ETIMEDOUT|ECONNREFUSED|ECONNECTION/.test(e.code ?? "")
          ? "Could not connect. Check SMTP_HOST and SMTP_PORT (587 with SMTP_SECURE=false is the usual setting) and that your network allows outgoing mail."
          : e.message;
  console.log(`  FAIL  ${why}`);
  process.exit(1);
}

try {
  const mail = renderEmail({
    subject: "EDS test email",
    preheader: "If you can read this, the website can send email.",
    eyebrow: "Test",
    heading: "Email is working",
    paragraphs: ["If you can read this, the Exotic Dental Solutions website can send email.", "This is how the emails the site sends will look. You can ignore this message."],
    button: { label: "Open the website", url: siteUrl("/") },
    note: "The button above should open your website. If it does not, check FRONTEND_URL in .env.",
  });
  const info = await transport.sendMail({ from, to, ...mail });
  console.log(`  PASS  the provider accepted the email for ${to}  (${info.response ?? "ok"})`);
  console.log("\nNow check that inbox (and the spam folder). Accepted by the provider is not the same as delivered.");
  console.log(`If it never arrives, look in the provider's sending log. Sender used: ${from}\n`);
} catch (e) {
  const why = /sender|from|not (verified|valid|allowed)|domain/i.test(e.message)
    ? "The provider refused the sender address. MAIL_FROM must be an address you verified with the provider."
    : e.message;
  console.log(`  FAIL  ${why}`);
  process.exit(1);
}
