import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { BCRYPT_ROUNDS, User } from "../models/User.model.js";
import { config } from "../config/env.js";
import { AppError, badRequest, conflict, forbidden, unauthorized } from "../utils/AppError.js";
import {
  clearAuthCookies,
  COOKIE,
  OAUTH_COOKIE_PATH,
  safeEqual,
  setAuthCookies,
} from "../utils/cookies.js";
import { publicUser } from "../utils/serializers.js";
import {
  issueSession,
  revokeAllSessions,
  revokeSessionByToken,
  rotateSession,
} from "../services/session.service.js";
import {
  consumeToken,
  inCooldown,
  issueToken,
  sendPasswordChangedEmail,
  sendResetEmail,
  sendVerificationEmail,
} from "../services/authToken.service.js";
import { buildAuthRequest, exchangeCodeForIdentity } from "../services/google.service.js";

// Valid hash used to burn equivalent CPU time when no password can match (timing parity).
const DUMMY_HASH = bcrypt.hashSync("timing-equalizer", BCRYPT_ROUNDS);

export const register = async (req, res) => {
  const { name, email, password } = req.body;

  if (await User.exists({ email })) {
    throw conflict("An account with this email already exists", "EMAIL_TAKEN");
  }
  const user = await User.create({ userName: name, email, password });
  await sendVerificationEmail(user, await issueToken(user._id, "verify"));
  res.status(201).json({
    success: true,
    data: { user: publicUser(user), message: "Account created. Check your email and click the link to confirm your address before signing in." },
  });
};

const GENERIC_SENT = "If the address belongs to an account that needs it, an email is on its way.";

// Confirms an email address with the one-time token from the email. Does not sign the user in.
export const verifyEmail = async (req, res) => {
  const t = await consumeToken(req.body.token, "verify");
  if (!t) throw badRequest("This link is invalid or has expired. Request a new one.", "INVALID_TOKEN");
  await User.updateOne({ _id: t.user }, { emailVerified: true });
  res.json({ success: true, data: { message: "Email confirmed. You can sign in now." } });
};

// Same answer whether or not the address exists, so it cannot be used to find out who has an account.
export const resendVerification = async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  if (user && user.isActive && !user.emailVerified && !(await inCooldown(user._id, "verify"))) {
    await sendVerificationEmail(user, await issueToken(user._id, "verify"));
  }
  res.json({ success: true, data: { message: GENERIC_SENT } });
};

export const forgotPassword = async (req, res) => {
  const user = await User.findOne({ email: req.body.email }).select("+password");
  // Google-only accounts have no password to reset.
  if (user && user.isActive && user.password && !(await inCooldown(user._id, "reset"))) {
    await sendResetEmail(user, await issueToken(user._id, "reset"));
  }
  res.json({ success: true, data: { message: GENERIC_SENT } });
};

// Sets a new password from the emailed token, signs the account out everywhere, and proves the email is real.
export const resetPassword = async (req, res) => {
  const t = await consumeToken(req.body.token, "reset");
  if (!t) throw badRequest("This link is invalid or has expired. Request a new one.", "INVALID_TOKEN");
  const user = await User.findById(t.user).select("+password");
  if (!user || !user.isActive) throw badRequest("This link is invalid or has expired. Request a new one.", "INVALID_TOKEN");
  user.password = req.body.newPassword;
  user.emailVerified = true;
  await user.save();
  await revokeAllSessions(user._id);
  await sendPasswordChangedEmail(user);
  res.json({ success: true, data: { message: "Password changed. Sign in with the new password." } });
};

export const login = async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select("+password");

  // Same work and same response whether the email is unknown, OAuth-only or wrong password.
  const ok = user?.password
    ? await user.comparePassword(password)
    : await bcrypt.compare(password, DUMMY_HASH).then(() => false);

  if (!user || !ok || !user.isActive) {
    throw unauthorized("Invalid email or password", "INVALID_CREDENTIALS");
  }
  // Only said after the password was right, so strangers cannot probe which emails are registered.
  if (!user.emailVerified) throw forbidden("Please confirm your email address first. Check your inbox or request a new link.", "EMAIL_NOT_VERIFIED");

  const tokens = await issueSession(user, req);
  const csrfToken = setAuthCookies(res, tokens);
  res.json({ success: true, data: { user: publicUser(user), csrfToken } });
};

export const refresh = async (req, res) => {
  const raw = req.cookies?.[COOKIE.refresh];
  if (!raw) throw unauthorized("Refresh token missing", "TOKEN_MISSING");
  try {
    const { user, ...tokens } = await rotateSession(raw, req);
    const csrfToken = setAuthCookies(res, tokens);
    res.json({ success: true, data: { user: publicUser(user), csrfToken } });
  } catch (err) {
    if (err instanceof AppError) clearAuthCookies(res);
    throw err;
  }
};

export const logout = async (req, res) => {
  await revokeSessionByToken(req.cookies?.[COOKIE.refresh]);
  clearAuthCookies(res);
  res.json({ success: true, data: { message: "Logged out" } });
};

export const me = (req, res) => {
  res.json({ success: true, data: { user: publicUser(req.user) } });
};

