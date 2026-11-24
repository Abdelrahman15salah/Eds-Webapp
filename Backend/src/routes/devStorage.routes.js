import { Router } from "express";
import express from "express";
import { fakeStorage } from "../services/storage/fake.driver.js";

// DEVELOPMENT ONLY. Lets a browser really upload to and download from the in-memory fake storage,
// the way it would use signed links to Cloudflare R2. Mounted only when FAKE_STORAGE_BASE is set (see scripts/dev-memory.js)
// and never in production.
const router = Router();
const keyOf = (req) => [].concat(req.params.key).join("/");

router.put("/put/*key", express.raw({ type: () => true, limit: "120mb" }), async (req, res) => {
  await fakeStorage.put(keyOf(req), req.body, req.get("content-type") || "application/octet-stream");
  res.status(200).end();
});

router.get("/get/*key", async (req, res) => {
  const key = keyOf(req);
  const head = await fakeStorage.head(key, 1);
  if (!head) return res.status(404).json({ success: false, error: { code: "NOT_FOUND", message: "No such file" } });
  const name = String(req.query.name || "file").replace(/[\r\n"\\]/g, "_");
  res.set({
    "Content-Type": head.contentType,
    "Content-Disposition": `${req.query.disposition === "inline" ? "inline" : "attachment"}; filename="${name}"`,
    "Cache-Control": "private, no-store",
  });
  res.send(await fakeStorage.get(key));
});

export default router;
