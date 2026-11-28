import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { config } from "../../config/env.js";

// The look of every email the site sends: dark purple and gold like the website, one column, big button.
// Written with tables and inline styles because email programs ignore most modern CSS. The logo travels inside the
// email (an inline attachment), so it shows even when the site is not on the internet yet and does not depend on a picture host.

const LOGO_PATH = fileURLToPath(new URL("../../assets/email-logo.png", import.meta.url));
const FONT = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const lines = (s) => esc(s).replace(/\n/g, "<br>");

export const logoAttachment = () => (fs.existsSync(LOGO_PATH) ? [{ filename: "eds-logo.png", path: LOGO_PATH, cid: "eds-logo" }] : []);

// Where "open the site" buttons go. Empty when FRONTEND_URL is not set, in which case no button is drawn.
export const siteUrl = (path = "") => (config.frontendUrl ? `${config.frontendUrl}${path}` : "");

/**
 * @param {object} o
 * @param {string} o.subject      the email subject (also the hidden preview line when no preheader is given)
 * @param {string} [o.preheader]  the grey preview text shown beside the subject in an inbox
 * @param {string} [o.eyebrow]    small gold label above the heading, e.g. "Your account"
 * @param {string} o.heading
 * @param {string[]} [o.paragraphs]  plain text, "\n" makes a line break
 * @param {{label: string, url: string}} [o.button]
 * @param {string} [o.note]       small grey text under the button (for example the link expiry)
 * @param {boolean} [o.unsubscribe]  add the line about switching notification emails off (for notifications, not security emails)
 * @returns {{ subject: string, text: string, html: string, attachments: object[] }}
 */
export const renderEmail = ({ subject, preheader, eyebrow, heading, paragraphs = [], button, note, unsubscribe = false }) => {
  const attachments = logoAttachment();
  const logo = attachments.length
    ? `<img src="cid:eds-logo" width="180" alt="Exotic Dental Solutions" style="display:block;margin:0 auto;border:0;height:auto;max-width:180px;">`
    : `<span style="font-family:${FONT};font-size:18px;font-weight:800;letter-spacing:3px;color:#d8b46a;text-transform:uppercase;">Exotic Dental Solutions</span>`;

  const body = paragraphs
    .map((p) => `<p style="margin:0 0 16px 0;font-family:${FONT};font-size:16px;line-height:1.65;color:#d9d1dd;">${lines(p)}</p>`)
    .join("");

  const cta = button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 8px 0;"><tr>
        <td align="center" bgcolor="#d8b46a" style="border-radius:999px;background-color:#d8b46a;">
          <a href="${esc(button.url)}" target="_blank" style="display:inline-block;padding:15px 34px;font-family:${FONT};font-size:13px;font-weight:700;letter-spacing:2px;text-transform:uppercase;text-decoration:none;color:#1a0d22;border-radius:999px;">${esc(button.label)}</a>
        </td></tr></table>
       <p style="margin:18px 0 0 0;font-family:${FONT};font-size:13px;line-height:1.6;color:#9a90a1;">Button not working? Copy this address into your browser:<br><a href="${esc(button.url)}" target="_blank" style="color:#d8b46a;word-break:break-all;text-decoration:underline;">${esc(button.url)}</a></p>`
    : "";

  const noteHtml = note
    ? `<p style="margin:22px 0 0 0;padding-top:18px;border-top:1px solid #2c2234;font-family:${FONT};font-size:13px;line-height:1.6;color:#9a90a1;">${lines(note)}</p>`
    : "";

  const footer = `
    <p style="margin:0 0 6px 0;font-family:${FONT};font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#d8b46a;">From Vision to Restoration</p>
    <p style="margin:0;font-family:${FONT};font-size:12px;line-height:1.6;color:#8e8497;">Exotic Dental Solutions · Digital design and education for dentistry${
      unsubscribe ? "<br>You get this email because you have an account with us. You can switch notification emails off on your Account page." : ""
    }</p>`;

  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light"><meta name="supported-color-schemes" content="dark light">
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#0b0610;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0b0610;">${esc(preheader ?? subject)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0b0610" style="background-color:#0b0610;"><tr><td align="center" style="padding:32px 14px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
    <tr><td align="center" style="padding:6px 0 26px 0;">${logo}</td></tr>
    <tr><td bgcolor="#d8b46a" style="height:4px;line-height:4px;font-size:0;background-color:#d8b46a;border-radius:16px 16px 0 0;">&nbsp;</td></tr>
    <tr><td bgcolor="#171020" style="background-color:#171020;border:1px solid #2c2234;border-top:0;border-radius:0 0 16px 16px;padding:38px 36px 34px 36px;">
      ${eyebrow ? `<p style="margin:0 0 12px 0;font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:#d8b46a;">${esc(eyebrow)}</p>` : ""}
      <h1 style="margin:0 0 22px 0;font-family:${FONT};font-size:26px;line-height:1.2;font-weight:800;letter-spacing:-0.5px;text-transform:uppercase;color:#f8f4f9;">${esc(heading)}</h1>
      ${body}${cta}${noteHtml}
    </td></tr>
    <tr><td align="center" style="padding:26px 10px 0 10px;">${footer}</td></tr>
  </table>
</td></tr></table>
</body></html>`;

  const text = [
    heading,
    "",
    ...paragraphs.flatMap((p) => [p, ""]),
    ...(button ? [`${button.label}:`, button.url, ""] : []),
    ...(note ? [note, ""] : []),
    "- Exotic Dental Solutions",
  ].join("\n");

  return { subject, text, html, attachments };
};
