import { Router } from "express";
import express from "express";
import { fakeVideo } from "../services/video/fake.driver.js";

// DEVELOPMENT ONLY. A tiny stand-in for Bunny's TUS upload endpoint, so the instructor's video upload screen can be
// tried end to end without a Bunny account. It speaks just enough of the TUS protocol (creation, offset, patch) for
// tus-js-client, and marks the video ready once every byte arrived. Mounted only with the other fake dev drivers.
const router = Router();
const uploads = new Map(); // id -> { videoId, length, offset }
let n = 0;

router.use((req, res, next) => {
  res.set("Tus-Resumable", "1.0.0");
  next();
});

// A stand-in for the downloadable MP4 of a video.
router.get("/download/:id", (req, res) => res.set({ "Content-Type": "video/mp4", "Content-Disposition": `attachment; filename="${req.params.id}.mp4"` }).send(Buffer.alloc(1024, 1)));

router.options("/*path", (req, res) => res.set({ "Tus-Version": "1.0.0", "Tus-Extension": "creation" }).status(204).end());

router.post("/", (req, res) => {
  const id = `u${++n}`;
  uploads.set(id, { videoId: req.get("VideoId"), length: Number(req.get("Upload-Length") || 0), offset: 0 });
  res.set("Location", `${req.baseUrl}/${id}`).status(201).end();
});

router.head("/:id", (req, res) => {
  const u = uploads.get(req.params.id);
  if (!u) return res.status(404).end();
  res.set({ "Upload-Offset": String(u.offset), "Upload-Length": String(u.length), "Cache-Control": "no-store" }).status(200).end();
});

router.patch("/:id", express.raw({ type: () => true, limit: "600mb" }), (req, res) => {
  const u = uploads.get(req.params.id);
  if (!u) return res.status(404).end();
  u.offset += req.body.length;
  if (u.offset >= u.length) fakeVideo.setStatus(u.videoId, "ready", 90, u.length);
  res.set("Upload-Offset", String(u.offset)).status(204).end();
});

export default router;
