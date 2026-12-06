import sharp from "sharp";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";

// A faint personal mark on everything a student views or downloads, so a leak can be traced to a person.
// The mark is the student's first name and initial plus a short code (the last 6 characters of their account id).
// Staff find the person by typing the code in the Users search. It is burned into the picture on the server:
// there is no overlay to delete in the browser.

export const userCode = (user) => String(user._id).slice(-6).toUpperCase();

// Latin letters only: the mark is drawn with a standard font, which has no Arabic. A name that is not Latin keeps just the code.
const latin = (s) => s.replace(/[^A-Za-z.' -]/g, "").replace(/\s+/g, " ").trim();
export const markText = (user) => {
  const parts = latin(user.userName ?? "").split(" ").filter(Boolean);
  const name = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : (parts[0] ?? "");
  return `${name ? `${name} · ` : ""}EDS-${userCode(user)}`;
};

// Very faint: readable on a close look, on a zoomed screenshot or after raising the contrast.
const OPACITY = 0.09;
const GREY = 0x70;
const escapeXml = (s) => s.replace(/[<>&"']/g, "");

// Draws the mark over an image (PNG, JPEG or WebP) in a diagonal tile, and returns the same format.
export const stampImage = async (buffer, text) => {
  const img = sharp(buffer, { failOn: "none" });
  const { width = 800, height = 1100, format } = await img.metadata();
  const size = Math.max(11, Math.round(Math.min(width, height) / 55));
  const tileW = Math.round(size * 22);
  const tileH = Math.round(size * 11);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs><pattern id="t" width="${tileW}" height="${tileH}" patternUnits="userSpaceOnUse" patternTransform="rotate(-24)">
<text x="${size}" y="${Math.round(tileH / 2)}" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="${size}" font-weight="700" fill="rgb(${GREY},${GREY},${GREY})" fill-opacity="${OPACITY}">${escapeXml(text)}</text>
</pattern></defs><rect width="100%" height="100%" fill="url(#t)"/></svg>`;
  const out = img.composite([{ input: Buffer.from(svg), top: 0, left: 0 }]);
  if (format === "jpeg") return out.jpeg({ quality: 92 }).toBuffer();
  if (format === "webp") return out.webp({ quality: 92 }).toBuffer();
  return out.png().toBuffer();
};

// Draws the mark in a diagonal tile on every page of a PDF.
export const stampPdf = async (buffer, text) => {
  const doc = await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const size = Math.max(9, Math.min(width, height) / 55);
    const stepX = size * 22;
    const stepY = size * 11;
    for (let y = -height; y < height * 2; y += stepY) {
      for (let x = -width; x < width * 2; x += stepX) {
        page.drawText(text, { x, y, size, font, color: rgb(GREY / 255, GREY / 255, GREY / 255), opacity: OPACITY, rotate: degrees(24) });
      }
    }
  }
  return Buffer.from(await doc.save());
};

// The mark as it is described to the browser (for the faint overlay on videos).
export const watermarkFor = (user) => ({ text: markText(user) });
