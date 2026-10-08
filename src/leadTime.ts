/**
 * 45-Day Lead Time Requirement — pure calculation engine.
 *
 * Exact business rules (no simplification, no generic inventory formula):
 *
 *   - The 45-day window starts at the Current Date, NOT at a phase boundary.
 *   - 1st phase contributes its remaining days (inclusive of today);
 *     2nd and 3rd phases contribute a full duration each;
 *     4th phase contributes MAX(0, 45 - (DaysLeft + duration + duration)).
 *   - Per zone × grade: Requirement = phase Avg Daily Sales × days.
 *   - Avg Daily Sales is taken from the phase-specific Phase Sales Data row
 *     matched by Zone + Grade + Start-Date + End-Date (never a generic
 *     average across phases).
 *   - Intermediate values are NEVER rounded; only the final SKU total is
 *     rounded for display/procurement.
 *   - Missing data is never treated as zero: it produces an explicit
 *     warning and the affected cell stays "—".
 *
 * The result is always recomputed from the Current Date, so it is dynamic.
 */
import { phaseSalesKey, type PhaseSalesDbRow } from "./phaseSalesData";
import {
  buildPhaseCalendar,
  formatDMY,
  parseISODate,
  toISODate,
  type ReorderMaterial,
  type ReorderPhase,
  type ReorderPlanningConfig,
} from "./reorderMasters";

/** Lead time is 45 days for every SKU. */
export const LEAD_TIME_DAYS = 45;

/** One phase slot of the 45-day window for one zone × grade. */
export type LeadPhaseSlot = {
  /** 1 = current phase … 4 = partial tail phase. */
  index: number;
  startISO: string;
  endISO: string;
  /** Days this phase contributes to the 45-day window. */
  days: number;
  /** Phase-specific Avg Daily Sales from Phase Sales Data (null = missing / unused). */
  avgDailySales: number | null;
  /** days × Avg Daily Sales — unrounded (null when data is missing). */
  requirement: number | null;
  /** True when the required Phase Sales Data row does not exist. */
  missing: boolean;
  /** True when the phase contributes 0 days (not required, data not needed). */
  skipped: boolean;
};

/** One zone × grade combination of a SKU. */
export type LeadCombo = {
  zone: string;
  grade: string;
  slots: LeadPhaseSlot[];
  /** Sum of the four slot requirements — null when any required slot is missing. */
  total: number | null;
  complete: boolean;
};

export type LeadWarning =
  | { kind: "zone-grade"; material: string; sku: string; zone: string; grade: string }
  | {
      kind: "phase";
      material: string;
      sku: string;
      zone: string;
      grade: string;
      startISO: string;
      endISO: string;
    }
  | { kind: "material"; material: string; sku: string };

/** Per-SKU result row of the Lead Time Requirement summary. */
export type LeadSkuResult = {
  material: ReorderMaterial;
  zoneNames: string[];
  gradeNames: string[];
  combos: LeadCombo[];
  /** Per-phase totals across all combinations (unrounded sums). */
  phaseTotals: number[];
  /** Total 45-day requirement — sum of every available zone × grade total. */
  total: number;
  /** False when any combination is missing Phase Sales Data (total is partial). */
  complete: boolean;
  warnings: LeadWarning[];
};

export type LeadTimeResult = {
  /** The four phases of the 45-day window (phase 1 = phase containing today). */
  phases: ReorderPhase[];
  /** Days contributed by each phase: [P1, P2, P3, P4] — always sums to 45. */
  days: [number, number, number, number];
  daysUsed: number;
  skus: LeadSkuResult[];
  /** Deduplicated warnings for the top-level panel (spec Part 19). */
  warnings: (LeadWarning | { kind: "material"; material: string; sku: string })[];
};

/** Human-readable warning text, exactly as specified. */
export function leadWarningMessage(
  w: LeadWarning | { kind: "material"; material: string; sku: string }
): string {
  if (w.kind === "zone-grade") {
    return `Missing Zone × Grade sales data:\n${w.zone} × ${w.grade}`;
  }
  if (w.kind === "phase") {
    return `Missing phase sales data:\n${w.zone} × ${w.grade}\nStart Date: ${formatDMY(
      parseISODate(w.startISO)
    )}\nEnd Date: ${formatDMY(parseISODate(w.endISO))}`;
  }
  return `Material "${w.material}" has no applicable zones/grades in the Material Master.`;
}

export type LeadTimeInput = {
  materials: ReorderMaterial[];
  zoneNameById: Map<string, string>;
  gradeNameById: Map<string, string>;
  salesRows: PhaseSalesDbRow[];
  planning: Pick<ReorderPlanningConfig, "phase_start_date" | "phase_duration_days">;
  currentISO: string;
};

/**
 * Compute the 45-day lead time requirement for every SKU.
 *
 * Flow: material → applicable zones × grades → phase-specific Avg Daily
 * Sales (Zone + Grade + Start + End match) → current phase days left →
 * 45-day split → zone × grade requirement → SKU total.
 */
