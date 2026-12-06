import crypto from "node:crypto";
import { Material } from "../models/Material.model.js";
import { AppError, forbidden } from "../utils/AppError.js";
import { hasRole } from "../utils/roles.js";
import { config } from "../config/env.js";
import { signatureMatches } from "../utils/fileTypes.js";
import { getStorage } from "./storage/index.js";
import { getVideoHost } from "./video/index.js";
import { hasModuleAccess } from "./enrollment.service.js";
import { isAdmin, isAssignedToModule } from "./catalog.service.js";
import { removePageImages } from "./pdfView.service.js";

export const MATERIALS_PER_MODULE = 200;

export const loadMaterial = async (id) => {
  const m = await Material.findById(id);
  if (!m) throw new AppError(404, "MATERIAL_NOT_FOUND", "Material not found");
  return m;
};

// manage: SuperAdmin or an instructor assigned to the module. view: manage, or an enrolled student.
export const materialRights = async (user, mod, access) => {
  const manage = isAdmin(user) || (hasRole(user, "Instructor") && isAssignedToModule(user, mod));
  if (manage) return { manage: true, view: true };
  const view = hasRole(user, "Student") && (await hasModuleAccess(user._id, mod, access));
  return { manage: false, view };
};

export const assertManage = (rights) => {
  if (!rights.manage) throw forbidden("You are not assigned to this module", "NOT_ASSIGNED");
};
export const assertView = (rights) => {
  if (!rights.view) throw forbidden("Enroll in this module to access its materials", "ACCESS_DENIED");
};

// Students never see drafts, archived items, or uploads that are not verified yet.
export const studentVisible = (m) => m.status === "published" && m.uploadStatus === "ready";

export const publicMaterial = (m) => ({
  id: String(m._id),
  moduleId: String(m.module),
  courseId: String(m.course),
  title: m.title,
  description: m.description,
  kind: m.kind,
  status: m.status,
  order: m.order,
  uploadStatus: m.uploadStatus,
  ...(m.kind === "video"
    ? { allowDownload: Boolean(m.allowDownload), video: { status: m.video?.status ?? "pending", durationSec: m.video?.durationSec ?? 0 } }
    : {
        allowDownload: Boolean(m.allowDownload),
        file: { originalName: m.file?.originalName, mimeType: m.file?.mimeType, size: m.file?.size },
        ...(m.kind === "document" && m.file?.ext === "pdf" && !m.allowDownload
          ? { view: { status: m.view?.status ?? "none", pageCount: m.view?.pageCount ?? 0 } }
          : {}),
      }),
  createdAt: m.createdAt,
  updatedAt: m.updatedAt,
});

export const newKey = (prefix, ext) => `${prefix}/${crypto.randomBytes(16).toString("hex")}.${ext}`;

export const uploadInstructions = async (m) => {
  const ttl = config.storage.uploadUrlTtlSeconds;
  if (m.kind === "video") return getVideoHost().createUpload({ videoId: m.video.videoId, expiresIn: ttl });
  const u = await getStorage().createUploadUrl({ key: m.file.key, contentType: m.file.mimeType, size: m.file.size, expiresIn: ttl });
  return { ...u, expiresAt: new Date(Date.now() + ttl * 1000) };
};

// Verifies the browser upload really happened and matches what was declared.
// Returns normally when the material is ready, throws an AppError otherwise.
export const verifyUpload = async (m) => {
  if (m.uploadStatus === "ready") return m;

  if (m.kind === "video") {
    const info = await getVideoHost().getVideo(m.video.videoId);
    if (!info || info.status === "pending") throw new AppError(409, "UPLOAD_NOT_FOUND", "No video upload was received yet");
    m.video.status = info.status;
    m.video.durationSec = info.durationSec;
    m.video.size = info.size;
    if (info.status === "failed") {
      m.uploadStatus = "failed";
      await m.save();
      throw new AppError(422, "VIDEO_FAILED", "The video host could not process this upload. Request a new upload link and try again");
    }
    m.uploadStatus = "ready";
    await m.save();
    return m;
  }

  const storage = getStorage();
  const head = await storage.head(m.file.key);
  if (!head) throw new AppError(409, "UPLOAD_NOT_FOUND", "No upload was received yet");
  const reject = async (code, msg) => {
    await storage.remove(m.file.key);
    m.uploadStatus = "failed";
    await m.save();
    throw new AppError(422, code, msg);
  };
  if (head.size !== m.file.size) return reject("UPLOAD_SIZE_MISMATCH", "The uploaded file size differs from the declared size");
  if (!signatureMatches(m.file.ext, head.firstBytes)) {
    return reject("FILE_TYPE_MISMATCH", `The file content does not look like a .${m.file.ext} file`);
  }
  m.uploadStatus = "ready";
  await m.save();
  return m;
};

// Re-checks a video that was still processing when last looked at.
export const refreshVideo = async (m) => {
  if (m.kind !== "video" || m.uploadStatus !== "ready" || m.video?.status === "ready" || m.video?.status === "failed") return m;
  const info = await getVideoHost().getVideo(m.video.videoId);
  if (info && info.status !== m.video.status) {
    m.video.status = info.status;
    m.video.durationSec = info.durationSec;
    m.video.size = info.size;
    await m.save();
  }
  return m;
};

export const removeStoredAsset = async (m) => {
  if (m.kind === "video") await getVideoHost().remove(m.video.videoId);
  else if (m.file?.key) {
    await getStorage().remove(m.file.key);
    await removePageImages(m);
  }
};

// Word/PowerPoint/Excel/text cannot be shown without downloading, so they must be explicitly downloadable.
export const assertViewable = ({ kind, ext, allowDownload }) => {
  if (kind === "video" && allowDownload && !getVideoHost().supportsDownload()) {
    throw new AppError(400, "VIDEO_DOWNLOAD_NOT_SET_UP", "Downloadable videos are not set up on the video host yet (see STORAGE.md)");
  }
  if (kind === "document" && ext !== "pdf" && !allowDownload) {
    throw new AppError(
      400,
      "VIEW_ONLY_NEEDS_PDF",
      "Only PDF, image and video files can be view-only. Export it to PDF, or set allowDownload to true",
    );
  }
};

