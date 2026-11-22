import { Material } from "../models/Material.model.js";
import { getStorage } from "./storage/index.js";
import { MAX_PDF_PAGES, renderPdfPages } from "./pdfPages.js";

// View-only protection: a protected PDF is turned into page images when it is verified.
// Students receive only those images (never the PDF file), so there is nothing to "save as".

const STALE_MS = 15 * 60 * 1000; // a conversion that never finished (e.g. server restart) is retried after this

export const pageKey = (m, n) => `materials/${m.module}/${m._id}/pages/${n}.png`;

// Protected PDF: a PDF document that students may not download.
export const needsPageView = (m) => m.kind === "document" && m.file?.ext === "pdf" && !m.allowDownload;

// A failed conversion is retried only when the instructor asks (complete / change download), never on every student request.
const isStale = (m, retryFailed) => {
  const s = m.view?.status ?? "none";
  if (s === "none") return true;
  if (s === "failed") return retryFailed;
  return s === "processing" && Date.now() - new Date(m.view?.startedAt ?? 0).getTime() > STALE_MS;
};

const jobs = new Set();
// Waits for running conversions (tests and graceful shutdown).
export const drainViewJobs = () => Promise.all([...jobs]);

const run = async (id) => {
  const set = (fields) => Material.updateOne({ _id: id }, { $set: fields });
  try {
    const m = await Material.findById(id);
    const storage = getStorage();
    const original = await storage.get(m.file.key);
    if (!original) throw new Error("original file not found in storage");
    let n = 0;
    for await (const png of renderPdfPages(original)) {
      n += 1;
      if (n > MAX_PDF_PAGES) throw new Error("too many pages");
      await storage.put(pageKey(m, n), png, "image/png");
    }
    if (n === 0) throw new Error("PDF has no pages");
    await set({ "view.status": "ready", "view.pageCount": n, "view.error": null });
  } catch (e) {
    await set({ "view.status": "failed", "view.error": String(e.message).slice(0, 200) });
  }
};

// Starts a background conversion. Returns immediately; poll the material's view.status.
export const startPageView = async (material) => {
  await Material.updateOne(
    { _id: material._id },
    { $set: { "view.status": "processing", "view.startedAt": new Date(), "view.pageCount": 0, "view.error": null } },
  );
  material.view = { status: "processing", startedAt: new Date(), pageCount: 0 };
  const job = run(material._id).finally(() => jobs.delete(job));
  jobs.add(job);
};

// Starts a conversion when a protected, verified PDF has no usable page images yet.
export const ensurePageView = async (material, { retryFailed = false } = {}) => {
  if (material.uploadStatus === "ready" && needsPageView(material) && isStale(material, retryFailed)) await startPageView(material);
  return material;
};

export const removePageImages = async (material) => {
  const count = material.view?.pageCount ?? 0;
  const storage = getStorage();
  for (let n = 1; n <= count; n++) await storage.remove(pageKey(material, n)).catch(() => {});
};
