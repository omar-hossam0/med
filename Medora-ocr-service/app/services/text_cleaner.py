"""Clean and organize extracted medical OCR lines by removing non-medical clutter."""

from __future__ import annotations

import re
from typing import Optional

# Lines matching these patterns are typically clinic/lab administrative clutter
# (addresses, booking phones, working hours, social links, page footers).
_NOISE_PATTERNS: tuple[re.Pattern[str], ...] = (
    # Booking / contact / phone / WhatsApp / hotline lines
    re.compile(
        r"(للحجز|للاستفسار|تليفون|موبايل|هاتف|فاكس|واتس\s*اب|واتساب|الخط\s*الساحن|الخط\s*الساخن|"
        r"\b(tel|phone|mob|mobile|fax|whatsapp|hotline|call\s*us|for\s*booking)\b)",
        flags=re.IGNORECASE,
    ),
    # Egyptian mobile numbers (010/011/012/015) or short hotlines when on a non-clinical line
    re.compile(r"^\s*(?:[\w\u0600-\u06FF\s:/-]{0,25})?(?:\+?2?01[0125]\d{8}|1[69]\d{3})(?:\s*[-/|]\s*(?:\+?2?01[0125]\d{8}|1[69]\d{3}))*\s*$"),
    # Clinic working hours / days
    re.compile(
        r"(مواعيد\s*(العيادة|العمل|الاستقبال)|أيام\s*العمل|ساعات\s*العمل|"
        r"\b(working\s*hours|clinic\s*hours|open\s*daily)\b)",
        flags=re.IGNORECASE,
    ),
    # Standalone weekday schedules like "الأحد - الثلاثاء - الخميس"
    re.compile(
        r"^(?:[\s:–—-]+|(?:السبت|الأحد|الاحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة|يومياً))+$"
    ),
    # Addresses / directions / landmarks / branch listings
    re.compile(
        r"(بجوار|أمام\s+|امام\s+|أعلى\s+|اعلي\s+|أعلي\s+|ناصية|كمين|تقاطع|محطة\s*مترو|"
        r"الدور\s*(الأول|الثاني|الثالث|الرابع|الخامس|\d+)|شقة\s*\d+|عمارة\s*\d+|"
        r"العنوان\s*:|فروعنا|\b(address|branch|branches|floor|suite|street|st\.)\b\s*:?)",
        flags=re.IGNORECASE,
    ),
    # URLs, emails, social handles
    re.compile(r"(https?://|www\.|facebook\.com|instagram\.com|@[\w.]+|[\w.+-]+@[\w-]+\.[\w.-]+)", flags=re.IGNORECASE),
    # Page counters and pure decorative separators
    re.compile(r"^\s*(?:page\s*\d+(?:\s*of\s*\d+)?|صفحة\s*\d+(?:\s*من\s*\d+)?)\s*$", flags=re.IGNORECASE),
    re.compile(r"^[\s\-_=*~•·.،,:;|/\\]+$"),
)

# Medical signals: if a line contains any of these, never discard it as noise
_CLINICAL_KEEP_RE = re.compile(
    r"(\b(rx|hb|hgb|wbc|rbc|cbc|plt|mcv|mch|tsh|ft3|ft4|hba1c|alt|ast|crp|esr|bun|"
    r"mg/dl|g/dl|mmol/l|iu/l|u/l|mg|mcg|ml|tab|cap|syrup|drops|ointment|cream|amp|vial|"
    r"diagnosis|impression|findings|recommendation|patient|age|dob|date)\b|"
    r"(?:^|\s)(?:R/|℞)|"
    r"(الاسم|المريض|السن|العمر|التاريخ|التشخيص|العلاج|قرص|أقراص|كبسول|شراب|قطرة|مرهم|كريم|حقن|"
    r"تحليل|نتيجة|هيموجلوبين|سكر|ضغط|أشعة|تقرير|الاستنتاج|التوصيات|مرتين|ثلاث\s*مرات|يومياً|أسبوع|أيام))",
    flags=re.IGNORECASE,
)


def _normalize_line(line: str) -> str:
    return re.sub(r"[ \t]+", " ", line).strip()


def is_noise_line(line: str) -> bool:
    """Return True if a line is non-medical administrative/address/phone clutter."""
    cleaned = _normalize_line(line)
    if not cleaned:
        return True
    # Keep clinical lines unless they are purely a phone/URL/address header with no clinical content
    if _CLINICAL_KEEP_RE.search(cleaned):
        return False
    return any(pat.search(cleaned) for pat in _NOISE_PATTERNS)


def clean_and_organize_lines(
    lines: list[str],
    doc_type: Optional[str] = None,
) -> list[str]:
    """Filter out administrative clutter and deduplicate/normalize medical lines.

    Falls back to normalized non-empty lines if filtering would remove everything.
    """
    normalized_all = [_normalize_line(ln) for ln in lines if _normalize_line(ln)]
    if not normalized_all:
        return []

    filtered: list[str] = []
    seen_prev: Optional[str] = None
    for ln in normalized_all:
        if is_noise_line(ln):
            continue
        if ln == seen_prev:
            continue
        filtered.append(ln)
        seen_prev = ln

    return filtered if filtered else normalized_all
