/**
 * Deterministic demonstration data for the Medical AI Assistant.
 *
 * Everything here is fictional. Conversations are scoped to one patient and
 * every answer's citations resolve to a source in the same response.
 */

import { getPatientRecord } from "@/lib/mock/doctorPatients";
import { portalPatients } from "@/lib/mock/doctorPortal";
import type {
  AssistantMessage,
  ChatMessage,
  Conversation,
  MedicalAIPatient,
  MedicalDocType,
  MedicalSource,
  PatientSummaryResponse,
  SummaryLanguage,
} from "./types";

const DEPARTMENT_BY_CONDITION: Record<string, string> = {
  Hypertension: "Cardiology",
  "Heart Disease": "Cardiology",
  "Type 2 Diabetes": "Endocrinology",
  Diabetes: "Endocrinology",
  Migraine: "Neurology",
  Asthma: "Internal Medicine",
};

export function departmentFor(condition: string | null): string {
  if (!condition) return "General Medicine";
  return DEPARTMENT_BY_CONDITION[condition] ?? "General Medicine";
}

export const MEDICAL_AI_PATIENTS: MedicalAIPatient[] = portalPatients.map((patient) => ({
  id: patient.id,
  name: patient.name,
  age: patient.age ?? 0,
  gender: patient.gender,
  department: departmentFor(patient.conditions[0] ?? null),
  condition: patient.conditions[0] ?? null,
}));

export function getMedicalAIPatient(patientId: string): MedicalAIPatient | undefined {
  return MEDICAL_AI_PATIENTS.find((patient) => patient.id === patientId);
}

export const DOC_TYPE_LABEL: Record<MedicalDocType, string> = {
  lab_result: "Lab Result",
  prescription: "Prescription",
  radiology: "Imaging Report",
  medical_report: "Medical Report",
  session_report: "Consultation Report",
};

