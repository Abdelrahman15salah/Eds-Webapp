import nodemailer from "nodemailer";
import { config } from "../../config/env.js";

// Works with any SMTP provider (Brevo, Gmail workspace, Mailgun SMTP, ...).
let transport;
const getTransport = () =>
  (transport ??= nodemailer.createTransport({
    host: config.mail.host,
    port: config.mail.port,
    secure: config.mail.secure, // true for port 465
    auth: { user: config.mail.user, pass: config.mail.pass },
  }));

export const smtpMailer = {
  name: "smtp",
  async send({ to, subject, text, html, attachments }) {
    await getTransport().sendMail({ from: config.mail.from, to, subject, text, html, attachments });
  },
};
