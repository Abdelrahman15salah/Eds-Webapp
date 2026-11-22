// Builds a small but valid PDF (one A6 page per entry) so tests can exercise the real renderer.
export const makePdf = (pages = ["Hello"]) => {
  const objs = [];
  const add = (s) => objs.push(s) && objs.length; // returns the object number
  const kids = [];
  const catalogNo = 1;
  const pagesNo = 2;
  objs.push(null, null); // placeholders for catalog (1) and pages (2)
  const fontNo = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (const text of pages) {
    const stream = `BT /F1 24 Tf 20 100 Td (${text.replace(/[()\\]/g, "")}) Tj ET`;
    const contentNo = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageNo = add(
      `<< /Type /Page /Parent ${pagesNo} 0 R /MediaBox [0 0 300 200] /Contents ${contentNo} 0 R /Resources << /Font << /F1 ${fontNo} 0 R >> >> >>`,
    );
    kids.push(`${pageNo} 0 R`);
  }
  objs[catalogNo - 1] = `<< /Type /Catalog /Pages ${pagesNo} 0 R >>`;
  objs[pagesNo - 1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;

  let out = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogNo} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
};
