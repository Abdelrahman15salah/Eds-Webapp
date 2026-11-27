import { z } from "zod";
import { Material } from "../models/Material.model.js";
import { AppError, badRequest, conflict, forbidden } from "../utils/AppError.js";
import { config } from "../config/env.js";
import { objectId } from "../validators/user.validators.js";
import { accessQuery } from "../validators/material.validators.js";
import { resolveUpload, safeFileName } from "../utils/fileTypes.js";
import { loadModuleFor } from "../services/catalog.service.js";
import { auditChange, recordAudit, snapshot } from "../services/audit.service.js";
import { getStorage } from "../services/storage/index.js";
import { getVideoHost } from "../services/video/index.js";
import { ensurePageView, needsPageView, pageKey } from "../services/pdfView.service.js";
import {
  MATERIALS_PER_MODULE,
  assertManage,
  assertViewable,
  assertView,
  loadMaterial,
  materialRights,
  newKey,
  publicMaterial,
  refreshVideo,
  removeStoredAsset,
  studentVisible,
  uploadInstructions,
  verifyUpload,
} from "../services/material.service.js";

const AUDIT_FIELDS = ["title", "description", "status", "order", "kind", "allowDownload"];

const watermarkFor = (user) => ({ text: `${user.userName} · ${user.email}` });

const loadWithRights = async (user, id) => {
  const material = await loadMaterial(objectId.parse(id));
  const mod = await loadModuleFor(user, material.module); // students get 404 for hidden modules
  const rights = await materialRights(user, mod);
  return { material, mod, rights };
};

// ---- module-scoped ----

export const listMaterials = async (req, res) => {
  const mod = await loadModuleFor(req.user, objectId.parse(req.params.id));
  const rights = await materialRights(req.user, mod);
  assertView(rights);
  const filter = { module: mod._id };
  if (!rights.manage) Object.assign(filter, { status: "published", uploadStatus: "ready" });
  const materials = await Material.find(filter).sort({ order: 1, _id: 1 });
  // A video that was still being processed when last looked at is checked again now. Students cannot open a video that is
  // "preparing", so without this nothing would ever look again and it would stay "preparing" forever. A failing host never breaks the list.
  const waiting = materials.filter((m) => m.kind === "video" && m.uploadStatus === "ready" && !["ready", "failed"].includes(m.video?.status));
  await Promise.allSettled(waiting.slice(0, 10).map(refreshVideo));
  res.json({ success: true, data: { materials: materials.map(publicMaterial) } });
};

export const createMaterial = async (req, res) => {
  const mod = await loadModuleFor(req.user, objectId.parse(req.params.id));
  assertManage(await materialRights(req.user, mod));

  const { title, description, kind, fileName, mimeType, size, status } = req.body;
  const spec = resolveUpload({ kind: kind === "video" ? "video" : "file", fileName, mimeType, size });
  assertViewable({ kind: spec.kind, ext: spec.ext, allowDownload: Boolean(req.body.allowDownload) });
  const allowDownload = spec.kind === "video" ? false : Boolean(req.body.allowDownload);
  if ((await Material.countDocuments({ module: mod._id })) >= MATERIALS_PER_MODULE) {
    throw badRequest(`A module can hold at most ${MATERIALS_PER_MODULE} materials`, "TOO_MANY_MATERIALS");
  }
  const last = await Material.findOne({ module: mod._id }).sort({ order: -1 }).select("order");

  const material = new Material({
    course: mod.course,
    module: mod._id,
    title,
    description,
    kind: spec.kind,
    status: status ?? "draft",
    allowDownload,
    order: (last?.order ?? 0) + 1,
    createdBy: req.user._id,
  });
  if (spec.kind === "video") {
    const { videoId } = await getVideoHost().createVideo({ title });
    material.video = { provider: getVideoHost().name, videoId, status: "pending" };
  } else {
    material.file = {
      key: newKey(`materials/${mod._id}/${material._id}`, spec.ext),
      originalName: safeFileName(fileName),
      ext: spec.ext,
      mimeType: spec.mime,
      size,
    };
  }
  if (spec.kind === "video") material.file = undefined;
  await material.save();
  await recordAudit(req, {
    action: "material.create",
    entityType: "material",
    entityId: material._id,
    changes: Object.entries(snapshot(material, AUDIT_FIELDS)).map(([field, to]) => ({ field, from: null, to })),
    meta: { module: String(mod._id), kind: spec.kind },
  });
  res.status(201).json({ success: true, data: { material: publicMaterial(material), upload: await uploadInstructions(material) } });
};

