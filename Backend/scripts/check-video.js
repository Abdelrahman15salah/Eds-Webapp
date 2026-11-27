// Usage: npm run check:video
// Read-only. Lists the newest videos in the real Bunny Stream library configured in .env, with what Bunny itself says
// about each one (status, size, length, encoding progress). Use it to see whether an upload really reached Bunny.
// It never prints your API key and changes nothing.
import dotenv from "dotenv";
dotenv.config();
import { config } from "../src/config/env.js";

if (config.video.driver !== "bunny") {
  console.log("Set VIDEO_DRIVER=bunny and the BUNNY_* variables in .env first.");
  process.exit(1);
}
const { libraryId, apiKey } = config.video;

const STATUS = ["created (no file yet)", "uploaded", "processing", "transcoding", "finished (playable)", "error", "upload failed", "captions"];
const res = await fetch(`https://video.bunnycdn.com/library/${libraryId}/videos?page=1&itemsPerPage=15&orderBy=date`, {
  headers: { AccessKey: apiKey, Accept: "application/json" },
});
if (!res.ok) {
  console.log(`Bunny answered ${res.status}. ${res.status === 401 ? "The API key or library id in .env is wrong." : ""}`);
  process.exit(1);
}
const data = await res.json();
const items = data.items ?? [];
console.log(`\nBunny library ${libraryId}: ${data.totalItems ?? items.length} video(s). Newest first:\n`);
if (!items.length) console.log("  (the library is empty)");
for (const v of items) {
  const mb = (n) => (n ? `${(n / 1048576).toFixed(1)} MB` : "0 MB");
  console.log(`  ${String(v.title).slice(0, 40).padEnd(40)}  ${STATUS[v.status] ?? v.status}`);
  console.log(`      stored ${mb(v.storageSize)} · length ${Math.round(v.length ?? 0)} s · encoding ${v.encodeProgress ?? 0}% · added ${v.dateUploaded}`);
  console.log(`      id ${v.guid}${v.availableResolutions ? ` · resolutions ${v.availableResolutions}` : ""}`);
}
console.log("");
