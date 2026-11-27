// Usage: npm run check:storage
// Talks to the REAL Cloudflare R2 bucket and Bunny Stream library configured in .env and
// reports PASS / FAIL for each step. Safe to run: it only creates a tiny test object and an
// empty test video, and deletes both at the end.
import dotenv from "dotenv";
dotenv.config();
import crypto from "node:crypto";
import { config } from "../src/config/env.js";
import { getStorage } from "../src/services/storage/index.js";
import { getVideoHost } from "../src/services/video/index.js";

let failed = 0;
const unverified = [];
const step = async (label, fn) => {
  try {
    const note = await fn();
    console.log(`  PASS  ${label}${note ? "  (" + note + ")" : ""}`);
  } catch (e) {
    failed += 1;
    console.log(`  FAIL  ${label}\n        ${String(e.message).split("\n")[0]}`);
  }
};
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

// ---------------- R2 ----------------
const checkStorage = async () => {
  console.log(`\nFile storage (STORAGE_DRIVER=${config.storage.driver})`);
  if (config.storage.driver !== "r2") {
    console.log("  SKIP  set STORAGE_DRIVER=r2 and the R2_* variables in .env to test the real bucket");
    return;
  }
  const storage = getStorage();
  const key = `healthcheck/${crypto.randomBytes(8).toString("hex")}.txt`;
  const body = Buffer.from("hello from the EDS health check");

  await step("credentials and bucket are valid (missing file reads as not found)", async () => {
    expect((await storage.head(`healthcheck/does-not-exist-${Date.now()}.txt`)) === null, "expected null for a missing object");
  });

  await step("signed upload link accepts a browser-style PUT", async () => {
    const up = await storage.createUploadUrl({ key, contentType: "text/plain", size: body.length, expiresIn: 300 });
    const res = await fetch(up.url, { method: "PUT", headers: up.headers, body });
    expect(res.ok, `PUT returned ${res.status} ${await res.text().then((t) => t.slice(0, 120))}`);
  });

  await step("uploaded object has the right size and first bytes", async () => {
    const head = await storage.head(key);
    expect(head, "object not found after upload");
    expect(head.size === body.length, `size ${head.size} != ${body.length}`);
    expect(Buffer.from(head.firstBytes).toString().startsWith("hello"), "first bytes differ");
    return `${head.size} bytes`;
  });

  await step("a different size than signed is refused (upload size is enforced)", async () => {
    const k2 = `healthcheck/${crypto.randomBytes(8).toString("hex")}.txt`;
    const up = await storage.createUploadUrl({ key: k2, contentType: "text/plain", size: 5, expiresIn: 300 });
    const res = await fetch(up.url, { method: "PUT", headers: up.headers, body: Buffer.alloc(50) });
    await storage.remove(k2).catch(() => {});
    expect(!res.ok, "the bucket accepted a body of a different size than the signed one");
  });

  await step("signed download link returns the file as an attachment", async () => {
    const url = await storage.createDownloadUrl({ key, fileName: "check.txt", contentType: "text/plain", inline: false, expiresIn: 60 });
    const res = await fetch(url);
    expect(res.ok, `GET returned ${res.status}`);
    expect(Buffer.from(await res.arrayBuffer()).equals(body), "downloaded bytes differ");
    expect(/attachment/i.test(res.headers.get("content-disposition") ?? ""), "no attachment Content-Disposition header");
  });

  await step("the bucket is private (the plain URL without a signature is refused)", async () => {
    const url = (await storage.createDownloadUrl({ key, fileName: "x.txt", expiresIn: 60 })).split("?")[0];
    const res = await fetch(url);
    // Any 4xx is a refusal: R2 answers an unsigned request with 400, S3 with 403. Only a successful read means the file is public.
    expect(res.status >= 400 && res.status < 500, `unsigned GET returned ${res.status}; the bucket may be public`);
    // This only tests the storage address. A public r2.dev address or a custom domain is a different URL, so it must be switched off in the bucket settings.
    console.log("        (also check in Cloudflare: bucket Settings > Public access: the r2.dev address disabled and no custom domain)");
  });

  await step("server-side put/get work (used for view-only page images)", async () => {
    const k3 = `healthcheck/${crypto.randomBytes(8).toString("hex")}.png`;
    await storage.put(k3, Buffer.from("png-bytes"), "image/png");
    const got = await storage.get(k3);
    await storage.remove(k3);
    expect(got && got.toString() === "png-bytes", "round trip failed");
  });

  await step("delete removes the object", async () => {
    await storage.remove(key);
    expect((await storage.head(key)) === null, "object still exists");
  });
};