export const reorderMaterials = async (req, res) => {
  const mod = await loadModuleFor(req.user, objectId.parse(req.params.id));
  assertManage(await materialRights(req.user, mod));
  const { materialIds } = req.body;
  const existing = await Material.find({ module: mod._id }).select("_id");
  const have = new Set(existing.map((m) => String(m._id)));
  const sent = new Set(materialIds);
  if (sent.size !== materialIds.length || sent.size !== have.size || [...sent].some((id) => !have.has(id))) {
    throw badRequest("materialIds must contain every material of this module exactly once", "INVALID_ORDER");
  }
  await Material.bulkWrite(materialIds.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { order: i + 1 } } })));
  await recordAudit(req, {
    action: "material.reorder",
    entityType: "module",
    entityId: mod._id,
    changes: [{ field: "materialOrder", from: existing.map((m) => String(m._id)), to: materialIds }],
  });
  const materials = await Material.find({ module: mod._id }).sort({ order: 1 });
  res.json({ success: true, data: { materials: materials.map(publicMaterial) } });
};

// ---- material-scoped ----

export const getMaterial = async (req, res) => {
  const { material, rights } = await loadWithRights(req.user, req.params.id);
  assertView(rights);
  if (!rights.manage && !studentVisible(material)) throw new AppError(404, "MATERIAL_NOT_FOUND", "Material not found");
  await refreshVideo(material);
  res.json({ success: true, data: { material: publicMaterial(material) } });
};

export const updateMaterial = async (req, res) => {
  const { material, rights } = await loadWithRights(req.user, req.params.id);
  assertManage(rights);
  if (material.status === "archived") throw conflict("Restore the material before editing it", "ARCHIVED");
  if (req.body.status === "published" && material.uploadStatus !== "ready") {
    throw conflict("Only verified uploads can be published", "UPLOAD_NOT_READY");
  }
  assertViewable({
    kind: material.kind,
    ext: material.file?.ext,
    allowDownload: req.body.allowDownload ?? material.allowDownload,
  });
  const before = snapshot(material, AUDIT_FIELDS);
  Object.assign(material, req.body);
  await material.save();
  await ensurePageView(material, { retryFailed: true }); // turning download off for a PDF builds its page images
  await auditChange(req, { action: "material.update", entityType: "material", doc: material, before, fields: AUDIT_FIELDS });
  res.json({ success: true, data: { material: publicMaterial(material) } });
};

// A fresh upload link for a pending or failed upload (expired link, retry).
export const reissueUpload = async (req, res) => {
  const { material, rights } = await loadWithRights(req.user, req.params.id);
  assertManage(rights);
  if (material.uploadStatus === "ready") throw conflict("This upload is already verified", "ALREADY_READY");
  if (material.kind === "video") {
    // A failed video must be recreated on the host; keep the same material.
    if (material.uploadStatus === "failed") {
      await getVideoHost().remove(material.video.videoId);
      const { videoId } = await getVideoHost().createVideo({ title: material.title });
      material.video = { provider: getVideoHost().name, videoId, status: "pending" };
    }
  } else {
    material.file.key = newKey(`materials/${material.module}/${material._id}`, material.file.ext);
  }
  material.uploadStatus = "pending";
  await material.save();
  res.json({ success: true, data: { material: publicMaterial(material), upload: await uploadInstructions(material) } });
};

// Call after the browser finished uploading. Verifies size and content before the material can be published.
export const completeUpload = async (req, res) => {
  const { material, rights } = await loadWithRights(req.user, req.params.id);
  assertManage(rights);
  await verifyUpload(material);
  await ensurePageView(material, { retryFailed: true }); // protected PDFs are converted to page images in the background
  await recordAudit(req, {
    action: "material.upload-verified",
    entityType: "material",
    entityId: material._id,
    meta: { kind: material.kind, size: material.file?.size ?? material.video?.size ?? null },
  });
  res.json({ success: true, data: { material: publicMaterial(material) } });
};