export function formatDocDate(value: string | null): string {
  if (!value) return "Date unavailable";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatMessageTime(value: string): string {
  return new Date(value).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function iso(daysAgo: number, time: string): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  const [hour, minute] = time.split(":").map(Number);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

/* ------------------------------------------------------------------ */
/* Sources                                                             */
/* ------------------------------------------------------------------ */

function labSource(
  patientId: string,
  index: number,
  date: string,
  snippet: string,
  details: { label: string; value: string }[],
  primary = false,
): MedicalSource {
  return {
    document_id: `demo-${patientId}-lab-${index}`,
    doc_type: "lab_result",
    doc_date: date,
    reference_snippet: snippet,
    details,
    ...(primary ? { primary: true } : {}),
  };
}

function prescriptionSource(
  patientId: string,
  index: number,
  date: string,
  snippet: string,
  details: { label: string; value: string }[],
): MedicalSource {
  return {
    document_id: `demo-${patientId}-rx-${index}`,
    doc_type: "prescription",
    doc_date: date,
    reference_snippet: snippet,
    details,
  };
}

/* ------------------------------------------------------------------ */
/* Reference-matching conversation for the demo patient                */
/* ------------------------------------------------------------------ */

const OMAR_CONVERSATIONS: Conversation[] = [
  {
    id: "conv-omar-creatinine",
    patientId: "pt-omar",
    title: "Latest creatinine result",
    updatedAt: iso(0, "10:45"),
    messages: [
      {
        id: "m-omar-1",
        role: "user",
        content: "What is the latest creatinine result?",
        createdAt: iso(0, "10:44"),
      },
      {
        id: "m-omar-2",
        role: "assistant",
        answer:
          "The latest creatinine result for Omar Hassan is **1.8 mg/dL**, recorded on **20 Nov 2026** from a lab result [1]. His current medication includes **Amlodipine 5 mg daily** from a prescription dated **15 Nov 2026** [2].",
        explanation:
          "Creatinine is a waste product filtered by the kidneys, and its level helps assess kidney function. The current value of 1.8 mg/dL is higher than the previous result of 1.4 mg/dL on 10 Oct 2026, indicating an increase that may warrant follow-up evaluation in the clinical context.",
        keyDetails: [
          { label: "Test Name", value: "Creatinine", icon: "test" },
          { label: "Test Value", value: "1.8 mg/dL", icon: "value" },
          { label: "Result Date", value: "20 Nov 2026", icon: "date" },
          { label: "Current Medication", value: "Amlodipine 5 mg daily", icon: "medication" },
          { label: "Condition (Department)", value: "Cardiology", icon: "condition" },
        ],
        sources: [
          labSource(
            "pt-omar",
            1,
            "2026-11-20",
            "Creatinine: 1.8 mg/dL",
            [
              { label: "Test Name", value: "Creatinine" },
              { label: "Test Value", value: "1.8 mg/dL" },
              { label: "Result Date", value: "20 Nov 2026" },
            ],
            true,
          ),
          prescriptionSource(
            "pt-omar",
            1,
            "2026-11-15",
            "Medication: Amlodipine 5 mg daily.",
            [
              { label: "Medication", value: "Amlodipine" },
              { label: "Dosage", value: "5 mg daily" },
            ],
          ),
        ],
        createdAt: iso(0, "10:45"),
        status: "answered",
      },
    ],
  },
  {
    id: "conv-omar-meds",
    patientId: "pt-omar",
    title: "Current medications",
    updatedAt: iso(0, "09:20"),
    messages: [
      {
        id: "m-omar-3",
        role: "user",
        content: "What medications are currently recorded for this patient?",
        createdAt: iso(0, "09:19"),
      },
      {
        id: "m-omar-4",
        role: "assistant",
        answer:
          "One active medication is recorded: **Amlodipine 5 mg daily**, started on **15 Nov 2026** [1].",
        explanation:
          "This is the only active medication present in the retrieved prescription records for this patient.",
        keyDetails: [
          { label: "Medication", value: "Amlodipine", icon: "medication" },
          { label: "Dosage", value: "5 mg", icon: "value" },
          { label: "Frequency", value: "Daily", icon: "test" },
          { label: "Prescription Date", value: "15 Nov 2026", icon: "date" },
        ],
        sources: [
          prescriptionSource(
            "pt-omar",
            1,
            "2026-11-15",
            "Medication: Amlodipine 5 mg daily.",
            [
              { label: "Medication", value: "Amlodipine" },
              { label: "Dosage", value: "5 mg daily" },
            ],
          ),
        ],
        createdAt: iso(0, "09:20"),
        status: "answered",
      },
    ],
  },
  {
    id: "conv-omar-visits",
    patientId: "pt-omar",
    title: "Summary of recent visits",
    updatedAt: iso(4, "14:10"),
    messages: [
      {
        id: "m-omar-5",
        role: "user",
        content: "Summarize the patient's recent visits.",
        createdAt: iso(4, "14:09"),
      },
      {
        id: "m-omar-6",
        role: "assistant",
        answer:
          "Two recent visits are recorded: a **follow-up for hypertension** on **20 Oct 2026** and a **blood-pressure review with medication adjustment** on **15 Sep 2026** [1].",
        explanation:
          "The follow-up note records improving blood pressure, continuation of the current medication and advice to follow up in four weeks.",
        sources: [
          {
            document_id: "demo-pt-omar-session-1",
            doc_type: "session_report",
            doc_date: "2026-10-20",
            reference_snippet:
              "Follow-up (Hypertension) — BP improving, continue current medication.",
          },
        ],
        createdAt: iso(4, "14:10"),
        status: "answered",
      },
    ],
  },
  {
    id: "conv-omar-changes",
    patientId: "pt-omar",
    title: "Changes in lab results",
    updatedAt: iso(5, "11:30"),
    messages: [
      {
        id: "m-omar-7",
        role: "user",
        content: "How have the recorded lab results changed?",
        createdAt: iso(5, "11:29"),
      },
      {
        id: "m-omar-8",
        role: "assistant",
        answer:
          "Creatinine increased from **1.4 mg/dL** on **10 Oct 2026** [1] to **1.8 mg/dL** on **20 Nov 2026** [2]. No other comparable repeat measurement is available in the retrieved records.",
        explanation:
          "The two creatinine results are the only repeated laboratory measurement available for comparison.",
        sources: [
          labSource("pt-omar", 2, "2026-10-10", "Creatinine: 1.4 mg/dL", [
            { label: "Test Name", value: "Creatinine" },
            { label: "Test Value", value: "1.4 mg/dL" },
          ]),
          labSource("pt-omar", 1, "2026-11-20", "Creatinine: 1.8 mg/dL", [
            { label: "Test Name", value: "Creatinine" },
            { label: "Test Value", value: "1.8 mg/dL" },
          ]),
        ],
        createdAt: iso(5, "11:30"),
        status: "answered",
      },
    ],
  },
  {
    id: "conv-omar-history",
    patientId: "pt-omar",
    title: "Medication history",
    updatedAt: iso(10, "16:05"),
    messages: [
      {
        id: "m-omar-9",
        role: "user",
        content: "Show the recorded medication history.",
        createdAt: iso(10, "16:04"),
      },
      {
        id: "m-omar-10",
        role: "assistant",
        answer:
          "The retrieved records contain one prescription entry, dated **15 Nov 2026**, for **Amlodipine 5 mg daily** [1]. No earlier medication record is available.",
        sources: [
          prescriptionSource("pt-omar", 1, "2026-11-15", "Medication: Amlodipine 5 mg daily.", [
            { label: "Medication", value: "Amlodipine" },
            { label: "Dosage", value: "5 mg daily" },
          ]),
        ],
        createdAt: iso(10, "16:05"),
        status: "answered",
      },
    ],
  },
  {
    id: "conv-omar-reports",
    patientId: "pt-omar",
    title: "Previous cardiac reports",
    updatedAt: iso(12, "09:10"),
    messages: [
      {
        id: "m-omar-11",
        role: "user",
        content: "Are there previous cardiac reports for this patient?",
        createdAt: iso(12, "09:09"),
      },
      {
        id: "m-omar-12",
        role: "assistant",
        answer:
          "The available patient records do not contain a cardiac report document, so this question cannot be answered from the retrieved records.",
        sources: [],
        createdAt: iso(12, "09:10"),
        status: "insufficient",
      },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Generated conversations for the remaining demo patients             */
/* ------------------------------------------------------------------ */

function genericConversations(patientId: string): Conversation[] {
  const record = getPatientRecord(patientId);
  if (!record) return [];

  const patient = record.patient;
  const latestLab = record.labs[0];
  const previousLab = record.labs.find((lab) => lab.name === latestLab?.name && lab.date !== latestLab?.date);
  const activeMeds = record.medications.filter((medication) => medication.status === "Active");
  const visit = record.visits[0];

  const labSources = (latestLab ? [latestLab, previousLab] : [])
    .filter((lab): lab is NonNullable<typeof latestLab> => Boolean(lab))
    .map((lab, index) =>
      labSource(
        patientId,
        index + 1,
        lab.date,
        `${lab.name}: ${lab.value ?? "value not recorded"}`,
        [
          { label: "Test Name", value: lab.name },
          { label: "Test Value", value: lab.value ?? "Not recorded" },
          { label: "Result Date", value: formatDocDate(lab.date) },
        ],
        index === 0,
      ),
    );

  const conversations: Conversation[] = [];

  if (latestLab) {
    conversations.push({
      id: `conv-${patientId}-lab`,
      patientId,
      title: `Latest ${latestLab.name} result`,
      updatedAt: iso(0, "10:45"),
      messages: [
        {
          id: `m-${patientId}-lab-1`,
          role: "user",
          content: `What is the latest ${latestLab.name} result?`,
          createdAt: iso(0, "10:44"),
        },
        {
          id: `m-${patientId}-lab-2`,
          role: "assistant",
          answer: `The latest **${latestLab.name}** result for ${patient.name} is **${latestLab.value ?? "not recorded"}**, dated **${formatDocDate(latestLab.date)}** [1].`,
          explanation:
            "This is the most recent result of this test available in the retrieved patient records.",
          keyDetails: [
            { label: "Test Name", value: latestLab.name, icon: "test" },
            { label: "Test Value", value: latestLab.value ?? "Not recorded", icon: "value" },
            { label: "Result Date", value: formatDocDate(latestLab.date), icon: "date" },
            { label: "Condition (Department)", value: departmentFor(patient.conditions[0] ?? null), icon: "condition" },
          ],
          sources: labSources.slice(0, 1),
          createdAt: iso(0, "10:45"),
          status: "answered",
        },
      ],
    });
  }

  conversations.push({
    id: `conv-${patientId}-meds`,
    patientId,
    title: "Current medications",
    updatedAt: iso(0, "09:20"),
    messages: [
      {
        id: `m-${patientId}-meds-1`,
        role: "user",
        content: "What medications are recorded for this patient?",
        createdAt: iso(0, "09:19"),
      },
      {
        id: `m-${patientId}-meds-2`,
        role: "assistant",
        answer: activeMeds.length
          ? `Recorded active medication: ${activeMeds
              .map((medication) => `**${medication.name} ${medication.dose} ${medication.frequency}**`)
              .join(", ")} [1].`
          : "The available patient records do not contain a recorded medication, so this question cannot be answered from the retrieved records.",
        explanation: activeMeds.length
          ? "This is the medication information present in the retrieved prescription records."
          : undefined,
        keyDetails: activeMeds.length
          ? [
              { label: "Medication", value: activeMeds[0].name, icon: "medication" },
              { label: "Dosage", value: activeMeds[0].dose, icon: "value" },
              { label: "Frequency", value: activeMeds[0].frequency, icon: "test" },
              { label: "Recorded Since", value: formatDocDate(activeMeds[0].started), icon: "date" },
            ]
          : undefined,
        sources: activeMeds.length
          ? [
              prescriptionSource(
                patientId,
                1,
                activeMeds[0].started,
                `Medication: ${activeMeds[0].name} ${activeMeds[0].dose} ${activeMeds[0].frequency}.`,
                [
                  { label: "Medication", value: activeMeds[0].name },
                  { label: "Dosage", value: `${activeMeds[0].dose} ${activeMeds[0].frequency}` },
                ],
              ),
            ]
          : [],
        createdAt: iso(0, "09:20"),
        status: activeMeds.length ? "answered" : "insufficient",
      },
    ],
  });

  if (visit) {
    conversations.push({
      id: `conv-${patientId}-visits`,
      patientId,
      title: "Summary of recent visits",
      updatedAt: iso(4, "14:10"),
      messages: [
        {
          id: `m-${patientId}-visits-1`,
          role: "user",
          content: "Summarize the patient's recent visits.",
          createdAt: iso(4, "14:09"),
        },
        {
          id: `m-${patientId}-visits-2`,
          role: "assistant",
          answer: `The most recent recorded visit is **${visit.title}** on **${formatDocDate(visit.date)}** with ${visit.doctor} [1].`,
          explanation: visit.note ?? "This is the visit information present in the retrieved consultation records.",
          sources: [
            {
              document_id: `demo-${patientId}-session-1`,
              doc_type: "session_report",
              doc_date: visit.date,
              reference_snippet: `${visit.title} — ${visit.note ?? "consultation record"}`,
            },
          ],
          createdAt: iso(4, "14:10"),
          status: "answered",
        },
      ],
    });
  }

  conversations.push({
    id: `conv-${patientId}-changes`,
    patientId,
    title: "Changes in lab results",
    updatedAt: iso(5, "11:30"),
    messages: [
      {
        id: `m-${patientId}-changes-1`,
        role: "user",
        content: "How have the recorded lab results changed?",
        createdAt: iso(5, "11:29"),
      },
      {
        id: `m-${patientId}-changes-2`,
        role: "assistant",
        answer:
          latestLab && previousLab
            ? `${latestLab.name} changed from **${previousLab.value ?? "not recorded"}** on **${formatDocDate(previousLab.date)}** [1] to **${latestLab.value ?? "not recorded"}** on **${formatDocDate(latestLab.date)}** [2].`
            : "The available patient records do not contain a repeated measurement of the same test, so a change cannot be determined from the retrieved records.",
        sources: latestLab && previousLab ? labSources : [],
        createdAt: iso(5, "11:30"),
        status: latestLab && previousLab ? "answered" : "insufficient",
      },
    ],
  });

  return conversations;
}

export function conversationsFor(patientId: string): Conversation[] {
  if (patientId === "pt-omar") return OMAR_CONVERSATIONS.map((conversation) => ({ ...conversation }));
  return genericConversations(patientId);
}

export function conversationGroups(conversations: Conversation[]): {
  today: Conversation[];
  week: Conversation[];
  earlier: Conversation[];
} {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfWeek = startOfToday - 6 * 24 * 60 * 60 * 1000;

  const groups = { today: [] as Conversation[], week: [] as Conversation[], earlier: [] as Conversation[] };
  for (const conversation of conversations) {
    const time = new Date(conversation.updatedAt).getTime();
    if (time >= startOfToday) groups.today.push(conversation);
    else if (time >= startOfWeek) groups.week.push(conversation);
    else groups.earlier.push(conversation);
  }
  for (const key of Object.keys(groups) as (keyof typeof groups)[]) {
    groups[key].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  return groups;
}

/* ------------------------------------------------------------------ */
/* Deterministic answers for new questions                             */
/* ------------------------------------------------------------------ */

export type MockAnswer = {
  status: "answered" | "insufficient" | "error";
  answer: string;
  explanation?: string;
  keyDetails?: AssistantMessage["keyDetails"];
  sources: MedicalSource[];
};

/** A deterministic stand-in for the RAG call. Unsupported questions are honest. */
export function answerQuestion(patientId: string, question: string): MockAnswer {
  const text = question.toLowerCase();
  const record = getPatientRecord(patientId);
  const conversations = conversationsFor(patientId);

  if (text.includes("error")) {
    return { status: "error", answer: "", sources: [] };
  }

  const matched = conversations.find((conversation) => {
    const title = conversation.title.toLowerCase();
    return title.split(" ").filter((word) => word.length > 4).some((word) => text.includes(word));
  });
  const assistant = matched?.messages.find((message) => message.role === "assistant");

  if (assistant && assistant.role === "assistant" && assistant.status !== "insufficient") {
    return {
      status: "answered",
      answer: assistant.answer,
      explanation: assistant.explanation,
      keyDetails: assistant.keyDetails,
      sources: assistant.sources,
    };
  }

  const latestLab = record?.labs[0];
  if (latestLab && /lab|result|test|value/i.test(text)) {
    return {
      status: "answered",
      answer: `The latest recorded result is **${latestLab.name}: ${latestLab.value ?? "not recorded"}**, dated **${formatDocDate(latestLab.date)}** [1].`,
      sources: [
        labSource(patientId, 1, latestLab.date, `${latestLab.name}: ${latestLab.value ?? "not recorded"}`, [
          { label: "Test Name", value: latestLab.name },
          { label: "Test Value", value: latestLab.value ?? "Not recorded" },
          { label: "Result Date", value: formatDocDate(latestLab.date) },
        ], true),
      ],
    };
  }

  return {
    status: "insufficient",
    answer:
      "The available patient records do not provide enough information to answer this question. No conclusion should be drawn from a missing record.",
    sources: [],
  };
}

/* ------------------------------------------------------------------ */
/* Patient summary                                                     */
/* ------------------------------------------------------------------ */

const SUMMARY_STATUS_OVERRIDE: Record<string, "verification_failed"> = {
  "pt-dina": "verification_failed",
};

export function buildPatientSummary(patientId: string, language: SummaryLanguage): PatientSummaryResponse {
  const record = getPatientRecord(patientId);
  const override = SUMMARY_STATUS_OVERRIDE[patientId];
  const ar = language === "ar";

  if (!record) {
    return {
      status: "no_records",
      message: ar ? "لا توجد سجلات متاحة لهذا المريض." : "No records are available for this patient.",
      sections: [],
      sources: [],
    };
  }

  if (override === "verification_failed") {
    return {
      status: "verification_failed",
      message: ar
        ? "تعذر إنتاج ملخص موثوق. المصادر متاحة للمراجعة."
        : "A reliable summary could not be produced. The available sources remain available for review.",
      sections: [],
      sources: [
        {
          document_id: `demo-${patientId}-session-1`,
          doc_type: "session_report",
          doc_date: record.visits[0]?.date ?? null,
          reference_snippet: record.visits[0]?.title ?? "Consultation record",
        },
      ],
    };
  }

  const activeMeds = record.medications.filter((medication) => medication.status === "Active");
  const labs = record.labs.slice(0, 3);
  const visits = record.visits.slice(0, 2);

  const sections: PatientSummaryResponse["sections"] = [];
  const allSources: MedicalSource[] = [];

  const medSources = activeMeds.map((medication, index) =>
    prescriptionSource(patientId, index + 1, medication.started, `Medication: ${medication.name} ${medication.dose} ${medication.frequency}.`, [
      { label: "Medication", value: medication.name },
      { label: "Dosage", value: `${medication.dose} ${medication.frequency}` },
    ]),
  );
  sections.push({
    key: "medications",
    title: ar ? "الأدوية الحالية" : "Current Medications",
    content: activeMeds.length
      ? activeMeds.map((medication) => `${medication.name} ${medication.dose} ${medication.frequency}`).join("; ")
      : ar
        ? "لا تتوفر معلومات عن الأدوية في السجلات المسترجعة."
        : "No medication information available in the retrieved records.",
    sources: medSources,
  });
  allSources.push(...medSources);

  const labSources = labs.map((lab, index) =>
    labSource(patientId, index + 1, lab.date, `${lab.name}: ${lab.value ?? "value not recorded"}`, [
      { label: "Test Name", value: lab.name },
      { label: "Test Value", value: lab.value ?? "Not recorded" },
    ]),
  );
  sections.push({
    key: "labs",
    title: ar ? "نتائج المختبر" : "Laboratory Results",
    content: labs.length
      ? labs.map((lab) => `${lab.name}: ${lab.value ?? "not recorded"} (${formatDocDate(lab.date)})`).join("; ")
      : ar
        ? "لا تتوفر نتائج مختبر في السجلات المسترجعة."
        : "No laboratory results available in the retrieved records.",
    sources: labSources,
  });
  allSources.push(...labSources);

  const reportSources: MedicalSource[] = record.documents.slice(0, 2).map((document, index) => ({
    document_id: `demo-${patientId}-report-${index}`,
    doc_type: "medical_report",
    doc_date: document.date,
    reference_snippet: `${document.type}: ${document.title}`,
  }));
  sections.push({
    key: "reports",
    title: ar ? "التقارير الطبية" : "Medical Reports",
    content: reportSources.length
      ? record.documents
          .slice(0, 2)
          .map((document) => `${document.title} (${formatDocDate(document.date)})`)
          .join("; ")
      : ar
        ? "لا تتوفر تقارير طبية في السجلات المسترجعة."
        : "No medical reports available in the retrieved records.",
    sources: reportSources,
  });
  allSources.push(...reportSources);

  const visitSources: MedicalSource[] = visits.map((visit) => ({
    document_id: `demo-${patientId}-visit-${visit.id}`,
    doc_type: "session_report",
    doc_date: visit.date,
    reference_snippet: `${visit.title} — ${visit.note ?? "consultation record"}`,
  }));
  sections.push({
    key: "visits",
    title: ar ? "الزيارات الأخيرة" : "Recent Visits",
    content: visits.length
      ? visits.map((visit) => `${visit.title} (${formatDocDate(visit.date)})`).join("; ")
      : ar
        ? "لا تتوفر زيارات في السجلات المسترجعة."
        : "No visits available in the retrieved records.",
    sources: visitSources,
  });
  allSources.push(...visitSources);

  const hasAny = sections.some((section) => section.sources.length > 0);
  return {
    status: hasAny ? "ok" : "no_records",
    message: hasAny
      ? ar
        ? "تم إعداد الملخص من السجلات المتاحة."
        : "Summary prepared from the available patient records."
      : ar
        ? "لا توجد سجلات كافية لإعداد ملخص."
        : "There are not enough records to prepare a summary.",
    sections,
    sources: allSources,
  };
}

/** Frontend adapter for the documented 5-message / 1,000-character context window. */
export function ragContextWindow(messages: ChatMessage[]): { role: "user" | "assistant"; content: string }[] {
  return messages
    .slice(-5)
    .map((message) => ({
      role: message.role,
      content: (message.role === "user" ? message.content : message.answer).slice(0, 1000),
    }));
}
