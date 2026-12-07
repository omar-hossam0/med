"""Minimal, dependency-free PDF writer for tests.

The service has a *digital PDF* path (pdfplumber) that never touches Tesseract.
That path is the only way to exercise the full OCR contract on a machine where
the Tesseract binary is not installed, so the tests need real PDFs — not a mock.

This writes a valid PDF 1.4 with a correct cross-reference table. It is
deliberately tiny: Helvetica, one text line per entry, no images.
"""

from __future__ import annotations

from typing import Sequence


def _escape_pdf_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def make_pdf(pages: Sequence[Sequence[str]]) -> bytes:
    """Build a PDF with one text line per string in each page.

    ``make_pdf([["Report Date: 15/10/2026", "Hemoglobin: 13.8 g/dL"]])``
    produces a single-page document.
    """
    if not pages:
        raise ValueError("make_pdf requires at least one page")

    # 1 catalog, 2 pages tree, 3 font, then two objects per page.
    page_numbers = [4 + 2 * i for i in range(len(pages))]

    objects: dict[int, bytes] = {}
    kids = " ".join(f"{num} 0 R" for num in page_numbers)
    objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[2] = f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode("ascii")
    objects[3] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"

    for index, lines in enumerate(pages):
        page_num = 4 + 2 * index
        content_num = page_num + 1

        commands = ["BT", "/F1 12 Tf", "72 720 Td"]
        for line_index, line in enumerate(lines):
            if line_index:
                commands.append("0 -18 Td")
            commands.append(f"({_escape_pdf_text(str(line))}) Tj")
        commands.append("ET")
        stream = "\n".join(commands).encode("latin-1", errors="replace")

        objects[page_num] = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {content_num} 0 R >>"
        ).encode("ascii")
        objects[content_num] = (
            f"<< /Length {len(stream)} >>\nstream\n".encode("ascii")
            + stream
            + b"\nendstream"
        )

    highest = max(objects)
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: dict[int, int] = {}
    for num in range(1, highest + 1):
        offsets[num] = len(out)
        out += f"{num} 0 obj\n".encode("ascii")
        out += objects[num]
        out += b"\nendobj\n"

    xref_offset = len(out)
    out += f"xref\n0 {highest + 1}\n".encode("ascii")
    out += b"0000000000 65535 f \n"
    for num in range(1, highest + 1):
        out += f"{offsets[num]:010d} 00000 n \n".encode("ascii")

    out += (
        f"trailer\n<< /Size {highest + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref_offset}\n%%EOF\n"
    ).encode("ascii")

    return bytes(out)
