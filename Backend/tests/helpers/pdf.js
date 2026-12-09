/**
 * Minimal PDF writer for tests.
 *
 * The OCR service's *digital PDF* path uses pdfplumber and never touches
 * Tesseract, which makes it the only way to exercise the full upload -> OCR ->
 * store pipeline on a machine without the Tesseract binary. That needs a real
 * PDF, so this builds one with a valid cross-reference table.
 */

function escapePdfText(text) {
  return String(text)
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

/**
 * @param {string[][]} pages one array of text lines per page
 * @returns {Buffer}
 */
function makePdf(pages) {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error("makePdf requires at least one page");
  }

  const pageNumbers = pages.map((_, index) => 4 + 2 * index);
  const objects = new Map();

  objects.set(1, Buffer.from("<< /Type /Catalog /Pages 2 0 R >>", "latin1"));
  objects.set(
    2,
    Buffer.from(
      `<< /Type /Pages /Kids [${pageNumbers.map((n) => `${n} 0 R`).join(" ")}] /Count ${pages.length} >>`,
      "latin1"
    )
  );
  objects.set(3, Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", "latin1"));

  pages.forEach((lines, index) => {
    const pageNum = 4 + 2 * index;
    const contentNum = pageNum + 1;

    const commands = ["BT", "/F1 12 Tf", "72 720 Td"];
    lines.forEach((line, lineIndex) => {
      if (lineIndex > 0) commands.push("0 -18 Td");
      commands.push(`(${escapePdfText(line)}) Tj`);
    });
    commands.push("ET");

    const stream = Buffer.from(commands.join("\n"), "latin1");

    objects.set(
      pageNum,
      Buffer.from(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ` +
          `/Resources << /Font << /F1 3 0 R >> >> /Contents ${contentNum} 0 R >>`,
        "latin1"
      )
    );
    objects.set(
      contentNum,
      Buffer.concat([
        Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, "latin1"),
        stream,
        Buffer.from("\nendstream", "latin1"),
      ])
    );
  });

  const highest = Math.max(...objects.keys());
  const chunks = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  let length = chunks[0].length;
  const offsets = new Map();

  for (let num = 1; num <= highest; num += 1) {
    const body = objects.get(num);
    if (!body) throw new Error(`makePdf: object ${num} missing`);
    offsets.set(num, length);
    const header = Buffer.from(`${num} 0 obj\n`, "latin1");
    const footer = Buffer.from("\nendobj\n", "latin1");
    chunks.push(header, body, footer);
    length += header.length + body.length + footer.length;
  }

  const xrefOffset = length;
  const xrefLines = [`xref\n0 ${highest + 1}\n`, "0000000000 65535 f \n"];
  for (let num = 1; num <= highest; num += 1) {
    xrefLines.push(`${String(offsets.get(num)).padStart(10, "0")} 00000 n \n`);
  }
  xrefLines.push(`trailer\n<< /Size ${highest + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  chunks.push(Buffer.from(xrefLines.join(""), "latin1"));

  return Buffer.concat(chunks);
}

module.exports = { makePdf };
