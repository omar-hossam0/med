"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FileQuestion, Upload } from "lucide-react";
import {
  isWithinRange,
  prescriptions,
  visits,
  type DocumentCategory,
  type MedicalDocument,
  type MedicalFile,
  type MedicalRecordEntry,
  type MedicalReport,
} from "@/lib/mock/medicalRecords";
import { patientApi, type RecordType } from "@/lib/api/patient";
import { toUiLabResult } from "@/lib/patient/adapters";
import { toUiPrescription, toUiReport, toUiVisit } from "@/lib/patient/recordAdapters";
import { SectionSkeleton } from "@/components/patient/states";
import { useResource } from "@/lib/patient/useResource";
import {
  MedicalRecordsHeader,
  MedicalRecordsStats,
  MedicalRecordsTabs,
  type MedicalCounts,
  type MedicalTab,
} from "./MedicalRecordsChrome";
import {
  EMPTY_RECORD_FILTERS,
  type RecordFilters,
  type SortOrder,
} from "./RecordListControls";
import { RecordListCard } from "./RecordList";
import { RecordPreview, type RecordPreviewHandlers } from "./RecordPreview";
import { VisitView } from "./VisitView";
import { PrescriptionView } from "./PrescriptionView";
import { LabResultView } from "./LabResultView";
import { ImagingView } from "./ImagingView";
import { UploadedDocumentsList } from "./UploadedDocumentsList";
import { UploadDocument } from "./UploadDocument";
import type { ApiMedicalDocument } from "@/lib/api/patient";
import { ReportsList, ReportDetail } from "./ReportsView";
import { FilePreviewModal } from "./FilePreviewModal";
import { RevealOnScroll } from "@/components/motion/RevealOnScroll";
import {
  BackLink,
  EmptyState,
  Toast,
  demoExport,
  releasedReportText,
  downloadTextFile,
  type ToastState,
  type ToastTone,
} from "./ui";

/* ------------------------------------------------------------------ */
/* URL state                                                           */
/* ------------------------------------------------------------------ */

type PageKey = MedicalTab | "upload";

/**
 * Tabs a legacy URL may deep-link to. `/patient/prescriptions` and
 * `/patient/lab-results` now redirect here with `?tab=`, so the section the
 * patient asked for must survive the redirect.
 */
const DEEP_LINK_TABS: PageKey[] = [
  "overview",
  "visits",
  "prescriptions",
  "lab-results",
  "imaging",
  "reports",
  "documents",
];

type DetailType = "visit" | "prescription" | "lab" | "imaging" | "report";

type DetailState = { type: DetailType; id: string };

const TAB_KEYS: PageKey[] = [
  "overview",
  "visits",
  "prescriptions",
  "lab-results",
  "imaging",
  "documents",
  "reports",
  "upload",
];

const DETAIL_PARAM: Record<DetailType, string> = {
  visit: "visit",
  prescription: "prescription",
  lab: "lab",
  imaging: "imaging",
  report: "report",
};

const DETAIL_PARENT: Record<DetailType, MedicalTab> = {
  visit: "visits",
  prescription: "prescriptions",
  lab: "lab-results",
  imaging: "imaging",
  report: "reports",
};

function isTabKey(value: string | null): value is PageKey {
  return Boolean(value) && TAB_KEYS.includes(value as PageKey);
}

function parseUrl(): { tab: PageKey; detail: DetailState | null } {
  const params = new URLSearchParams(window.location.search);

  // The identifier is taken at face value and resolved through the authorized
  // API. Previously each candidate was validated against a fixture, so a real
  // record id could never produce a deep link.
  const candidates: { type: DetailType; param: string }[] = [
    { type: "visit", param: "visit" },
    { type: "prescription", param: "prescription" },
    { type: "lab", param: "lab" },
    { type: "imaging", param: "imaging" },
    { type: "report", param: "report" },
  ];

  for (const candidate of candidates) {
    const id = params.get(candidate.param);
    if (id) {
      return { tab: DETAIL_PARENT[candidate.type], detail: { type: candidate.type, id } };
    }
  }

  const tabParam = params.get("tab");
  return { tab: isTabKey(tabParam) ? tabParam : "overview", detail: null };
}

