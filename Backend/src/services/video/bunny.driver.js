import crypto from "node:crypto";
import { config } from "../../config/env.js";

// Bunny Stream. Videos are uploaded straight from the browser with TUS using a short-lived
// signature, and played through signed embed URLs (enable "Token Authentication" on the
// library, turn off "MP4 Fallback"/original downloads, and restrict allowed referrers/domains).
// Written against Bunny's documented API; verify against your own library before launch.
const API = "https://video.bunnycdn.com";
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

const call = async (method, path, body) => {
  const res = await fetch(`${API}/library/${config.video.libraryId}${path}`, {
    method,
    headers: { AccessKey: config.video.apiKey, "Content-Type": "application/json", Accept: "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Bunny ${method} ${path} failed with ${res.status}`);
  return res.status === 204 ? {} : res.json();
};

// Bunny status codes: 0 created, 1 uploaded, 2 processing, 3 transcoding, 4 finished, 5 error, 6 upload failed
const mapStatus = (code) => (code === 4 ? "ready" : code === 5 || code === 6 ? "failed" : code === 0 ? "pending" : "processing");

export const bunnyVideo = {
  name: "bunny",

  async createVideo({ title }) {
    const v = await call("POST", "/videos", { title });
    return { videoId: v.guid };
  },

  async createUpload({ videoId, expiresIn }) {
    const expires = Math.floor(Date.now() / 1000) + expiresIn;
    const { libraryId, apiKey } = config.video;
    return {
      type: "tus",
      endpoint: `${API}/tusupload`,
      headers: {
        AuthorizationSignature: sha256(`${libraryId}${apiKey}${expires}${videoId}`),
        AuthorizationExpire: String(expires),
        VideoId: videoId,
        LibraryId: String(libraryId),
      },
      expiresAt: new Date(expires * 1000),
    };
  },

  async getVideo(videoId) {
    const v = await call("GET", `/videos/${videoId}`);
    return v ? { status: mapStatus(v.status), durationSec: v.length ?? 0, size: v.storageSize ?? 0 } : null;
  },

  async createPlayback({ videoId, expiresIn }) {
    const expires = Math.floor(Date.now() / 1000) + expiresIn;
    const token = sha256(`${config.video.tokenKey}${videoId}${expires}`);
    return {
      embedUrl: `https://iframe.mediadelivery.net/embed/${config.video.libraryId}/${videoId}?token=${token}&expires=${expires}`,
      expiresAt: new Date(expires * 1000),
    };
  },

  // Downloads use the library's MP4 Fallback files through the pull zone, signed with the pull zone's own Token Authentication key.
  supportsDownload() {
    return Boolean(config.video.cdnHostname && config.video.cdnTokenKey);
  },

  async createDownload({ videoId, expiresIn }) {
    const expires = Math.floor(Date.now() / 1000) + expiresIn;
    const path = `/${videoId}/${config.video.downloadFile}`;
    // Token Authentication: base64url(SHA256(key + path + expires)), no padding.
    const token = crypto.createHash("sha256").update(`${config.video.cdnTokenKey}${path}${expires}`).digest("base64url");
    return { url: `https://${config.video.cdnHostname}${path}?token=${token}&expires=${expires}`, expiresAt: new Date(expires * 1000) };
  },

  async remove(videoId) {
    await call("DELETE", `/videos/${videoId}`);
  },
};
