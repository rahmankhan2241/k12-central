/**
 * Inventory Re-Order 27-28 — master-data types and planning-calendar helpers.
 *
 * The phase calendar is NOT stored as a big static table. It is generated
 * deterministically as a continuous grid anchored at the planning config's
 * phase start date: each phase = [start, start + duration - 1] and the next
 * phase starts the day after the previous one ends, indefinitely.
 *
 * The displayed table is a rolling window: the phase that CONTAINS the
 * current date is always shown first as "1st Phase (Current)", followed by
 * the next phases — it never assumes the table starts on a fixed date.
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
  /** Position in the displayed table: 1 = the phase containing the current date. */
  number: number;
  start: Date;
  end: Date;
  /** True for the phase containing the current date (always the 1st row). */
  current: boolean;
  /**
   * Days remaining in the phase, counted INCLUSIVELY from the current date
   * (current 08-Feb, phase ends 08-Feb → 1; ends 14-Feb → 7). Future phases
   * always show the full phase duration.
   */
  daysLeft: number;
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

/** How many phase rows the working page shows (current phase + next 24). */
export const PHASE_TABLE_ROWS = 25;

/**
 * Build the rolling phase table. The continuous grid is anchored at the
 * planning config's phase start date, and the phase that contains the
 * current date is ALWAYS re-numbered as the 1st displayed row:
 *
 *   Current = 05-Feb, phase [01-Feb → 15-Feb] →
 *     1st Phase (Current) | 01-Feb | 15-Feb | 11
 *     2nd Phase           | 16-Feb | 02-Mar | 15
 *     3rd Phase           | 03-Mar | 17-Mar | 15  …
 *
 * "Days Left" counts the days remaining INCLUSIVELY from the current date
 * (current 08-Feb, phase ends 08-Feb → 1; ends 14-Feb → 7). Every future
 * phase shows the full phase duration. Dates recalculate on every call, so
 * the table follows the current date automatically — including dates before
 * the planning start, where the containing phase gets a negative index.
 */
export function buildPhaseCalendar(
  config: Pick<ReorderPlanningConfig, "phase_start_date" | "phase_duration_days">,
  currentISO: string,
  rows: number = PHASE_TABLE_ROWS
): ReorderPhase[] {
  const duration = Math.max(1, Math.floor(config.phase_duration_days || 15));
  const anchor = parseISODate(config.phase_start_date);
  const cur = parseISODate(currentISO);

  // Index of the anchored 15-day phase that contains the current date
  // (negative when the date is before the planning start).
  const offsetDays = Math.round((cur.getTime() - anchor.getTime()) / MS_PER_DAY);
  const currentIndex = Math.floor(offsetDays / duration);

  const phases: ReorderPhase[] = [];
  for (let i = 0; i < rows; i += 1) {
    const start = new Date(anchor);
    start.setDate(start.getDate() + (currentIndex + i) * duration);
    const end = new Date(start);
    end.setDate(end.getDate() + duration - 1);
    phases.push({
      number: i + 1,
      start,
      end,
      current: i === 0,
      daysLeft: i === 0 ? Math.round((end.getTime() - cur.getTime()) / MS_PER_DAY) + 1 : duration,
    });
  }
  return phases;
}
