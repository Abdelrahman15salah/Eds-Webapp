import crypto from "node:crypto";
import PDFDocument from "pdfkit";
import { Certificate, TIERS } from "../models/Certificate.model.js";
import { Course } from "../models/Course.model.js";
import { Module } from "../models/Module.model.js";
import { Setting } from "../models/Setting.model.js";
import { User } from "../models/User.model.js";
import { config } from "../config/env.js";
import { moduleProgressMany } from "./assignment.service.js";
import { notifyUsers } from "./notification.service.js";

export const ISSUING_KEY = "certificateIssuing";
export const ISSUING_MODES = ["auto", "approval"];

// "auto": issued the moment the student qualifies. "approval": SuperAdmin approves each first certificate.
export const getIssuingMode = async () => {
  const s = await Setting.findOne({ key: ISSUING_KEY });
  return ISSUING_MODES.includes(s?.value) ? s.value : "auto";
};

// ---- tiers ----

// 1-2 modules Bronze, 3 Silver, 4 Gold, every module of the course Platinum.
export const tierFor = (completed, total) => {
  if (completed <= 0 || total <= 0) return null;
  if (completed >= total) return "platinum";
  if (completed >= 4) return "gold";
  if (completed === 3) return "silver";
  return "bronze";
};

// What the student needs to reach the next tier (null when already Platinum or nothing completed yet).
export const nextTier = (completed, total) => {
  const current = tierFor(completed, total);
  if (current === "platinum") return null;
  for (let n = completed + 1; n <= total; n++) {
    const t = tierFor(n, total);
    if (t !== current) return { tier: t, modulesNeeded: n - completed };
  }
  return null;
};

// ---- standing ----

export const courseStanding = async (userId, courseId) => {
  const mods = await Module.find({ course: courseId, status: "published" }).sort({ order: 1 }).select("_id title");
  const progress = await moduleProgressMany(userId, mods.map((m) => m._id));
  const completed = mods.filter((m) => progress.get(String(m._id))?.completed).length;
  return { completed, total: mods.length, tier: tierFor(completed, mods.length), next: nextTier(completed, mods.length) };
};

