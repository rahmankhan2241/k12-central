/**
 * Branch report files → one combined admission summary dataset.
 *
 * Each uploaded file is one branch's admission report (the 28-column export).
 * Only the columns listed in SUMMARY_COLUMNS are kept. Zone comes from the
 * Branch & ZBH mapping in Settings, or "NA" when the branch is not mapped.
 */

import type { BranchZbhMapping } from "../types";
import { findZoneByBranchEduvate } from "../types";
import { gradeSortKey } from "./types";
import { parseErpDate } from "./stageLogic";

/** Columns kept from every branch report file, in display order. */
export const SUMMARY_COLUMNS = [
  "Class Name",
  "Branch Name",
  "Admission Date",
  "Enrollment Code",
  "Gender",
  "Student Status",
  "Latest Status",
  "Principal Interview Status",
  "Staff Admission",
  "Special Child Interview Status",
  "IS RTE Student",
] as const;

export type SummaryColumn = (typeof SUMMARY_COLUMNS)[number];

export type SummaryRecord = Record<SummaryColumn, string>;
export type SummaryRow = SummaryRecord & { Zone: string };

/** Header name variants seen in ERP exports, after lower-casing and stripping non-letters. */
const HEADER_ALIASES: Record<SummaryColumn, string[]> = {
  "Class Name": ["classname", "grade", "gradename", "class"],
  "Branch Name": ["branchname", "branch", "schoolname", "branchnameeduvate"],
  "Admission Date": ["admissiondate"],
  "Enrollment Code": ["enrollmentcode", "erpcode", "erpid", "erp", "enrollmentno", "enrollmentnumber"],
  Gender: ["gender", "sex"],
  "Student Status": ["studentstatus"],
  "Latest Status": ["lateststatus"],
  "Principal Interview Status": [
    "principalinterviewstatus",
    "principleinterviewstatus",
    "principalinterview",
    "principleinterview",
  ],
  "Staff Admission": ["staffadmission", "staffadmissionstatus"],
  "Special Child Interview Status": [
    "specialchildinterviewstatus",
    "specialchildinterview",
  ],
  "IS RTE Student": ["isrtestudent", "rtestudent", "isrte"],
};

/** A header must contain these to be treated as the report header row. */
const REQUIRED_COLUMNS: SummaryColumn[] = [
  "Class Name",
  "Branch Name",
  "Admission Date",
  "Enrollment Code",
];

