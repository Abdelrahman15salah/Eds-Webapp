import crypto from "node:crypto";
import { AuthToken } from "../models/AuthToken.model.js";
import { config } from "../config/env.js";
import { getMailer } from "./mail/index.js";

const TTL_MS = { verify: 24 * 3600 * 1000, reset: 3600 * 1000 };
const COOLDOWN_MS = 60 * 1000; // one email per account per minute
const sha = (raw) => crypto.createHash("sha256").update(raw).digest("hex");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// True when an email of this kind went out to this user in the last minute.
export const inCooldown = async (userId, type) =>
  Boolean(await AuthToken.exists({ user: userId, type, usedAt: null, createdAt: { $gt: new Date(Date.now() - COOLDOWN_MS) } }));

// Replaces any earlier unused link of this type and returns the new raw token (never stored).
export const issueToken = async (userId, type) => {
  await AuthToken.deleteMany({ user: userId, type });
  const raw = crypto.randomBytes(32).toString("base64url");
  await AuthToken.create({ user: userId, type, tokenHash: sha(raw), expiresAt: new Date(Date.now() + TTL_MS[type]) });
  return raw;
};

// Marks the token used and returns it, or null when it is unknown, used, or expired. Works once.
export const consumeToken = async (raw, type) =>
  AuthToken.findOneAndUpdate(
    { tokenHash: sha(String(raw)), type, usedAt: null, expiresAt: { $gt: new Date() } },
    { usedAt: new Date() },
    { returnDocument: "before" },
  );

const link = (path, token) => `${config.frontendUrl}${path}?token=${encodeURIComponent(token)}`;
const verifyPath = () => process.env.FRONTEND_VERIFY_PATH || "/verify-email";
const resetPath = () => process.env.FRONTEND_RESET_PATH || "/reset-password";

// Email problems must never break the request that triggered them.
const send = async (user, subject, text, html, devLink) => {
  try {
    await getMailer().send({ to: user.email, subject, text, html });
    // With the fake mailer nothing is delivered, so show the link where the developer can click it.
    if (config.mail.driver === "fake" && !config.isTest && devLink) console.log(`[mail:fake] ${subject} -> ${user.email}\n  ${devLink}`);
  } catch (e) {
    console.error(`email "${subject}" failed:`, e.message);
  }
};

export const sendVerificationEmail = (user, token) => {
  const url = link(verifyPath(), token);
  return send(
    user,
    "Confirm your email address",
    `Hello ${user.userName},\n\nPlease confirm your email address to finish creating your EDS Academy account:\n\n${url}\n\nThe link works once and expires in 24 hours. If you did not create an account, ignore this email.\n\n- EDS Academy`,
    `<p>Hello ${esc(user.userName)},</p><p>Please confirm your email address to finish creating your EDS Academy account:</p><p><a href="${esc(url)}">Confirm my email</a></p><p>The link works once and expires in 24 hours. If you did not create an account, ignore this email.</p><p>- EDS Academy</p>`,
    url,
  );
};

export const sendResetEmail = (user, token) => {
  const url = link(resetPath(), token);
  return send(
    user,
    "Reset your password",
    `Hello ${user.userName},\n\nSomeone asked to reset the password of your EDS Academy account. If it was you, choose a new password here:\n\n${url}\n\nThe link works once and expires in 1 hour. If it was not you, ignore this email and your password stays the same.\n\n- EDS Academy`,
    `<p>Hello ${esc(user.userName)},</p><p>Someone asked to reset the password of your EDS Academy account. If it was you, choose a new password here:</p><p><a href="${esc(url)}">Reset my password</a></p><p>The link works once and expires in 1 hour. If it was not you, ignore this email and your password stays the same.</p><p>- EDS Academy</p>`,
    url,
  );
};

export const sendPasswordChangedEmail = (user) =>
  send(
    user,
    "Your password was changed",
    `Hello ${user.userName},\n\nThe password of your EDS Academy account was just changed and every device was signed out. If this was not you, contact us immediately.\n\n- EDS Academy`,
    `<p>Hello ${esc(user.userName)},</p><p>The password of your EDS Academy account was just changed and every device was signed out. If this was not you, contact us immediately.</p><p>- EDS Academy</p>`,
  );