export const updateMe = async (req, res) => {
  const { name, phoneNumber, emailNotifications } = req.body;
  if (name !== undefined) req.user.userName = name;
  if (emailNotifications !== undefined) req.user.emailNotifications = emailNotifications;
  if (phoneNumber !== undefined) req.user.phoneNumber = phoneNumber ?? undefined;
  await req.user.save();
  res.json({ success: true, data: { user: publicUser(req.user) } });
};

// Changes the password, ends every other session, and keeps the caller signed in.
export const changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select("+password");
  if (!user.password) {
    throw badRequest("This account has no password (Google sign-in only)", "PASSWORD_NOT_SET");
  }
  // 403 (not 401) so clients do not mistake it for an expired session.
  if (!(await user.comparePassword(currentPassword))) {
    throw forbidden("Current password is incorrect", "INVALID_CURRENT_PASSWORD");
  }
  user.password = newPassword;
  await user.save();

  const fresh = await revokeAllSessions(user._id);
  const csrfToken = setAuthCookies(res, await issueSession(fresh, req));
  res.json({ success: true, data: { message: "Password changed. Other sessions were signed out.", csrfToken } });
};

// Signs the user out of every device, including this one.
export const logoutAll = async (req, res) => {
  await revokeAllSessions(req.user._id);
  clearAuthCookies(res);
  res.json({ success: true, data: { message: "Logged out of all sessions" } });
};

/* ------------------------------ Google OAuth ------------------------------ */

const txCookieOptions = () => ({
  httpOnly: true,
  secure: config.cookies.secure,
  sameSite: "lax", // must be Lax: Google redirects back with a cross-site top-level GET
  path: OAUTH_COOKIE_PATH,
  domain: config.cookies.domain,
});

const clearTx = (res) => res.clearCookie(COOKIE.oauthTx, txCookieOptions());

export const googleStart = (req, res) => {
  const { url, state, nonce, verifier } = buildAuthRequest();
  // Short-lived signed cookie binds state/nonce/PKCE verifier to this browser.
  const tx = jwt.sign({ typ: "oauth_tx", state, nonce, verifier }, config.jwt.accessSecret, {
    algorithm: "HS256",
    expiresIn: 600,
  });
  res.cookie(COOKIE.oauthTx, tx, { ...txCookieOptions(), maxAge: 600 * 1000 });
  res.redirect(302, url);
};

const readTx = (req) => {
  const raw = req.cookies?.[COOKIE.oauthTx];
  if (!raw) throw new AppError(400, "OAUTH_STATE_INVALID", "OAuth session expired or missing");
  try {
    const tx = jwt.verify(raw, config.jwt.accessSecret, { algorithms: ["HS256"] });
    if (tx.typ !== "oauth_tx") throw new Error("wrong type");
    return tx;
  } catch {
    throw new AppError(400, "OAUTH_STATE_INVALID", "OAuth session expired or invalid");
  }
};

const displayName = (n) => {
  const t = String(n || "").trim().slice(0, 60);
  return t.length >= 2 ? t : "User";
};

const findOrCreateGoogleUser = async (identity) => {
  if (!identity.email || !identity.emailVerified) {
    throw new AppError(403, "GOOGLE_EMAIL_UNVERIFIED", "Google account email is not verified");
  }

  const linked = await User.findOne({ googleId: identity.googleId });
  if (linked) return linked;

  // No automatic linking by email: an existing account must not be taken over
  // just because a Google account claims the same address.
  if (await User.exists({ email: identity.email })) {
    throw conflict(
      "An account with this email already exists. Sign in with your original method.",
      "ACCOUNT_EXISTS",
    );
  }

  return User.create({
    userName: displayName(identity.name),
    email: identity.email,
    googleId: identity.googleId,
    authProviders: ["google"],
    emailVerified: true,
  });
};

const failRedirect = (res, code) => {
  const url = new URL(config.frontendUrl + (process.env.FRONTEND_LOGIN_PATH || "/login"));
  url.searchParams.set("auth_error", code);
  res.redirect(302, url.toString());
};

export const googleCallback = async (req, res, next) => {
  try {
    const tx = readTx(req);
    clearTx(res);

    if (req.query.error) {
      throw new AppError(401, "GOOGLE_ACCESS_DENIED", "Google sign-in was cancelled or denied");
    }
    if (typeof req.query.state !== "string" || !safeEqual(req.query.state, tx.state)) {
      throw new AppError(400, "OAUTH_STATE_INVALID", "Invalid OAuth state");
    }
    if (typeof req.query.code !== "string" || !req.query.code) {
      throw new AppError(400, "OAUTH_CODE_MISSING", "Missing authorization code");
    }

    const identity = await exchangeCodeForIdentity({
      code: req.query.code,
      verifier: tx.verifier,
      nonce: tx.nonce,
    });
    const user = await findOrCreateGoogleUser(identity);
    if (!user.isActive) throw unauthorized("Account disabled", "INVALID_CREDENTIALS");

    const csrfToken = setAuthCookies(res, await issueSession(user, req));

    if (config.frontendUrl) {
      return res.redirect(302, config.frontendUrl + (process.env.FRONTEND_SUCCESS_PATH || "/"));
    }
    return res.json({ success: true, data: { user: publicUser(user), csrfToken } });
  } catch (err) {
    if (config.frontendUrl && err instanceof AppError) {
      clearTx(res);
      return failRedirect(res, err.code);
    }
    next(err);
  }
};