// What a viewer receives for a material:
//  - video: a signed player link (no file is ever exposed)
//  - protected PDF (students): page images, fetched through /pages (no PDF file, no download link)
//  - protected image (students): an inline signed link
//  - downloadable material, or any material for staff who manage it: a short-lived download link
export const getAccess = async (req, res) => {
  const { inline } = accessQuery.parse(req.query);
  const { material, rights } = await loadWithRights(req.user, req.params.id);
  assertView(rights);
  if (!rights.manage && !studentVisible(material)) throw new AppError(404, "MATERIAL_NOT_FOUND", "Material not found");
  if (material.uploadStatus !== "ready") throw conflict("This upload is not verified yet", "UPLOAD_NOT_READY");
  const watermark = rights.manage ? undefined : watermarkFor(req.user);
  const send = (data) => res.json({ success: true, data: { ...data, ...(watermark ? { watermark } : {}) } });

  if (material.kind === "video") {
    await refreshVideo(material);
    if (material.video.status !== "ready") throw conflict("The video is still being processed", "VIDEO_PROCESSING");
    const p = await getVideoHost().createPlayback({ videoId: material.video.videoId, expiresIn: config.video.playbackTtlSeconds });
    return send({ type: "video", embedUrl: p.embedUrl, expiresAt: p.expiresAt });
  }

  const ttl = config.storage.downloadUrlTtlSeconds;
  const link = (opts) =>
    getStorage().createDownloadUrl({ key: material.file.key, fileName: material.file.originalName, contentType: material.file.mimeType, expiresIn: ttl, ...opts });
  const expiresAt = new Date(Date.now() + ttl * 1000);

  if (rights.manage || material.allowDownload) {
    // Only images and PDFs may open in the browser; everything else downloads.
    const canInline = Boolean(inline) && (material.kind === "image" || material.file.ext === "pdf");
    const url = await link({ inline: canInline });
    return send({ type: "file", url, expiresAt, fileName: material.file.originalName, mimeType: material.file.mimeType, size: material.file.size });
  }

  // View-only for students from here on
  if (material.kind === "image") {
    return send({ type: "image", url: await link({ inline: true }), expiresAt, mimeType: material.file.mimeType });
  }
  if (needsPageView(material)) {
    await ensurePageView(material);
    const s = material.view?.status;
    if (s === "failed") throw conflict("This document could not be prepared for viewing. Ask your instructor to re-upload it", "VIEW_FAILED");
    if (s !== "ready") throw conflict("The document is being prepared for viewing. Try again in a moment", "VIEW_PROCESSING");
    return send({ type: "pages", pageCount: material.view.pageCount });
  }
  throw forbidden("Downloading is not allowed for this material", "DOWNLOAD_DISABLED");
};

// Signed links for a range of page images of a view-only PDF: GET /materials/:id/pages?from=1&to=20
const pagesQuery = z.object({
  from: z.coerce.number().int().min(1).default(1),
  to: z.coerce.number().int().min(1).optional(),
});
const PAGES_PER_CALL = 50;

export const getPages = async (req, res) => {
  const { from, to } = pagesQuery.parse(req.query);
  const { material, rights } = await loadWithRights(req.user, req.params.id);
  assertView(rights);
  if (!rights.manage && !studentVisible(material)) throw new AppError(404, "MATERIAL_NOT_FOUND", "Material not found");
  if (material.kind !== "document" || material.file?.ext !== "pdf" || material.view?.status !== "ready") {
    throw conflict("Page images are not available for this material", "NO_PAGES");
  }
  const count = material.view.pageCount;
  const last = Math.min(to ?? from + PAGES_PER_CALL - 1, from + PAGES_PER_CALL - 1, count);
  if (from > count) throw badRequest(`This document has ${count} pages`, "PAGE_OUT_OF_RANGE");
  const ttl = config.storage.downloadUrlTtlSeconds;
  const storage = getStorage();
  const pages = [];
  for (let n = from; n <= last; n++) {
    pages.push({ n, url: await storage.createDownloadUrl({ key: pageKey(material, n), fileName: `page-${n}.png`, contentType: "image/png", inline: true, expiresIn: ttl }) });
  }
  res.json({
    success: true,
    data: { pageCount: count, pages, expiresAt: new Date(Date.now() + ttl * 1000), ...(rights.manage ? {} : { watermark: watermarkFor(req.user) }) },
  });
};

const setArchived = (archive) => async (req, res) => {
  const { material, rights } = await loadWithRights(req.user, req.params.id);
  assertManage(rights);
  if (archive === (material.status === "archived")) {
    throw conflict(archive ? "Material is already archived" : "Material is not archived", archive ? "ALREADY_ARCHIVED" : "NOT_ARCHIVED");
  }
  const before = snapshot(material, AUDIT_FIELDS);
  material.status = archive ? "archived" : "draft";
  await material.save();
  await auditChange(req, {
    action: archive ? "material.archive" : "material.restore",
    entityType: "material",
    doc: material,
    before,
    fields: AUDIT_FIELDS,
  });
  res.json({ success: true, data: { material: publicMaterial(material) } });
};
export const archiveMaterial = setArchived(true);
export const restoreMaterial = setArchived(false);

// Permanently removes an unverified/failed upload and its stored file (published content is archived instead).
export const discardUpload = async (req, res) => {
  const { material, rights } = await loadWithRights(req.user, req.params.id);
  assertManage(rights);
  if (material.uploadStatus === "ready") throw conflict("Verified materials are archived, not deleted", "ALREADY_READY");
  await removeStoredAsset(material).catch(() => {});
  await material.deleteOne();
  await recordAudit(req, { action: "material.discard", entityType: "material", entityId: material._id, meta: { title: material.title } });
  res.json({ success: true, data: { message: "Upload discarded" } });
};
