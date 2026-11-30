// Usage: npm run assets
// Makes small web versions of the brand assets. The originals (huge PNGs) are read from the design folder and never changed.
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const SRC = process.env.EDS_ASSETS || "D:/EDS/EDS/Logos/EDS Assets";
const OUT = path.resolve("public/brand");
fs.mkdirSync(OUT, { recursive: true });

const jobs = [
  // logos (transparent)
  ["New Logo/EDS Horizontal Simple.png", "logo-horizontal.webp", { width: 1000 }, { quality: 90 }],
  ["New Logo/EDS Horizontal Transparent.png", "logo-full.webp", { width: 1600 }, { quality: 90 }],
  ["New Logo/EDS Icon New Transparent.png", "icon.webp", { width: 512 }, { quality: 82 }],
  ["New Logo/EDS Academy New Transparent.png", "logo-academy.webp", { width: 640 }, { quality: 90 }],
  // backgrounds
  ["BackGrounds/Presentations.png", "bg-hero.webp", { width: 2400 }, { quality: 78 }],
  ["BackGrounds/Golden Orbit Nebula Backdrop.png", "bg-nebula.webp", { width: 1000 }, { quality: 62 }],
  ["BackGrounds/Violet Space Horizon and Gold Arcs-2.png", "bg-horizon.webp", { width: 600 }, { quality: 60 }], // sits behind the sidebar under a dark veil, so it can be small
];

for (const [from, to, resize, webp] of jobs) {
  const info = await sharp(path.join(SRC, from)).resize(resize).webp(webp).toFile(path.join(OUT, to));
  console.log(to.padEnd(22), `${info.width}x${info.height}`, `${Math.round(info.size / 1024)} KB`);
}

// light-mode backgrounds: the same pictures with the darkness turned into light (colors keep their hue), so the page keeps its look
for (const n of ["hero", "nebula", "horizon"]) {
  const info = await sharp(path.join(OUT, `bg-${n}.webp`)).negate({ alpha: false }).modulate({ hue: 180, saturation: 0.7, brightness: 1.05 }).webp({ quality: 62 }).toFile(path.join(OUT, `bg-${n}-light.webp`));
  console.log(`bg-${n}-light.webp`.padEnd(22), `${info.width}x${info.height}`, `${Math.round(info.size / 1024)} KB`);
}

// browser tab icon
const icon = await sharp(path.join(SRC, "New Logo/EDS Icon New Transparent.png")).resize(256, 256, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
fs.writeFileSync(path.resolve("src/app/icon.png"), icon);
console.log("icon.png written");
