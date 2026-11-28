import crypto from "node:crypto";
import { AuthToken } from "../models/AuthToken.model.js";
import { config } from "../config/env.js";
import { getMailer } from "./mail/index.js";
import { renderEmail, siteUrl } from "./mail/template.js";

const TTL_MS = { verify: 24 * 3600 * 1000, reset: 3600 * 1000 };
const COOLDOWN_MS = 60 * 1000; // one email per account per minute
const sha = (raw) => crypto.createHash("sha256").update(raw).digest("hex");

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
const send = async (user, mail, devLink) => {
  try {
    await getMailer().send({ to: user.email, ...mail });
    // With the fake mailer nothing is delivered, so show the link where the developer can click it.
    if (config.mail.driver === "fake" && !config.isTest && devLink) console.log(`[mail:fake] ${mail.subject} -> ${user.email}\n  ${devLink}`);
  } catch (e) {
    console.error(`email "${mail.subject}" failed:`, e.message);
  }
};

export const sendVerificationEmail = (user, token) => {
  const url = link(verifyPath(), token);
  return send(
    user,
    renderEmail({
      subject: "Confirm your email address",
      preheader: "One click to activate your account.",
      eyebrow: "Your account",
      heading: "Confirm your email",
      paragraphs: [`Hello ${user.userName},`, "Welcome to Exotic Dental Solutions. Please confirm your email address to activate your account."],
      button: { label: "Confirm my email", url },
      note: "This link works once and expires in 24 hours. If you did not create an account, you can ignore this email.",
    }),
    url,
  );
};

export const sendResetEmail = (user, token) => {
  const url = link(resetPath(), token);
  return send(
    user,
    renderEmail({
      subject: "Reset your password",
      preheader: "Choose a new password for your account.",
      eyebrow: "Security",
      heading: "Reset your password",
      paragraphs: [`Hello ${user.userName},`, "Someone asked to reset the password of your account. If it was you, choose a new password with the button below."],
      button: { label: "Choose a new password", url },
      note: "This link works once and expires in 1 hour. If it was not you, ignore this email and your password stays the same.",
    }),
    url,
  );
};

export const sendPasswordChangedEmail = (user) => {
  const signIn = siteUrl("/signin");
  return send(
    user,
    renderEmail({
      subject: "Your password was changed",
      preheader: "Every device was signed out.",
      eyebrow: "Security",
      heading: "Your password was changed",
      paragraphs: [
        `Hello ${user.userName},`,
        "The password of your account was just changed and every device was signed out.",
        "If this was not you, contact us immediately.",
      ],
      ...(signIn ? { button: { label: "Go to sign in", url: signIn } } : {}),
    }),
  );
};