/* ------------------------------------------------------------------ */
/* List state                                                          */
/* ------------------------------------------------------------------ */

type ListState = {
  query: string;
  filters: RecordFilters;
  sort: SortOrder;
  filterOpen: boolean;
  category: DocumentCategory | "All";
};

const DEFAULT_LIST_STATE: ListState = {
  query: "",
  filters: EMPTY_RECORD_FILTERS,
  sort: "newest",
  filterOpen: false,
  category: "All",
};

const OVERVIEW_STATUSES = [
  "Completed",
  "Active",
  "Normal",
  "Abnormal",
  "Patient Uploaded",
  "Clinically Reviewed",
  "Awaiting Review",
];

const VISIT_STATUSES = ["Completed", "Cancelled", "Scheduled"];
const PRESCRIPTION_STATUSES = ["Active", "Completed"];
const LAB_STATUSES = ["Normal", "Abnormal"];
const IMAGING_STATUSES = ["Completed"];

const TAB_BACK_LABEL: Record<MedicalTab, string> = {
  overview: "Back to Medical Records",
  visits: "Back to Visits",
  prescriptions: "Back to Prescriptions",
  "lab-results": "Back to Lab Results",
  imaging: "Back to Imaging",
  documents: "Back to Documents",
  reports: "Back to Medical Reports",
};

const DETAIL_BACK_LABEL: Record<DetailType, string> = {
  visit: "Back to Visit",
  prescription: "Back to Prescription",
  lab: "Back to Lab Result",
  imaging: "Back to Imaging Result",
  report: "Back to Medical Report",
};

type BackTarget = {
  tab: PageKey;
  detail: DetailState | null;
  label: string;
};

/* ------------------------------------------------------------------ */
/* Module                                                              */
/* ------------------------------------------------------------------ */