function normHeader(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** Excel serial day number → dd-mm-yyyy (UTC arithmetic, no timezone shift). */
function excelSerialToDisplay(serial: number): string | null {
  if (!Number.isFinite(serial) || serial <= 0) return null;
  const days = Math.floor(serial);
  const date = new Date(Date.UTC(1899, 11, 30) + days * 86_400_000);
  if (Number.isNaN(date.getTime())) return null;
  return `${pad(date.getUTCDate())}-${pad(date.getUTCMonth() + 1)}-${date.getUTCFullYear()}`;
}

function formatAdmissionDate(value: unknown): string {
  if (value == null || value === "") return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${pad(value.getUTCDate())}-${pad(value.getUTCMonth() + 1)}-${value.getUTCFullYear()}`;
  }
  if (typeof value === "number") return excelSerialToDisplay(value) ?? String(value);
  const text = String(value).trim();
  if (!text) return "";
  const parsed = parseErpDate(text);
  if (parsed) {
    return `${pad(parsed.getUTCDate())}-${pad(parsed.getUTCMonth() + 1)}-${parsed.getUTCFullYear()}`;
  }
  return text;
}

function cellText(column: SummaryColumn, value: unknown): string {
  if (column === "Admission Date") return formatAdmissionDate(value);
  if (value == null) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value).trim();
}

export type ParsedReport =
  | {
      ok: true;
      rows: SummaryRecord[];
      missingOptional: SummaryColumn[];
      skippedRows: number;
    }
  | { ok: false; error: string };

/**
 * Pull the wanted columns out of one report matrix (array of rows, first sheet).
 * Finds the header row within the first 25 rows so title rows above it are ignored.
 */
export function parseReportMatrix(matrix: unknown[][]): ParsedReport {
  if (!Array.isArray(matrix) || matrix.length === 0) {
    return { ok: false, error: "The file is empty." };
  }

  const headerCandidates = matrix.slice(0, 25).map((row) => {
    const cells = Array.isArray(row) ? row : [];
    return new Set(cells.map(normHeader).filter(Boolean));
  });

  let headerRowIndex = -1;
  let bestMatched = -1;
  for (let i = 0; i < headerCandidates.length; i++) {
    const set = headerCandidates[i];
    const requiredHit = REQUIRED_COLUMNS.filter((column) =>
      HEADER_ALIASES[column].some((alias) => set.has(alias))
    ).length;
    if (requiredHit === REQUIRED_COLUMNS.length) {
      headerRowIndex = i;
      break;
    }
    if (requiredHit > bestMatched) bestMatched = requiredHit;
  }

  if (headerRowIndex === -1) {
    const missing = REQUIRED_COLUMNS.filter((column) => {
      const anyRow = headerCandidates.some((set) =>
        HEADER_ALIASES[column].some((alias) => set.has(alias))
      );
      return !anyRow;
    });
    return {
      ok: false,
      error: missing.length
        ? `Missing required column${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}.`
        : `Could not find the report header row (needs ${REQUIRED_COLUMNS.join(", ")}).`,
    };
  }

  const headerRow = (matrix[headerRowIndex] as unknown[]).map(normHeader);
  const indexByColumn = new Map<SummaryColumn, number>();
  const missingOptional: SummaryColumn[] = [];

  for (const column of SUMMARY_COLUMNS) {
    const index = headerRow.findIndex((cell) => HEADER_ALIASES[column].includes(cell));
    if (index === -1) {
      if (!REQUIRED_COLUMNS.includes(column)) missingOptional.push(column);
    } else {
      indexByColumn.set(column, index);
    }
  }

  const rows: SummaryRecord[] = [];
  let skippedRows = 0;

  for (let r = headerRowIndex + 1; r < matrix.length; r++) {
    const raw = matrix[r];
    const cells = Array.isArray(raw) ? raw : [];
    const record = {} as SummaryRecord;
    let hasValue = false;
    for (const column of SUMMARY_COLUMNS) {
      const index = indexByColumn.get(column);
      const value = index == null ? "" : cellText(column, cells[index]);
      record[column] = value;
      if (value) hasValue = true;
    }
    if (!hasValue) {
      skippedRows += 1;
      continue;
    }
    rows.push(record);
  }

  return { ok: true, rows, missingOptional, skippedRows };
}

/** Join Zone from the Settings Branch & ZBH mapping; "NA" when not found. */
export function withZones(rows: SummaryRecord[], mapping: BranchZbhMapping[]): SummaryRow[] {
  return rows.map((row) => {
    const match = findZoneByBranchEduvate(mapping, row["Branch Name"]);
    const zone = (match?.zone ?? "").trim();
    return { ...row, Zone: zone || "NA" };
  });
}

/** Format an ISO day (YYYY-MM-DD) as dd-mm-yyyy. */
export function displayIsoDate(iso: string): string {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : iso;
}

/**
 * Report date range for an academic session, per the SOP:
 *   session YYYY-(YY+1): start = (YYYY-1)-08-01,
 *   end = the earlier of today and (YYYY+1)-12-31.
 * Examples:
 *   2026-27 -> 2025-08-01 to today (or 2026-12-31, whichever is earlier)
 *   2027-28 -> 2026-08-01 to today (or 2027-12-31, whichever is earlier)
 *   2025-26 -> 2024-08-01 to 2025-12-31
 */
export function reportDateRange(
  sessionYear: string,
  today: Date = new Date()
): { start: string; end: string } | null {
  const match = sessionYear.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month !== (year + 1) % 100) return null;
  const start = `${year - 1}-08-01`;
  const sessionEnd = `${year + 1}-12-31`;
  const y = today.getFullYear();
  const todayIso = `${y}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const end = todayIso < sessionEnd ? todayIso : sessionEnd;
  return { start, end };
}

/** A record counts as an admission when it has an Admission Date. */
export function isAdmissionRow(row: SummaryRecord): boolean {
  return Boolean(String(row["Admission Date"] ?? "").trim());
}

export type GradeAdmissionTotal = { grade: string; admissions: number };

/** Grade-wise total admissions, ordered Nursery → Grade 12. */
export function summarizeByGrade(rows: SummaryRow[]): GradeAdmissionTotal[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!isAdmissionRow(row)) continue;
    const grade = String(row["Class Name"] ?? "").trim() || "(Blank)";
    counts.set(grade, (counts.get(grade) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([grade, admissions]) => ({ grade, admissions }))
    .sort((a, b) => gradeSortKey(a.grade) - gradeSortKey(b.grade) || a.grade.localeCompare(b.grade));
}
