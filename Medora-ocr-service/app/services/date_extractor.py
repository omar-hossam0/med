"""Extract and normalize document dates (ISO YYYY-MM-DD and Egyptian DD/MM/YYYY)."""

from __future__ import annotations

import re
from datetime import date
from typing import Optional

# Normalize Arabic-Indic and Eastern Arabic-Indic digits to ASCII
_DIGIT_TRANSLATION = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")

_MONTH_NAMES: dict[str, int] = {
    # English
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
    # Arabic
    "يناير": 1, "فبراير": 2, "مارس": 3, "أبريل": 4, "ابريل": 4,
    "مايو": 5, "يونيو": 6, "يوليو": 7, "أغسطس": 8, "اغسطس": 8,
    "سبتمبر": 9, "أكتوبر": 10, "اكتوبر": 10, "نوفمبر": 11, "ديسمبر": 12,
}

# ISO: YYYY-MM-DD or YYYY/MM/DD
_ISO_RE = re.compile(r"(?<!\d)(20\d{2}|19\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)")
# Egyptian day-first: DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
_DMY_RE = re.compile(r"(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|19\d{2})(?!\d)")
# Named month: 15 Oct 2026 / 15 أكتوبر 2026
_MONTH_PATTERN = "|".join(sorted(_MONTH_NAMES.keys(), key=len, reverse=True))
_NAMED_DMY_RE = re.compile(
    rf"(?<!\d)(\d{{1,2}})\s+({_MONTH_PATTERN})[,\s]+(20\d{{2}}|19\d{{2}})(?!\d)",
    flags=re.IGNORECASE,
)

# Labels that strongly indicate the primary document date (vs. date of birth)
_PRIMARY_DATE_LABELS = re.compile(
    r"(report\s*date|collection\s*date|sample\s*date|visit\s*date|exam\s*date|date\s*:|"
    r"تاريخ\s*التقرير|تاريخ\s*العينة|تاريخ\s*الكشف|تاريخ\s*التحليل|التاريخ\s*:?)",
    flags=re.IGNORECASE,
)
_DOB_LABELS = re.compile(
    r"(dob|date\s*of\s*birth|birth\s*date|تاريخ\s*الميلاد|الميلاد)",
    flags=re.IGNORECASE,
)


def normalize_digits(text: str) -> str:
    return text.translate(_DIGIT_TRANSLATION)


def _safe_date(year: int, month: int, day: int) -> Optional[str]:
    if not (1950 <= year <= 2099):
        return None
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def _find_dates_in_line(line: str) -> list[str]:
    normalized = normalize_digits(line)
    found: list[str] = []

    for m in _ISO_RE.finditer(normalized):
        iso = _safe_date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if iso:
            found.append(iso)

    for m in _DMY_RE.finditer(normalized):
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        iso = _safe_date(y, mo, d)
        if iso:
            found.append(iso)

    for m in _NAMED_DMY_RE.finditer(normalized):
        d = int(m.group(1))
        mo = _MONTH_NAMES.get(m.group(2).lower())
        y = int(m.group(3))
        if mo:
            iso = _safe_date(y, mo, d)
            if iso:
                found.append(iso)

    return found


def extract_document_date(raw_text: str, lines: Optional[list[str]] = None) -> Optional[str]:
    """Extract the most likely document date in ISO YYYY-MM-DD format.

    Prioritizes dates on lines labeled as Report/Visit/Collection Date and avoids
    picking Date of Birth (DOB) when another document date is present.
    """
    source_lines = lines if lines else raw_text.splitlines()
    fallback_candidates: list[str] = []

    for line in source_lines:
        dates = _find_dates_in_line(line)
        if not dates:
            continue
        if _DOB_LABELS.search(line) and not _PRIMARY_DATE_LABELS.search(line):
            continue
        if _PRIMARY_DATE_LABELS.search(line):
            return dates[0]
        fallback_candidates.extend(dates)

    if fallback_candidates:
        return fallback_candidates[0]

    # Last resort: scan full text
    all_dates = _find_dates_in_line(raw_text)
    return all_dates[0] if all_dates else None