export function computeLeadTimeRequirement(input: LeadTimeInput): LeadTimeResult {
  const { materials, zoneNameById, gradeNameById, salesRows, planning, currentISO } = input;
  const duration = Math.max(1, Math.floor(planning.phase_duration_days || 15));

  // Phase windows come from the EXISTING phase logic (1st = phase containing
  // the current date) — never replaced or recomputed here.
  const phases = buildPhaseCalendar(planning, currentISO, 4);
  const p1Days = phases[0].daysLeft;               // inclusive of today
  const p2Days = phases[1] ? duration : 0;
  const p3Days = phases[2] ? duration : 0;
  const p4Days = Math.min(
    duration,
    Math.max(0, LEAD_TIME_DAYS - (p1Days + p2Days + p3Days))
  );
  const days: [number, number, number, number] = [p1Days, p2Days, p3Days, p4Days];
  const daysUsed = days[0] + days[1] + days[2] + days[3];

  // Phase Sales Data indexed by Zone + Grade + Start-Date + End-Date.
  const salesByKey = new Map<string, PhaseSalesDbRow>();
  const comboKeysSeen = new Set<string>(); // zone|grade present at all?
  for (const row of salesRows) {
    salesByKey.set(phaseSalesKey(row.zone, row.grade, row.start_date, row.end_date), row);
    comboKeysSeen.add(`${row.zone.trim().toLowerCase()}|${row.grade.trim().toLowerCase()}`);
  }

  /** Dedup key: one entry per material / zone × grade / distinct phase. */
  const warningKey = (w: LeadWarning | { kind: "material"; material: string; sku: string }) =>
    w.kind === "material"
      ? `material|${w.sku}`
      : w.kind === "zone-grade"
        ? `zg|${w.zone.toLowerCase()}|${w.grade.toLowerCase()}`
        : `ph|${w.zone.toLowerCase()}|${w.grade.toLowerCase()}|${w.startISO}|${w.endISO}`;

  const skus: LeadSkuResult[] = [];
  const globalWarnings: LeadTimeResult["warnings"] = [];
  const warned = new Set<string>();
  const addWarning = (w: LeadTimeResult["warnings"][number]) => {
    const key = warningKey(w);
    if (warned.has(key)) return;
    warned.add(key);
    globalWarnings.push(w);
  };

  for (const material of materials) {
    const zoneNames = material.zoneIds
      .map((id) => zoneNameById.get(id))
      .filter((n): n is string => Boolean(n));
    const gradeNames = material.gradeIds
      .map((id) => gradeNameById.get(id))
      .filter((n): n is string => Boolean(n));

    const warnings: LeadWarning[] = [];
    const warnedLocal = new Set<string>();
    const pushWarning = (w: LeadWarning) => {
      const key = warningKey(w);
      if (warnedLocal.has(key)) return;
      warnedLocal.add(key);
      warnings.push(w);
      addWarning(w);
    };

    const combos: LeadCombo[] = [];
    const phaseTotals = [0, 0, 0, 0];
    let total = 0;
    let complete = true;

    if (zoneNames.length === 0 || gradeNames.length === 0) {
      const w: LeadWarning = {
        kind: "material",
        material: material.material_name,
        sku: material.sku_code,
      };
      pushWarning(w);
      complete = false;
    } else {
      for (const zone of zoneNames) {
        for (const grade of gradeNames) {
          const hasAny = comboKeysSeen.has(
            `${zone.trim().toLowerCase()}|${grade.trim().toLowerCase()}`
          );
          const slots: LeadPhaseSlot[] = [];
          let comboTotal = 0;
          let comboComplete = true;

          for (let i = 0; i < 4; i += 1) {
            const phase = phases[i];
            const slotDays = days[i];
            const base = {
              index: i + 1,
              startISO: toISODate(phase.start),
              endISO: toISODate(phase.end),
              days: slotDays,
            };

            // Tail phase not needed (Days Left = 15 → 4th phase contributes 0).
            if (slotDays === 0) {
              slots.push({
                ...base,
                avgDailySales: null,
                requirement: 0,
                missing: false,
                skipped: true,
              });
              continue;
            }

            const row = salesByKey.get(
              phaseSalesKey(zone, grade, base.startISO, base.endISO)
            );
            if (!row) {
              comboComplete = false;
              complete = false;
              if (!hasAny) {
                pushWarning({
                  kind: "zone-grade",
                  material: material.material_name,
                  sku: material.sku_code,
                  zone,
                  grade,
                });
              } else {
                pushWarning({
                  kind: "phase",
                  material: material.material_name,
                  sku: material.sku_code,
                  zone,
                  grade,
                  startISO: base.startISO,
                  endISO: base.endISO,
                });
              }
              slots.push({
                ...base,
                avgDailySales: null,
                requirement: null,
                missing: true,
                skipped: false,
              });
              continue;
            }

            // NO rounding here — intermediate values keep full precision.
            const requirement = row.avg_daily_sales * slotDays;
            comboTotal += requirement;
            phaseTotals[i] += requirement;
            slots.push({
              ...base,
              avgDailySales: row.avg_daily_sales,
              requirement,
              missing: false,
              skipped: false,
            });
          }

          if (comboComplete) total += comboTotal;
          combos.push({
            zone,
            grade,
            slots,
            total: comboComplete ? comboTotal : null,
            complete: comboComplete,
          });
        }
      }
    }

    skus.push({
      material,
      zoneNames,
      gradeNames,
      combos,
      phaseTotals,
      total,
      complete,
      warnings,
    });
  }

  return { phases, days, daysUsed, skus, warnings: globalWarnings };
}
