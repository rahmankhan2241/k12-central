/**
 * Pure functions for the Track Admission pipeline.
 *
 * A stage comes from the ERP row codes, never from a new ERP field:
 *   Enquiry    Enquiry Code present, no Application No
 *   Applied    Application No present, no Registration No
 *   Registered Registration No present, no Admission No
 *   Admitted   Admission No present
 *   Closed     Student Status is not Active, or Latest Status is a closed state
 */

import {
  CLOSED_LATEST_STATUSES,
  MISSING_BY_STAGE,
  OPEN_STAGES,
  STAGES,
  type AdmissionRecord,
  type StageName,
  type StagedAdmissionRow,
} from "./types";

const DAY_MS = 86_400_000;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function validUtcDate(year: number, month: number, day: number): Date | null {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * Parse the date shapes the ERP sends: ISO ("2026-06-19T09:23:08"),
 * day-first ("19-06-2026", "19/06/2026", "19-06-2026 09:23").
 * Returns null for empty or bad values — never an Invalid Date.
 */
export function parseErpDate(value: string | null | undefined): Date | null {
  const text = String(value ?? "").trim();
  if (!text) return null;

  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]|$)/);
  if (match) return validUtcDate(Number(match[1]), Number(match[2]), Number(match[3]));

  match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[T ]|$)/);
  if (match) return validUtcDate(Number(match[3]), Number(match[2]), Number(match[1]));

  match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2})(?:[T ]|$)/);
  if (match) {
    const year = Number(match[3]) < 70 ? 2000 + Number(match[3]) : 1900 + Number(match[3]);
    return validUtcDate(year, Number(match[2]), Number(match[1]));
  }
  return null;
}

export function isoDay(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Calendar days from a parsed date to today, using local calendar day boundaries. */
export function daysBetween(from: Date, today: Date): number {
  const fromDay = Math.floor(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()) / DAY_MS
  );
  const todayDay = Math.floor(
    Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / DAY_MS
  );
  return todayDay - fromDay;
}

/** "2026-06-19T..." or "19-06-2026 09:23" -> "19-06-2026". Raw text when it cannot parse. */
export function formatDisplayDate(value: string | null | undefined): string {
  const date = parseErpDate(value);
  if (!date) return String(value ?? "").trim() || "—";
  return `${pad(date.getUTCDate())}-${pad(date.getUTCMonth() + 1)}-${date.getUTCFullYear()}`;
}

/** Same as formatDisplayDate, with the time when the value has one. */
export function formatDisplayDateTime(value: string | null | undefined): string {
  const date = parseErpDate(value);
  if (!date) return String(value ?? "").trim() || "—";
  const time = String(value ?? "").match(/[T ](\d{2}):(\d{2})/);
  const day = `${pad(date.getUTCDate())}-${pad(date.getUTCMonth() + 1)}-${date.getUTCFullYear()}`;
  return time ? `${day} ${time[1]}:${time[2]}` : day;
}

export function isClosedRow(row: AdmissionRecord): boolean {
  const studentStatus = String(row["Student Status"] ?? "").trim().toLowerCase();
  if (studentStatus !== "active") return true;
  const latestStatus = String(row["Latest Status"] ?? "").trim().toLowerCase();
  return CLOSED_LATEST_STATUSES.includes(latestStatus);
}

export function deriveStage(row: AdmissionRecord): StageName {
  if (isClosedRow(row)) return "Closed";
  if (String(row["Admission No"] ?? "").trim()) return "Admitted";
  if (String(row["Registration No"] ?? "").trim()) return "Registered";
  if (String(row["Application No"] ?? "").trim()) return "Applied";
  return "Enquiry";
}

function stageDateValue(row: AdmissionRecord, stage: StageName): string {
  if (stage === "Enquiry") return row["Created At"] ?? "";
  if (stage === "Applied") return row["Application Date"] ?? "";
  if (stage === "Registered") return row["Registration Date"] ?? "";
  if (stage === "Admitted") return row["Admission Date"] ?? "";
  return "";
}

/**
 * Add the derived stage, day counts, stage date and next-step text.
 * Empty or bad dates produce null counts, never zero.
 */
export function enrichRows(rows: AdmissionRecord[], today: Date): StagedAdmissionRow[] {
  return rows.map((row) => {
    const stage = deriveStage(row);
    const entered = stage === "Closed" ? null : parseErpDate(stageDateValue(row, stage));
    const created = parseErpDate(row["Created At"]);
    const daysInStage = entered ? daysBetween(entered, today) : null;
    const daysTotal = created ? daysBetween(created, today) : null;

    // AdmissionRecord's index signature is typed as string, so the derived
    // numeric/null fields need a cast here; readers use the explicit fields.
    return {
      ...row,
      _stage: stage,
      _daysInStage: daysInStage != null && daysInStage >= 0 ? daysInStage : null,
      _daysTotal: daysTotal != null && daysTotal >= 0 ? daysTotal : null,
      _stageEnteredOn: entered ? isoDay(entered) : "",
      _missing: MISSING_BY_STAGE[stage],
    } as StagedAdmissionRow;
  });
}

export type StageCount = {
  stage: StageName;
  count: number;
  averageDays: number | null;
};

export function stageSummary(rows: StagedAdmissionRow[]): StageCount[] {
  return STAGES.map((stage) => {
    const subset = rows.filter((row) => row._stage === stage);
    const days = subset
      .map((row) => row._daysInStage)
      .filter((value): value is number => value != null);
    return {
      stage,
      count: subset.length,
      averageDays: days.length
        ? Math.round(days.reduce((sum, value) => sum + value, 0) / days.length)
        : null,
    };
  });
}

export type LatestStatusCount = {
  value: string;
  count: number;
  closed: boolean;
};

export function latestStatusSummary(rows: StagedAdmissionRow[]): LatestStatusCount[] {
  const counts = new Map<string, LatestStatusCount>();
  for (const row of rows) {
    const raw = String(row["Latest Status"] ?? "").trim();
    const value = raw || "(empty)";
    const closed = CLOSED_LATEST_STATUSES.includes(raw.toLowerCase());
    const current = counts.get(value);
    if (current) current.count += 1;
    else counts.set(value, { value, count: 1, closed });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

/** Open students waiting longer than the threshold, largest wait first. */
export function stuckRows(rows: StagedAdmissionRow[], threshold: number): StagedAdmissionRow[] {
  return rows
    .filter(
      (row) =>
        OPEN_STAGES.includes(row._stage) &&
        row._daysInStage != null &&
        row._daysInStage > threshold
    )
    .sort((a, b) => (b._daysInStage ?? 0) - (a._daysInStage ?? 0));
}

export function isOpenStage(stage: StageName): boolean {
  return OPEN_STAGES.includes(stage);
}
