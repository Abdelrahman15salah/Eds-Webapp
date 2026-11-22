// In-memory storage for development and tests. No network, no accounts.
// Tests simulate the browser's upload with fakeStorage.put(...).
const objects = new Map(); // key -> { buffer, contentType }

export const fakeStorage = {
  name: "fake",

  async createUploadUrl({ key, contentType, expiresIn }) {
    return {
      method: "PUT",
      url: `https://fake-storage.local/put/${key}?expires=${Math.floor(Date.now() / 1000) + expiresIn}`,
      headers: { "Content-Type": contentType },
    };
  },

  async head(key, sniffBytes = 16) {
    const o = objects.get(key);
    if (!o) return null;
    return { size: o.buffer.length, contentType: o.contentType, firstBytes: o.buffer.subarray(0, sniffBytes) };
  },

  async createDownloadUrl({ key, fileName, inline, expiresIn }) {
    const q = new URLSearchParams({
      expires: String(Math.floor(Date.now() / 1000) + expiresIn),
      name: fileName ?? "",
      disposition: inline ? "inline" : "attachment",
    });
    return `https://fake-storage.local/get/${key}?${q}`;
  },

  async get(key) {
    return objects.get(key)?.buffer ?? null;
  },

  async put(key, buffer, contentType = "application/octet-stream") {
    objects.set(key, { buffer: Buffer.from(buffer), contentType });
  },

  async remove(key) {
    objects.delete(key);
  },

  // --- test helpers ---
  has: (key) => objects.has(key),
  keys: () => [...objects.keys()],
  reset: () => objects.clear(),
};
