import { pdf } from "pdf-to-img";

export const MAX_PDF_PAGES = 300;
export const PAGE_SCALE = 1.5; // about 890 x 1260 px for an A4 page: readable, but not print quality

// Renders each PDF page to a PNG image. Throws when the PDF is unreadable or too long.
export async function* renderPdfPages(buffer) {
  const doc = await pdf(buffer, { scale: PAGE_SCALE });
  if (doc.length > MAX_PDF_PAGES) throw new Error(`PDF_TOO_MANY_PAGES (limit ${MAX_PDF_PAGES})`);
  for await (const png of doc) yield png;
}
