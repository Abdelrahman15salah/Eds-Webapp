// In-memory video host for development and tests.
const videos = new Map(); // id -> { title, status, durationSec, size }
let n = 0;

export const fakeVideo = {
  name: "fake",

  async createVideo({ title }) {
    const videoId = `fake-video-${++n}`;
    videos.set(videoId, { title, status: "pending", durationSec: 0, size: 0 });
    return { videoId };
  },

  async createUpload({ videoId, expiresIn }) {
    const expires = Math.floor(Date.now() / 1000) + expiresIn;
    return {
      type: "tus",
      endpoint: process.env.FAKE_STORAGE_BASE !== undefined ? "/fake-video/tusupload" : "https://fake-video.local/tusupload",
      headers: { AuthorizationSignature: "fake", AuthorizationExpire: String(expires), VideoId: videoId, LibraryId: "fake" },
      expiresAt: new Date(expires * 1000),
    };
  },

  async getVideo(videoId) {
    const v = videos.get(videoId);
    return v ? { status: v.status, durationSec: v.durationSec, size: v.size } : null;
  },

  async createPlayback({ videoId, expiresIn }) {
    const expires = Math.floor(Date.now() / 1000) + expiresIn;
    return { embedUrl: `https://fake-video.local/embed/${videoId}?token=fake&expires=${expires}`, expiresAt: new Date(expires * 1000) };
  },

  supportsDownload: () => true,

  async createDownload({ videoId, expiresIn }) {
    const expires = Math.floor(Date.now() / 1000) + expiresIn;
    const base = process.env.FAKE_STORAGE_BASE !== undefined ? "/fake-video/tusupload/download" : "https://fake-video.local/download";
    return { url: `${base}/${videoId}`, expiresAt: new Date(expires * 1000) };
  },

  async remove(videoId) {
    videos.delete(videoId);
  },

  // --- test helpers ---
  setStatus(videoId, status, durationSec = 60, size = 1000) {
    const v = videos.get(videoId);
    if (v) Object.assign(v, { status, durationSec, size });
  },
  has: (id) => videos.has(id),
  reset: () => videos.clear(),
};