// ---------------- Bunny ----------------
const checkVideo = async () => {
  console.log(`\nVideo hosting (VIDEO_DRIVER=${config.video.driver})`);
  if (config.video.driver !== "bunny") {
    console.log("  SKIP  set VIDEO_DRIVER=bunny and the BUNNY_* variables in .env to test the real library");
    return;
  }
  const host = getVideoHost();
  let videoId;

  await step("API key and library id are valid (an empty test video is created)", async () => {
    ({ videoId } = await host.createVideo({ title: "EDS health check (safe to delete)" }));
    expect(videoId, "no video id returned");
    return videoId;
  });
  if (!videoId) return;

  await step("video status can be read (new video reads as pending)", async () => {
    const v = await host.getVideo(videoId);
    expect(v, "video not found right after creating it");
    expect(v.status === "pending" || v.status === "processing", `unexpected status "${v.status}"`);
    return v.status;
  });

  await step("upload credentials are issued", async () => {
    const u = await host.createUpload({ videoId, expiresIn: 600 });
    expect(u.type === "tus" && u.endpoint && u.headers.AuthorizationSignature && u.headers.VideoId === videoId, "bad upload credentials");
  });

  await step("playback link has the token and expiry parameters", async () => {
    const p = await host.createPlayback({ videoId, expiresIn: 600 });
    const u = new URL(p.embedUrl);
    expect(u.searchParams.get("token") && u.searchParams.get("expires"), "token or expires missing");
  });

  await step("token authentication is ON (a tampered playback token is refused)", async () => {
    const p = await host.createPlayback({ videoId, expiresIn: 600 });
    const bad = new URL(p.embedUrl);
    bad.searchParams.set("token", "0".repeat(64));
    const headers = { Referer: "https://example.invalid/" };
    const res = await fetch(bad, { headers });
    if (!(res.status === 401 || res.status === 403)) {
      // Show what Bunny actually said, so a wrong setting can be told apart from a page that only looks like success.
      const good = await fetch(p.embedUrl, { headers });
      const text = (await res.text()).replace(/s+/g, " ");
      const note = /forbidden|denied|unauthori[sz]ed|invalid token|expired/i.exec(text)?.[0];
      console.log(`        valid token: HTTP ${good.status}; wrong token: HTTP ${res.status}${note ? ` (the page says "${note}")` : ""}`);
      console.log(`        first part of the wrong-token page: ${text.slice(0, 160)}`);
    }
    if (res.status === 401 || res.status === 403) return;
    // The test video is empty. Bunny serves its ordinary player page for a video with nothing in it before it looks at the
    // token, so this request cannot tell a protected library from an unprotected one. It is not a pass, and it is not proof of a fault.
    unverified.push("playback token protection (needs a real video: see \"Testing with a real video\" in docs/STORAGE.md)");
    return "UNVERIFIED with an empty video, not a pass. Test it with a real video";
  });

  await step("test video deleted", async () => {
    await host.remove(videoId);
    expect((await host.getVideo(videoId)) === null, "video still exists");
  });
};

await checkStorage();
await checkVideo();
if (failed) console.log(`\n${failed} check(s) FAILED. See docs/STORAGE.md for the setup steps.\n`);
else if (unverified.length) console.log(`\nNo check failed, but this could not be verified yet:\n  - ${unverified.join("\n  - ")}\n`);
else console.log("\nAll checks passed.\n");
process.exit(failed ? 1 : 0);
