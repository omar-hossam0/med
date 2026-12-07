"""Bilingual (Arabic + English) medical document type classifier."""

from __future__ import annotations

import re
from typing import Optional

# Weighted keyword patterns for the 4 CareOS document types
_PATTERNS: dict[str, list[tuple[str, int]]] = {
    "lab_result": [
        (r"\b(cbc|hba1c|hemoglobin|haemoglobin|wbc|rbc|platelets|hematocrit|mcv|mch)\b", 3),
        (r"\b(glucose|fasting|creatinine|urea|uric acid|bilirubin|alt|ast|sgpt|sgot|alp)\b", 3),
        (r"\b(tsh|ft3|ft4|cholesterol|triglycerides|hdl|ldl|esr|crp|ferritin|vitamin d)\b", 3),
        (r"\b(reference\s*range|normal\s*range|ref\.?\s*range|specimen|lab\s*no|laboratory)\b", 4),
        (r"\b(mg/dl|g/dl|mmol/l|u/l|iu/l|x10\^|10\^3|10\^9|fl|pg)\b", 2),
        (r"(نتائج\s*التحاليل|نتيجة\s*تحليل|معمل|مختبر|المختبر|البرج|ألفا\s*لاب|رويال\s*لاب)", 4),
        (r"(النسبة\s*الطبيعية|المعدل\s*الطبيعي|هيموجلوبين|صورة\s*دم|سكر\s*صائم|سكر\s*تراكمي)", 3),
        (r"(وظائف\s*كبد|وظائف\s*كلى|تحليل\s*بول|تحليل\s*براز|غدة\s*درقية|كوليسترول|دهون\s*ثلاثية)", 3),
    ],
    "prescription": [
        (r"(^|\s)(rx|℞)[\s:/.-]", 5),
        (r"\b(prescription|dosage|sig:|dispense|refill)\b", 4),
        (r"\b(tab\.?|tablet|tablets|cap\.?|capsule|capsules|syrup|susp\.?|ointment|cream|drops|amp\.?|vial)\b", 3),
        (r"\b(once\s*daily|twice\s*daily|three\s*times|bid|tid|qid|od|prn|po|im|iv|before\s*meals|after\s*meals)\b", 3),
        (r"(روشتة|روشة|وصفة\s*طبية|تذكرة\s*طبية)", 5),
        (r"(قرص|أقراص|كبسول|كبسولة|كبسولات|شراب|مرهم|كريم|قطرة|حقن|أمبول|لبوس|فوار)", 3),
        (r"(قبل\s*الأكل|بعد\s*الأكل|صباحاً|مساءً|يومياً|كل\s*\d+\s*ساعات|مرة\s*يومياً|مرتين|ثلاث\s*مرات)", 3),
        (r"(عيادة|أخصائي|استشاري|دكتور|أ\.د\.|د/)", 1),
    ],
    "radiology": [
        (r"\b(radiology|x-?ray|ct\s*scan|mri|ultrasound|sonography|doppler|mammogram|echocardiogram|echo|dexa)\b", 5),
        (r"\b(findings|impression|technique|contrast|axial|sagittal|coronal|radiologist)\b", 3),
        (r"(تقرير\s*أشعة|مركز\s*أشعة|أشعة\s*سينية|أشعة\s*مقطعية|رنين\s*مغناطيسي|سونار|موجات\s*فوق\s*صوتية|دوبلر|إيكو)", 5),
        (r"(الموجودات|الاستنتاج|الفحص\s*بالأشعة|طبيب\s*الأشعة)", 3),
    ],
    "medical_report": [
        (r"\b(medical\s*report|discharge\s*summary|clinical\s*summary|consultation\s*note|operative\s*note)\b", 5),
        (r"\b(diagnosis|chief\s*complaint|history\s*of\s*present\s*illness|physical\s*examination|recommendation|follow-?up)\b", 3),
        (r"(تقرير\s*طبي|ملخص\s*خروج|كشف\s*طبي|شهادة\s*طبية|إجازة\s*مرضية)", 5),
        (r"(التشخيص|التاريخ\s*المرضي|الفحص\s*السريري|التوصيات|خطة\s*العلاج|تاريخ\s*الدخول|تاريخ\s*الخروج)", 3),
    ],
}


def detect_document_type(raw_text: str) -> Optional[str]:
    """Classify extracted medical text into one of the 4 CareOS types, or None if unsure."""
    if not raw_text or not raw_text.strip():
        return None

    text_lower = raw_text.lower()
    scores: dict[str, int] = {doc_type: 0 for doc_type in _PATTERNS}

    for doc_type, rules in _PATTERNS.items():
        for pattern, weight in rules:
            matches = re.findall(pattern, text_lower, flags=re.IGNORECASE | re.MULTILINE)
            if matches:
                # Cap repeated matches of the same rule to avoid skew
                scores[doc_type] += weight * min(len(matches), 3)

    best_type, best_score = max(scores.items(), key=lambda kv: kv[1])
    if best_score < 3:
        return None

    return best_type
