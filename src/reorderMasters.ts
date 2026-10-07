/**
 * Inventory Re-Order 27-28 — master-data types and planning-calendar helpers.
 *
 * The phase calendar is NOT stored as a big static table. It is generated
 * deterministically from the planning config row (planning year, phase start
 * date, phase duration): Phase 1 = [start, start + duration - 1], and every
 * next phase starts the day after the previous one ends. The last phase is
 * clamped to 31-Dec of the planning calendar year so it never spills into the
 * next session year.
 */

export type ReorderZone = {
  zone_id: string;
  zone_name: string;
  status: string;
  created_at: string;
  updated_at: string;
};

export type ReorderGrade = {
  grade_id: string;
  grade_name: string;
  status: string;
  created_at: string;
  updated_at: string;
};

export type ReorderMaterial = {
  material_id: string;
  material_name: string;
  sku_code: string;
  status: string;
  created_at: string;
  updated_at: string;
  /** Zone-master ids this material applies to (aggregated from the mapping table). */
  zoneIds: string[];
  /** Grade-master ids this material applies to. */
  gradeIds: string[];
};

export type ReorderPlanningConfig = {
  config_id: string;
  planning_year: string;
  /** yyyy-mm-dd */
  phase_start_date: string;
  phase_duration_days: number;
  status: string;
  created_at: string;
  updated_at: string;
};

export type ReorderPhase = {
  number: number;
  start: Date;
  end: Date;
  /** True when the selected current date falls inside this phase. */
  current: boolean;
};

/** Used when the planning-config row cannot be loaded (e.g. offline). */
export const FALLBACK_PLANNING_CONFIG = {
  planning_year: "2027-28",
  phase_start_date: "2027-01-01",
  phase_duration_days: 15,
};

const MS_PER_DAY = 86_400_000;

/** Local-midnight Date from a yyyy-mm-dd string (avoids UTC shifting). */
export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y ?? 2027, (m ?? 1) - 1, d ?? 1);
}

/** yyyy-mm-dd from a Date, in local time. */
export function toISODate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 15-Jan-2027 display format used across the phase table. */
export function formatDMY(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`;
}

export function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** Planning year "2027-28" → the calendar year the phases run in (2027). */
export function planningCalendarYear(planningYear: string): number {
  const y = parseInt(planningYear.slice(0, 4), 10);
  return Number.isFinite(y) ? y : new Date().getFullYear();
}

/**
 * Generate the whole phase calendar for the planning year. 15-day
 * non-overlapping phases: next start = previous end + 1 day.
 */
export function generatePhases(
  config: Pick<ReorderPlanningConfig, "planning_year" | "phase_start_date" | "phase_duration_days">
): ReorderPhase[] {
  const duration = Math.max(1, Math.floor(config.phase_duration_days || 15));
  const yearEnd = new Date(planningCalendarYear(config.planning_year), 11, 31);
  const phases: ReorderPhase[] = [];
  let start = parseISODate(config.phase_start_date);
  let number = 1;
  while (start <= yearEnd) {
    const rawEnd = new Date(start);
    rawEnd.setDate(rawEnd.getDate() + duration - 1);
    const end = rawEnd > yearEnd ? yearEnd : rawEnd;
    phases.push({ number, start: new Date(start), end, current: false });
    const next = new Date(end);
    next.setDate(next.getDate() + 1);
    start = next;
    number += 1;
  }
  return phases;
}

/** Flag the phase that contains the given current date. */
export function markCurrentPhase(phases: ReorderPhase[], currentISO: string): ReorderPhase[] {
  const cur = parseISODate(currentISO);
  return phases.map((p) => ({ ...p, current: cur >= p.start && cur <= p.end }));
}

/**
 * Days still to run in a phase counted from the current date
 * (spec example: current = 15-Jan, 2nd phase 16→30 Jan shows 15).
 * Returns null for the current phase (shown as "—") and for past phases.
 */
export function phaseDaysLeft(phase: ReorderPhase, currentISO: string): number | null {
  const cur = parseISODate(currentISO);
  const diff = Math.round((phase.end.getTime() - cur.getTime()) / MS_PER_DAY);
  return diff > 0 ? diff : null;
}
