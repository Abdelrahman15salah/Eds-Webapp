import { AppError } from "./AppError.js";

const MB = 1024 * 1024;

// Size limits in bytes.
export const LIMITS = { document: 50 * MB, image: 50 * MB, video: 500 * MB, thumbnail: 5 * MB };

// The whitelist. Anything not listed here is refused (no SVG/HTML/scripts/archives).
export const FILE_TYPES = {
  pdf: { mime: "application/pdf", kind: "document" },
  doc: { mime: "application/msword", kind: "document" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "document" },
  ppt: { mime: "application/vnd.ms-powerpoint", kind: "document" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", kind: "document" },
  xls: { mime: "application/vnd.ms-excel", kind: "document" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind: "document" },
  txt: { mime: "text/plain", kind: "document" },
  png: { mime: "image/png", kind: "image" },
  jpg: { mime: "image/jpeg", kind: "image" },
  jpeg: { mime: "image/jpeg", kind: "image" },
  webp: { mime: "image/webp", kind: "image" },
  gif: { mime: "image/gif", kind: "image" },
};

export const VIDEO_TYPES = {
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
};

export const extOf = (name) => {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(name).trim());
  return m ? m[1].toLowerCase() : "";
};

const bad = (code, msg) => new AppError(400, code, msg);

// Validates a declared upload. kind: "file" | "video" | "thumbnail".
export const resolveUpload = ({ kind, fileName, mimeType, size }) => {
  const ext = extOf(fileName);
  if (kind === "video") {
    const mime = VIDEO_TYPES[ext];
    if (!mime) throw bad("UNSUPPORTED_FILE_TYPE", `Video type .${ext || "?"} is not allowed. Allowed: ${Object.keys(VIDEO_TYPES).join(", ")}`);
    if (mimeType !== mime) throw bad("MIME_MISMATCH", "The declared content type does not match the file extension");
    if (size > LIMITS.video) throw bad("FILE_TOO_LARGE", `Videos are limited to ${LIMITS.video / MB} MB`);
    return { ext, mime, kind: "video" };
  }
  const t = FILE_TYPES[ext];
  if (!t || (kind === "thumbnail" && t.kind !== "image")) {
    const allowed = Object.entries(FILE_TYPES)
      .filter(([, v]) => kind !== "thumbnail" || v.kind === "image")
      .map(([k]) => k)
      .join(", ");
    throw bad("UNSUPPORTED_FILE_TYPE", `File type .${ext || "?"} is not allowed. Allowed: ${allowed}`);
  }
  if (mimeType !== t.mime) throw bad("MIME_MISMATCH", "The declared content type does not match the file extension");
  const max = kind === "thumbnail" ? LIMITS.thumbnail : LIMITS[t.kind];
  if (size > max) throw bad("FILE_TOO_LARGE", `${kind === "thumbnail" ? "Thumbnails" : "Files"} of this type are limited to ${max / MB} MB`);
  return { ext, mime: t.mime, kind: kind === "thumbnail" ? "image" : t.kind };
};

const startsWith = (buf, bytes, offset = 0) => bytes.every((b, i) => buf[offset + i] === b);

// Checks the first bytes of an uploaded object against its extension (stops e.g. HTML renamed to .pdf).
export const signatureMatches = (ext, bytes) => {
  const b = Buffer.from(bytes ?? []);
  if (b.length < 4) return false;
  switch (ext) {
    case "pdf": return startsWith(b, [0x25, 0x50, 0x44, 0x46]);
    case "png": return startsWith(b, [0x89, 0x50, 0x4e, 0x47]);
    case "jpg":
    case "jpeg": return startsWith(b, [0xff, 0xd8, 0xff]);
    case "gif": return startsWith(b, [0x47, 0x49, 0x46, 0x38]);
    case "webp": return startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8);
    case "docx":
    case "pptx":
    case "xlsx": return startsWith(b, [0x50, 0x4b, 0x03, 0x04]);
    case "doc":
    case "ppt":
    case "xls": return startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case "txt": return !b.includes(0); // plain text has no NUL bytes
    default: return false;
  }
};

// Content-Disposition filename safe for headers.
export const safeFileName = (name) =>
  String(name).replace(/[\r\n"\\/]/g, "_").replace(/[^\x20-\x7E\u0080-￿]/g, "_").slice(0, 150) || "file";
