export type ReportSection = { heading: string; body: string };
export type ReportContentState = "available" | "invalid" | "conflict" | "unsupported";

type Summary = {
  contentState?: unknown;
  contentSchemaVersion?: unknown;
  sections?: unknown;
  content?: unknown;
  renderedText?: unknown;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

function readSections(value: unknown): ReportSection[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const section = asRecord(entry);
    return { heading: text(section.heading ?? section.title), body: text(section.body ?? section.content) };
  }).filter(({ heading, body }) => heading && body);
}

export function summarySections(report: Summary): ReportSection[] {
  if (report.contentState !== undefined) {
    return report.contentState === "available" ? readSections(report.sections) : [];
  }
  if (report.contentSchemaVersion !== undefined && !["v1", "v2"].includes(String(report.contentSchemaVersion))) {
    return [];
  }

  // During rollout, older APIs still send raw content and rendered text.
  const content = asRecord(report.content);
  const sections = readSections(report.sections);
  const legacy = sections.length ? sections : readSections(content.sections);
  if (legacy.length) return legacy;
  const body = text(report.renderedText) || text(content.note ?? content.text);
  return body ? [{ heading: "Report", body }] : [];
}