// ---- issuing ----

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
const chunk = (n) => Array.from({ length: n }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
export const newCode = () => `EDS-${chunk(5)}-${chunk(5)}`;

const TIER_LABEL = { bronze: "Bronze", silver: "Silver", gold: "Gold", platinum: "Platinum" };
export const tierLabel = (t) => TIER_LABEL[t] ?? t;

const tellStudent = (cert, upgraded) =>
  notifyUsers({
    users: [{ _id: cert.user, emailNotifications: true }],
    type: upgraded ? "certificate.upgraded" : "certificate.issued",
    title: upgraded ? `Your certificate is now ${tierLabel(cert.tier)}` : "Your certificate is ready",
    body: `${cert.courseTitle}: ${tierLabel(cert.tier)} certificate (${cert.modulesCompleted} of ${cert.modulesTotal} modules).`,
    link: { course: cert.course, certificate: cert._id },
    dedupeKey: `certificate:${cert._id}:${upgraded ? `tier:${cert.tier}` : "issued"}`,
  });

// Brings a student's certificate for a course up to date. Safe to call any number of times.
// A tier never goes down, and a revoked certificate stays revoked.
export const evaluateCertificate = async (userId, courseId) => {
  const standing = await courseStanding(userId, courseId);
  if (!standing.tier) return null;

  let cert = await Certificate.findOne({ user: userId, course: courseId });
  if (!cert) {
    const [user, course, mode] = await Promise.all([User.findById(userId).select("userName isActive"), Course.findById(courseId).select("title"), getIssuingMode()]);
    if (!user || !course) return null;
    try {
      cert = await Certificate.create({
        code: newCode(),
        user: userId,
        course: courseId,
        tier: standing.tier,
        modulesCompleted: standing.completed,
        modulesTotal: standing.total,
        studentName: user.userName,
        courseTitle: course.title,
        status: mode === "auto" ? "issued" : "pending",
        ...(mode === "auto" ? { issuedAt: new Date() } : {}),
      });
    } catch (e) {
      if (e?.code !== 11000) throw e;
      cert = await Certificate.findOne({ user: userId, course: courseId }); // a parallel call created it first
    }
    if (cert.status === "issued") await tellStudent(cert, false);
    return cert;
  }

  const better = TIERS.indexOf(standing.tier) > TIERS.indexOf(cert.tier);
  if (cert.status !== "revoked" && (better || standing.completed > cert.modulesCompleted || standing.total !== cert.modulesTotal)) {
    if (better) cert.tier = standing.tier;
    cert.modulesCompleted = Math.max(cert.modulesCompleted, standing.completed);
    cert.modulesTotal = standing.total;
    await cert.save();
    if (better && cert.status === "issued") await tellStudent(cert, true);
  }
  return cert;
};

// Called after grading or a module confirmation. Never lets a certificate problem break the main action.
export const refreshCertificate = async (userId, courseId) => {
  try {
    return await evaluateCertificate(userId, courseId);
  } catch (e) {
    console.error("certificate refresh failed:", e.message);
    return null;
  }
};

export const approveCertificate = async (cert, adminId) => {
  cert.status = "issued";
  cert.issuedAt = new Date();
  cert.approvedBy = adminId;
  await cert.save();
  await tellStudent(cert, false);
  return cert;
};

// ---- serializers ----

export const publicCertificate = (c) => ({
  id: String(c._id),
  code: c.code,
  courseId: String(c.course?._id ?? c.course),
  courseTitle: c.courseTitle,
  studentName: c.studentName,
  tier: c.tier,
  modulesCompleted: c.modulesCompleted,
  modulesTotal: c.modulesTotal,
  status: c.status,
  issuedAt: c.issuedAt ?? null,
  revokedAt: c.revokedAt ?? null,
  revokedReason: c.revokedReason ?? null,
  verifyUrl: verifyUrl(c.code),
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

export const verifyUrl = (code) => `${config.frontendUrl || ""}/verify/${code}`;

// What strangers see when they look up a code: only what is printed on the certificate itself.
export const publicVerification = (c) => ({
  valid: c.status === "issued",
  status: c.status,
  code: c.code,
  studentName: c.studentName,
  courseTitle: c.courseTitle,
  tier: c.tier,
  modulesCompleted: c.modulesCompleted,
  modulesTotal: c.modulesTotal,
  issuedAt: c.issuedAt ?? null,
});

// ---- PDF ----

const DATE = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", dateStyle: "long" });
const TIER_COLOR = { bronze: "#a8672a", silver: "#7d8794", gold: "#b8901a", platinum: "#4b5d7a" };

// Draws the certificate on one landscape A4 page and resolves with the PDF bytes.
export const renderCertificatePdf = (c) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 0, info: { Title: `Certificate ${c.code}`, Author: "EDS Academy" } });
    const chunks = [];
    doc.on("data", (d) => chunks.push(d));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const W = doc.page.width;
    const H = doc.page.height;
    const color = TIER_COLOR[c.tier] ?? "#333333";
    const center = (text, y, size, font = "Helvetica", fill = "#1f2933") =>
      doc.font(font).fontSize(size).fillColor(fill).text(text, 60, y, { width: W - 120, align: "center" });

    doc.rect(0, 0, W, H).fill("#ffffff");
    doc.lineWidth(6).strokeColor(color).rect(24, 24, W - 48, H - 48).stroke();
    doc.lineWidth(1).strokeColor(color).rect(34, 34, W - 68, H - 68).stroke();

    center("EDS ACADEMY", 70, 14, "Helvetica-Bold", color);
    center("Certificate of Completion", 100, 36, "Helvetica-Bold");
    center("This certifies that", 165, 14, "Helvetica", "#52606d");
    center(c.studentName, 195, 32, "Helvetica-Bold");
    center(`completed ${c.modulesCompleted} of ${c.modulesTotal} ${c.modulesTotal === 1 ? "module" : "modules"} of`, 250, 14, "Helvetica", "#52606d");
    center(c.courseTitle, 280, 24, "Helvetica-Bold");
    center(`${tierLabel(c.tier)} Level`, 335, 20, "Helvetica-Bold", color);

    const when = c.issuedAt ? DATE.format(new Date(c.issuedAt)) : "";
    center(`Issued on ${when}`, 410, 12, "Helvetica", "#52606d");
    center(`Certificate code: ${c.code}`, 440, 12, "Helvetica-Bold");
    center(`Verify this certificate at ${verifyUrl(c.code) || "the EDS Academy website"}`, 460, 10, "Helvetica", "#52606d");
    doc.end();
  });
