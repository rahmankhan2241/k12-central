/**
 * Shared types and fixed values for the Track Admission module.
 * The 28 columns and their order match the existing admission report.
 */

export const ADMISSION_COLUMNS = [
  "Class Name", "Branch Name", "Application No", "Application Date", "Application Amount",
  "Registration No", "Registration Date", "Registration Amount", "Admission No",
  "Admission Date", "ERP Generated At", "Admission Date Time", "Enquiry Code",
  "Enrollment Code", "Student Name", "Gender", "Class Section", "Father Name",
  "Latest Status", "Student Status", "System Entered Date", "Student Address",
  "Principal Interview Status", "Special Child Interview Status", "Created At",
  "Staff Admission", "Staff ERP", "IS RTE Student",
] as const;

export type AdmissionColumn = (typeof ADMISSION_COLUMNS)[number];
export type AdmissionRecord = Record<string, string>;

/** One column per stage, in pipeline order. Closed is the fifth, muted bucket. */
// Each stage row keeps every ERP column as-is (strings) plus the derived fields below.

export const STAGES = ["Enquiry", "Applied", "Registered", "Admitted", "Closed"] as const;
export type StageName = (typeof STAGES)[number];

export const OPEN_STAGES: StageName[] = ["Enquiry", "Applied", "Registered"];

export const STAGE_HELP: Record<StageName, string> = {
  Enquiry: "Has an enquiry code but no application yet.",
  Applied: "Has an application but no registration yet.",
  Registered: "Has a registration but no admission yet.",
  Admitted: "Has an admission number.",
  Closed: "Student Status is not Active, or Latest Status is a closed state.",
};

export const MISSING_BY_STAGE: Record<StageName, string> = {
  Enquiry: "Application",
  Applied: "Registration",
  Registered: "Admission",
  Admitted: "",
  Closed: "",
};

/**
 * Closed Latest Status values seen in the ERP admission report.
 * Student Status (is_active) is the other closed signal and is applied first.
 */
export const CLOSED_LATEST_STATUSES = ["admission cancelled"];

export type StagedAdmissionRow = AdmissionRecord & {
  _stage: StageName;
  _daysInStage: number | null;
  _daysTotal: number | null;
  _stageEnteredOn: string;
  _missing: string;
};

export type SessionBranch = { id: number; name: string };
export type SessionYear = { id: number; session_year: string; branches: SessionBranch[] };

export type YearPreset = {
  label: string;
  session: string;
  start: string;
  end: string;
};

function localTodayIso(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Same year presets as the existing report module. */
export const YEAR_PRESETS: YearPreset[] = [
  { label: "2024", session: "2024-25", start: "2023-06-01", end: "2024-12-31" },
  { label: "2025", session: "2025-26", start: "2024-06-01", end: "2025-12-31" },
  { label: "2026", session: "2026-27", start: "2025-06-01", end: "2026-12-31" },
  { label: "2027", session: "2027-28", start: "2026-06-01", end: localTodayIso() },
];

export const DEFAULT_YEAR_LABEL = "2026";

export function presetFor(label: string): YearPreset {
  return YEAR_PRESETS.find((preset) => preset.label === label) ?? YEAR_PRESETS[2];
}

const GRADE_ORDER: Record<string, number> = Object.fromEntries(
  ["Pre-Nursery", "Nursery", "K1", "K2", ...Array.from({ length: 12 }, (_, i) => `Grade ${i + 1}`)]
    .map((grade, index) => [grade, index])
);

export function gradeSortKey(name: string): number {
  return GRADE_ORDER[name] ?? 99;
}