export function MedicalRecordsModule() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<PageKey>("overview");

  // Read `?tab=` once, after hydration. Doing it in the initial state would
  // render a different tree on the server and trigger a hydration mismatch.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("tab") as PageKey | null;
    if (requested && DEEP_LINK_TABS.includes(requested)) {
      setTab(requested);
    }
  }, []);
  const [detail, setDetail] = useState<DetailState | null>(null);
  const [originTab, setOriginTab] = useState<MedicalTab>("overview");
  const [backStack, setBackStack] = useState<BackTarget[]>([]);

  // Documents are NOT part of the clinical-record feed: they are uploaded
  // files, listed by `UploadedDocumentsList` from GET /api/patient/documents.
  // Keeping this empty removes the last fixture rows from the document flow.
  const [documents] = useState<MedicalDocument[]>([]);
  // Real uploaded-document count, reported by the list itself so the tab badge
  // matches what the backend actually holds.
  const [uploadedCount, setUploadedCount] = useState(0);
  const [selectedKey, setSelectedKey] = useState("visit:v-general");
  const [lists, setLists] = useState<Record<string, ListState>>({});
  const [previewFile, setPreviewFile] = useState<MedicalFile | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | null>(null);

  /* ------------------------------ toast ------------------------------ */

  const notify = useCallback((message: string, tone: ToastTone = "success") => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  /* ------------------------------ URL sync --------------------------- */

  const applyFromUrl = useCallback(() => {
    const next = parseUrl();
    setTab(next.tab);
    setDetail(next.detail);
    setBackStack([]);
    if (next.detail) setOriginTab(DETAIL_PARENT[next.detail.type]);
  }, []);

  useEffect(() => {
    applyFromUrl();
    setReady(true);

    const onPopState = () => applyFromUrl();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [applyFromUrl]);

  // Next navigation to another query on the same route does not emit popstate.
  // Internal navigation already updates local state, so preserve its back stack.
  useEffect(() => {
    const next = parseUrl();
    if (next.tab !== tab || next.detail?.type !== detail?.type || next.detail?.id !== detail?.id) applyFromUrl();
  }, [searchParams, tab, detail, applyFromUrl]);

  const pushUrl = useCallback(
    (next: { tab: PageKey; detail?: DetailState | null; documentId?: string }) => {
      const params = new URLSearchParams();
      if (next.tab !== "overview") params.set("tab", next.tab);
      if (next.detail) params.set(DETAIL_PARAM[next.detail.type], next.detail.id);
      if (next.documentId) params.set("document", next.documentId);
      const query = params.toString();
      window.history.pushState(
        {},
        "",
        query ? `${window.location.pathname}?${query}` : window.location.pathname,
      );
    },
    [],
  );

  const goToTab = useCallback(
    (nextTab: MedicalTab) => {
      setTab(nextTab);
      setDetail(null);
      setBackStack([]);
      pushUrl({ tab: nextTab });
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    },
    [pushUrl],
  );

  const openDetail = useCallback(
    (type: DetailType, id: string, origin: MedicalTab) => {
      // Only reset the origin when entering a detail screen from a list.
      if (!detail) setOriginTab(origin);
      if (detail) {
        setBackStack((stack) => [
          ...stack,
          {
            tab: DETAIL_PARENT[detail.type],
            detail,
            label: DETAIL_BACK_LABEL[detail.type],
          },
        ]);
      }
      setTab(DETAIL_PARENT[type]);
      setDetail({ type, id });
      pushUrl({ tab: DETAIL_PARENT[type], detail: { type, id } });
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    },
    [detail, pushUrl],
  );

  const closeDetail = useCallback(() => {
    const target = backStack[backStack.length - 1];
    if (target) {
      setBackStack(backStack.slice(0, -1));
      setTab(target.tab);
      setDetail(target.detail);
      pushUrl({ tab: target.tab, detail: target.detail });
    } else {
      setDetail(null);
      setTab(originTab);
      pushUrl({ tab: originTab });
    }
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [backStack, originTab, pushUrl]);

  const goToUpload = useCallback(() => {
    setTab("upload");
    setDetail(null);
    setBackStack([]);
    pushUrl({ tab: "upload" });
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [pushUrl]);

  /* ------------------------------ lists ------------------------------ */

  const listState = useCallback(
    (key: string): ListState => lists[key] ?? DEFAULT_LIST_STATE,
    [lists],
  );

  const updateList = useCallback((key: string, patch: Partial<ListState>) => {
    setLists((current) => ({
      ...current,
      [key]: { ...(current[key] ?? DEFAULT_LIST_STATE), ...patch },
    }));
  }, []);

  /* ------------------------------ data ------------------------------- */

  /**
   * Real record feed from GET /api/patient/medical-records.
   *
   * `imaging` is 0 because no imaging-study table exists — that is a true
   * zero, not a missing fetch. `documents` is a real COUNT(*) of the patient's
   * non-deleted uploaded documents, returned by the same feed.
   */
  const feed = useResource(() => patientApi.getMedicalRecords(), []);

  /**
   * Detail record, resolved through the authorized endpoint. Fixture lookups
   * are gone: a real id from the feed opens its real record, and an id the
   * patient does not own returns 404.
   */
  /** Published Report 1 only — the endpoint enforces approval + publication. */
  const reportsFeed = useResource(() => patientApi.listReports(), []);
  const publishedReports = useMemo(
    () => (reportsFeed.data?.reports ?? []).map((report) => toUiReport(report as never)),
    [reportsFeed.data],
  );

  const detailRecord = useResource(
    async () => {
      if (!detail) return null;
      if (detail.type === "imaging") return null;
      const res = await patientApi.getRecord(detail.type as RecordType, detail.id);
      return res.record;
    },
    [detail?.type, detail?.id],
  );
  const entries = useMemo(() => feed.data?.entries ?? [], [feed.data]);

  const counts: MedicalCounts = useMemo(() => {
    const stats = feed.data?.stats;
    return {
      overview: stats?.total ?? 0,
      total: (stats?.visits ?? 0) + (stats?.prescriptions ?? 0) + (stats?.labs ?? 0),
      visits: stats?.visits ?? 0,
      prescriptions: stats?.prescriptions ?? 0,
      "lab-results": stats?.labs ?? 0,
      imaging: 0,
      // The feed returns an authoritative COUNT(*); the list reports its own
      // total after loading. Taking the larger of the two keeps the badge
      // correct before the Documents tab has ever been opened.
      documents: Math.max(stats?.documents ?? 0, uploadedCount),
      reports: stats?.reports ?? 0,
    };
  }, [feed.data, uploadedCount]);

  const filtered = useCallback(
    (source: MedicalRecordEntry[], key: string): MedicalRecordEntry[] => {
      const state = listState(key);
      const needle = state.query.trim().toLowerCase();

      return source
        .filter(
          (entry) =>
            !needle ||
            entry.searchText.includes(needle) ||
            entry.type.includes(needle),
        )
        .filter((entry) => state.filters.status === "all" || entry.status === state.filters.status)
        .filter((entry) => isWithinRange(entry.date, state.filters.range))
        .sort((a, b) => {
          const compare = a.date.localeCompare(b.date);
          if (compare !== 0) return state.sort === "newest" ? -compare : compare;
          return state.sort === "newest" ? (b.time ?? "").localeCompare(a.time ?? "") : 0;
        });
    },
    [listState],
  );

  const overviewEntries = useMemo(() => filtered(entries, "overview"), [entries, filtered]);
  const visitEntries = useMemo(
    () => filtered(entries.filter((entry) => entry.type === "visit"), "visits"),
    [entries, filtered],
  );
  const prescriptionEntries = useMemo(
    () => filtered(entries.filter((entry) => entry.type === "prescription"), "prescriptions"),
    [entries, filtered],
  );
  const labEntries = useMemo(
    () => filtered(entries.filter((entry) => entry.type === "lab"), "lab-results"),
    [entries, filtered],
  );
  const imagingEntries = useMemo(
    () => filtered(entries.filter((entry) => entry.type === "imaging"), "imaging"),
    [entries, filtered],
  );

  /* ------------------------------ actions ---------------------------- */

  const openEntry = useCallback(
    (entry: MedicalRecordEntry) => {
      const origin: MedicalTab = tab === "upload" ? "overview" : tab;
      if (entry.type === "document") {
        const document = documents.find((item) => item.id === entry.id);
        if (document) setPreviewFile(document);
        return;
      }
      if (entry.type === "report") {
        openDetail("report", entry.id, origin === "overview" ? "overview" : "reports");
        return;
      }
      openDetail(entry.type as DetailType, entry.id, origin);
    },
    [documents, openDetail, tab],
  );

  const downloadFile = useCallback(
    (file: MedicalFile) => {
      downloadTextFile(
        `${file.name.replace(/\.[^.]+$/, "")}-demo.txt`,
        demoExport(file.name, [
          `Category: ${file.category}`,
          `Date: ${file.date}`,
          `File type: ${file.fileType}`,
          `Size: ${file.size}`,
          "Source: patient dashboard demo",
          "",
          "This is a demo export. The original clinical file was not retrieved.",
        ]),
      );
      notify("Demo file downloaded. No clinical file was transferred.", "info");
    },
    [notify],
  );

  const downloadDocument = useCallback(
    (document: MedicalDocument) => {
      downloadTextFile(
        `${document.name.replace(/\.[^.]+$/, "")}-demo.txt`,
        demoExport(document.name, [
          `Category: ${document.category}`,
          `Date: ${document.date}`,
          `File type: ${document.fileType}`,
          `Size: ${document.size}`,
          `Status: ${document.status}`,
          document.source === "patient" ? "Uploaded by you" : "Shared by your care team",
          "",
          "This is a demo export. The original document was not retrieved from a server.",
        ]),
      );
      notify("Demo document downloaded. No clinical file was transferred.", "info");
    },
    [notify],
  );

  const downloadReport = useCallback(
    async (report: MedicalReport) => {
      try {
        const response = await patientApi.getRecord("report", report.id);
        const released = toUiReport(response.record);
        downloadTextFile(
          `${released.title.replace(/\s+/g, "-").toLowerCase()}.txt`,
          releasedReportText(released.title, [
            `Date: ${released.date}`,
            `Doctor: ${released.doctorName ?? "Medora care team"}`,
            `Specialty: ${released.specialty}`,
            `Facility: ${released.facility}`,
            `Status: ${released.status}`,
            "",
            ...released.sections.flatMap((section) => [section.heading.toUpperCase(), section.body, ""]),
          ]),
        );
        notify("Report downloaded.", "success");
      } catch { notify("This report is unavailable for download. Refresh your records.", "info"); }
    },
    [notify],
  );

  const removeDocument = useCallback(
    (document: MedicalDocument) => {
      if (document.previewUrl) URL.revokeObjectURL(document.previewUrl);
      if (previewFile?.id === document.id) setPreviewFile(null);
      if (selectedKey === `document:${document.id}`) setSelectedKey("visit:v-general");
      // Uploaded files are removed through DELETE /api/patient/documents/:id
      // in the Documents tab; this legacy handler no longer mutates state.
      notify("Manage uploaded files from the Documents tab.", "info");
    },
    [notify, previewFile?.id, selectedKey],
  );

  const handleUploaded = useCallback(
    (document: ApiMedicalDocument) => {
      updateList("documents", { query: "", filters: EMPTY_RECORD_FILTERS, category: "All" });
      setTab("documents");
      setDetail(null);
      setBackStack([]);
      pushUrl({ tab: "documents", documentId: document.id });
      notify("Document uploaded.", "success");
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    },
    [notify, pushUrl, updateList],
  );

  const bookFollowUp = useCallback(() => {
    notify("Opening appointment booking. No follow-up appointment is confirmed yet.", "info");
    router.push("/patient/appointments?view=book");
  }, [notify, router]);

  /* ------------------------------ preview handlers ------------------- */

  const handlers: RecordPreviewHandlers = useMemo(
    () => ({
      onOpenFull: (entry) => openEntry(entry),
      onOpenVisit: (id) => openDetail("visit", id, tab === "overview" ? "overview" : "visits"),
      onOpenPrescription: (id) =>
        openDetail("prescription", id, tab === "overview" ? "overview" : "prescriptions"),
      onOpenLab: (id) => openDetail("lab", id, tab === "overview" ? "overview" : "lab-results"),
      onOpenImaging: (id) =>
        openDetail("imaging", id, tab === "overview" ? "overview" : "imaging"),
      onViewReport: (id) => openDetail("report", id, tab === "overview" ? "overview" : "reports"),
      onPreviewDocument: (document) => setPreviewFile(document),
      onDownloadDocument: downloadDocument,
      onDownloadReport: downloadReport,
      onOpenFile: (file) => setPreviewFile(file),
      onBookFollowUp: bookFollowUp,
      onToast: (message) => notify(message, "info"),
    }),
    [bookFollowUp, downloadDocument, downloadReport, notify, openDetail, openEntry, tab],
  );

  /* ------------------------------ render ----------------------------- */

  if (!ready) return <MedicalRecordsSkeleton />;

  const uploadButton = (
    <button
      type="button"
      onClick={goToUpload}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0A9189] dark:bg-primary px-3 text-[12.5px] font-semibold text-white dark:text-primary-foreground shadow-[0_10px_24px_-16px_rgba(10,145,137,0.9)] transition hover:bg-[#087F78] dark:hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]"
    >
      <Upload size={13} aria-hidden />
      Upload Document
    </button>
  );

  const detailBack = () => (
    <BackLink
      label={
        backStack.length > 0
          ? backStack[backStack.length - 1].label
          : TAB_BACK_LABEL[originTab]
      }
      onClick={closeDetail}
    />
  );

  /* Detail screens ---------------------------------------------------- */

  if (detail) {
    const record = detailRecord.data?.id === detail.id ? detailRecord.data : null;

    if (detailRecord.loading || (!record && !detailRecord.error && !detailRecord.loaded)) {
      return (
        <div className="space-y-2.5">
          {detailBack()}
          <SectionSkeleton rows={3} />
        </div>
      );
    }

    if (detailRecord.error) {
      return (
        <MissingRecord
          onBack={closeDetail}
          message={
            detailRecord.error.status === 404
              ? "This record is not available in your account."
              : detailRecord.error.message
          }
        />
      );
    }

    if (detail.type === "imaging") {
      // No imaging table exists, so the endpoint cannot return a record.
      return (
        <MissingRecord
          onBack={closeDetail}
          message="Imaging results are not available in Medora yet."
        />
      );
    }

    if (detail.type === "visit") {
      const visit = record ? toUiVisit(record) : null;
      if (!visit) {
        return (
          <MissingRecord
            onBack={closeDetail}
            message="This visit could not be found in your records."
          />
        );
      }
      return (
        <div className="space-y-2.5">
          {detailBack()}
          <VisitView
            visit={visit}
            onOpenPrescription={(id) => openDetail("prescription", id, "visits")}
            onOpenLab={(id) => openDetail("lab", id, "visits")}
            onOpenFile={(file) => setPreviewFile(file)}
            onViewReport={(id) => openDetail("report", id, "visits")}
            onBookFollowUp={bookFollowUp}
            onToast={(message) => notify(message, "info")}
          />
          <Toast toast={toast} onClose={() => setToast(null)} />
        </div>
      );
    }

    if (detail.type === "prescription") {
      const prescription = record ? toUiPrescription(record) : null;
      if (!prescription) {
        return (
          <MissingRecord
            onBack={closeDetail}
            message="This prescription could not be found in your records."
          />
        );
      }
      return (
        <div className="space-y-2.5">
          {detailBack()}
          <PrescriptionView
            prescription={prescription}
            onOpenVisit={(id) => openDetail("visit", id, "prescriptions")}
            onToast={(message) => notify(message, "info")}
          />
          <Toast toast={toast} onClose={() => setToast(null)} />
        </div>
      );
    }

    if (detail.type === "lab") {
      const lab = record ? toUiLabResult(record as never) : null;
      if (!lab) {
        return (
          <MissingRecord
            onBack={closeDetail}
            message="This lab result could not be found in your records."
          />
        );
      }
      return (
        <div className="space-y-2.5">
          {detailBack()}
          <LabResultView
            lab={lab}
            onOpenVisit={(id) => openDetail("visit", id, "lab-results")}
            onToast={(message) => notify(message, "info")}
          />
          <Toast toast={toast} onClose={() => setToast(null)} />
        </div>
      );
    }

    const report = record ? toUiReport(record) : null;
    if (!report) {
      return (
        <MissingRecord
          onBack={closeDetail}
          message="This medical report could not be found in your records."
        />
      );
    }
    return (
      <div>
        <ReportDetail
          report={report}
          onBack={closeDetail}
          backLabel={
            backStack.length > 0
              ? backStack[backStack.length - 1].label
              : TAB_BACK_LABEL[originTab]
          }
          onOpenVisit={(id) => openDetail("visit", id, "reports")}
          onToast={(message) => notify(message, "info")}
          onDownload={() => void downloadReport(report)}
        />
        <Toast toast={toast} onClose={() => setToast(null)} />
      </div>
    );
  }

  /* Upload screen ----------------------------------------------------- */

  if (tab === "upload") {
    return (
      <div>
        <UploadDocument onBack={() => goToTab("overview")} onUploaded={handleUploaded} />
        <Toast toast={toast} onClose={() => setToast(null)} />
      </div>
    );
  }

  /* Category + overview screens --------------------------------------- */

  const pageTitle =
    tab === "reports"
      ? "My Medical Reports"
      : tab === "documents"
        ? "Medical Documents"
        : "Medical Records";

  const pageSubtitle =
    tab === "reports"
      ? "Reports prepared and approved by your doctor."
      : tab === "documents"
        ? "Files you uploaded and documents shared by your care team."
        : "Your complete medical history in one place.";

  return (
    <div className="space-y-3.5">
      <MedicalRecordsHeader
        title={pageTitle}
        subtitle={pageSubtitle}
        action={tab === "reports" || tab === "documents" ? undefined : uploadButton}
      />

      {tab === "overview" && (
        <MedicalRecordsStats counts={counts} onNavigate={goToTab} />
      )}

      <MedicalRecordsTabs
        active={tab}
        counts={counts}
        onSelect={(nextTab) => goToTab(nextTab)}
      />

      {tab === "overview" && (
        <RevealOnScroll
          y={16}
          className="grid gap-3 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]"
        >
          <RecordListCard
            title="Medical Records"
            entries={overviewEntries}
            mode="preview"
            selectedKey={selectedKey}
            onSelect={(entry) => setSelectedKey(entry.key)}
            onOpen={openEntry}
            sort={listState("overview").sort}
            onSortChange={(sort) => updateList("overview", { sort })}
            query={listState("overview").query}
            onQueryChange={(query) => updateList("overview", { query })}
            filters={listState("overview").filters}
            onFiltersChange={(filters) => updateList("overview", { filters })}
            filterOpen={listState("overview").filterOpen}
            onFilterOpenChange={(filterOpen) => updateList("overview", { filterOpen })}
            statusOptions={OVERVIEW_STATUSES}
            emptyTitle="No records match your search"
            emptyDescription="Try a different search term, date range or status."
            listMaxHeight="600px"
          />

          <div className="min-w-0">
            <RecordPreview
              entry={entries.find((entry) => entry.key === selectedKey) ?? null}
              documents={documents}
              handlers={handlers}
            />
          </div>
        </RevealOnScroll>
      )}

      {tab === "visits" && (
        <RecordListCard
          title="Medical Visits"
          entries={visitEntries}
          mode="navigate"
          onOpen={openEntry}
          sort={listState("visits").sort}
          onSortChange={(sort) => updateList("visits", { sort })}
          query={listState("visits").query}
          onQueryChange={(query) => updateList("visits", { query })}
          filters={listState("visits").filters}
          onFiltersChange={(filters) => updateList("visits", { filters })}
          filterOpen={listState("visits").filterOpen}
          onFilterOpenChange={(filterOpen) => updateList("visits", { filterOpen })}
          statusOptions={VISIT_STATUSES}
          emptyTitle="No visits found"
          emptyDescription="Try adjusting your search, date range or status filter."
        />
      )}

      {tab === "prescriptions" && (
        <RecordListCard
          title="Prescriptions"
          entries={prescriptionEntries}
          mode="navigate"
          onOpen={openEntry}
          sort={listState("prescriptions").sort}
          onSortChange={(sort) => updateList("prescriptions", { sort })}
          query={listState("prescriptions").query}
          onQueryChange={(query) => updateList("prescriptions", { query })}
          filters={listState("prescriptions").filters}
          onFiltersChange={(filters) => updateList("prescriptions", { filters })}
          filterOpen={listState("prescriptions").filterOpen}
          onFilterOpenChange={(filterOpen) => updateList("prescriptions", { filterOpen })}
          statusOptions={PRESCRIPTION_STATUSES}
          emptyTitle="No prescriptions found"
          emptyDescription="Try adjusting your search, date range or status filter."
        />
      )}

      {tab === "lab-results" && (
        <RecordListCard
          title="Lab Results"
          entries={labEntries}
          mode="navigate"
          onOpen={openEntry}
          sort={listState("lab-results").sort}
          onSortChange={(sort) => updateList("lab-results", { sort })}
          query={listState("lab-results").query}
          onQueryChange={(query) => updateList("lab-results", { query })}
          filters={listState("lab-results").filters}
          onFiltersChange={(filters) => updateList("lab-results", { filters })}
          filterOpen={listState("lab-results").filterOpen}
          onFilterOpenChange={(filterOpen) => updateList("lab-results", { filterOpen })}
          statusOptions={LAB_STATUSES}
          emptyTitle="No lab results found"
          emptyDescription="Try adjusting your search, date range or status filter."
        />
      )}

      {tab === "imaging" && (
        <RecordListCard
          title="Imaging"
          entries={imagingEntries}
          mode="navigate"
          onOpen={openEntry}
          sort={listState("imaging").sort}
          onSortChange={(sort) => updateList("imaging", { sort })}
          query={listState("imaging").query}
          onQueryChange={(query) => updateList("imaging", { query })}
          filters={listState("imaging").filters}
          onFiltersChange={(filters) => updateList("imaging", { filters })}
          filterOpen={listState("imaging").filterOpen}
          onFilterOpenChange={(filterOpen) => updateList("imaging", { filterOpen })}
          statusOptions={IMAGING_STATUSES}
          emptyTitle="No imaging records found"
          emptyDescription="Try adjusting your search or date range."
        />
      )}

      {tab === "documents" && <UploadedDocumentsList onUpload={goToUpload} onCount={setUploadedCount} />}

      {tab === "reports" && (
        <ReportsList
          reports={publishedReports}
          onView={(id) => openDetail("report", id, "reports")}
          onOpenVisit={(id) => openDetail("visit", id, "reports")}
          onDownload={downloadReport}
        />
      )}

      <FilePreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onDownload={(file) => downloadFile(file)}
      />

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Supporting states                                                   */
/* ------------------------------------------------------------------ */

function MissingRecord({
  onBack,
  message,
}: {
  onBack: () => void;
  message: string;
}) {
  return (
    <div className="rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-4">
      <EmptyState
        icon={FileQuestion}
        title="Record unavailable"
        description={`${message} It may have been removed, or you may not have access to it.`}
        action={
          <button
            type="button"
            onClick={onBack}
            className="h-8 rounded-lg border border-[#E6EFEE] dark:border-border px-3 text-[12px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary transition hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:text-[#0A9189] dark:hover:text-primary-light"
          >
            Back to Medical Records
          </button>
        }
      />
    </div>
  );
}

function MedicalRecordsSkeleton() {
  return (
    <div className="space-y-3.5" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading medical records</span>
      <div className="space-y-2">
        <div className="h-7 w-56 animate-pulse rounded-lg bg-[#E8F1F0] dark:bg-surface-muted" />
        <div className="h-3 w-72 animate-pulse rounded bg-[#EEF5F4] dark:bg-surface-muted" />
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, index) => (
          <div
            key={index}
            className="h-[68px] animate-pulse rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface"
          />
        ))}
      </div>
      <div className="h-11 animate-pulse rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface" />
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <div className="h-[420px] animate-pulse rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface" />
        <div className="h-[420px] animate-pulse rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface" />
      </div>
    </div>
  );
}
