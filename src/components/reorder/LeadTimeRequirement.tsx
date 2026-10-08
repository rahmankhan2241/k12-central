import { Fragment, useMemo, useState } from "react";
import { AlertIcon, CalendarIcon, CloseIcon, RefreshIcon } from "../../icons";
import {
  LEAD_TIME_DAYS,
  computeLeadTimeRequirement,
  leadWarningMessage,
  type LeadSkuResult,
} from "../../leadTime";
import {
  FALLBACK_PLANNING_CONFIG,
  formatDMY,
  ordinal,
  parseISODate,
} from "../../reorderMasters";
import type { ReorderData } from "../../useReorderData";
import { useCurrentDateOverride } from "../../useCurrentDateOverride";
import { usePhaseSalesData } from "../../usePhaseSalesData";
import PhaseSalesImportCard from "./PhaseSalesImportCard";
import ReorderCrumbs from "./ReorderCrumbs";

/**
 * Lead Time Requirement — dynamic 45-day requirement per SKU.
 *
 * Material Master defines which zone × grade combinations a SKU covers;
 * Phase Sales Data (26-27) provides the phase-specific Avg Daily Sales; the
 * 45-day window starts at the Current Date: 1st phase = its remaining days,
 * 2nd and 3rd phases = full duration, 4th phase = the exact tail needed to
 * reach 45 days. Nothing is stored in the Material Master — every value is
 * recomputed whenever the Current Date changes (spec Part 14).
 */
export default function LeadTimeRequirement({
  data,
  onBack,
  onOpenAcads,
}: {
  data: ReorderData;
  onBack: () => void;
  onOpenAcads: () => void;
}) {
  const {
    currentISO,
    isOverride: override,
    setCurrentDate,
    resetCurrentDate,
  } = useCurrentDateOverride();
  const sales = usePhaseSalesData();
  const [drill, setDrill] = useState<LeadSkuResult | null>(null);

  const planning = useMemo(() => {
    if (data.config) {
      return {
        planning_year: data.config.planning_year,
        phase_start_date: data.config.phase_start_date,
        phase_duration_days: data.config.phase_duration_days,
      };
    }
    return FALLBACK_PLANNING_CONFIG;
  }, [data.config]);

  const zoneNameById = useMemo(
    () => new Map(data.zones.map((z) => [z.zone_id, z.zone_name])),
    [data.zones]
  );
  const gradeNameById = useMemo(
    () => new Map(data.grades.map((g) => [g.grade_id, g.grade_name])),
    [data.grades]
  );

  // Recomputed on every Current Date / master / sales-data change.
  const result = useMemo(
    () =>
      computeLeadTimeRequirement({
        materials: data.materials,
        zoneNameById,
        gradeNameById,
        salesRows: sales.rows,
        planning,
        currentISO,
      }),
    [data.materials, zoneNameById, gradeNameById, sales.rows, planning, currentISO]
  );

  /** Display helper only — the engine keeps full precision (spec Part 17). */
  const dpad = (n: number | null) => (n == null ? "—" : n.toFixed(2));

  /** Per-phase cell of the summary table: 0 when the phase is not used. */
  const phaseCell = (sku: LeadSkuResult, i: number) => {
    if (result.days[i] === 0) return "0";
    if (!sku.complete) return "—";
    return dpad(sku.phaseTotals[i]);
  };

  const currentPhase = result.phases[0];
  const windowNote = `45-day window from ${formatDMY(
    parseISODate(currentISO)
  )}: 1st Phase ${result.days[0]} days remaining → 2nd Phase ${result.days[1]} → 3rd Phase ${
    result.days[2]
  } → 4th Phase ${result.days[3]} = ${result.daysUsed} of ${LEAD_TIME_DAYS} days.`;

  return (
    <div className="ro-page">
      <ReorderCrumbs
        trail={[
          { label: "Inventory 27-28", onClick: onBack },
          { label: "Acads", onClick: onOpenAcads },
          { label: "Working", onClick: onBack },
          { label: "Lead Time Requirement" },
        ]}
      />

      <div className="ro-section-head">
        <span className="ro-section-icon">
          <CalendarIcon size={18} />
        </span>
        <div>
          <div className="ro-section-title">Lead Time Requirement ({LEAD_TIME_DAYS} Days)</div>
          <div className="ro-section-sub">
            Zone × grade demand from phase-specific Avg Daily Sales, recomputed on every Current
            Date change.
          </div>
        </div>
      </div>

      {/* ---------- Current Date ---------- */}
      <div className="card ro-date-card">
        <div className="ro-date-main">
          <span className="ro-date-label">Current Date</span>
          <span className="ro-date-value">{formatDMY(parseISODate(currentISO))}</span>
          {override && <span className="badge amber">Manual override</span>}
          {!override && <span className="badge green">System date</span>}
        </div>
        <div className="ro-date-controls">
          <label className="ro-date-field">
            <span>Test a different date</span>
            <input
              type="date"
              value={currentISO}
              onChange={(e) => e.target.value && setCurrentDate(e.target.value)}
            />
          </label>
          <button type="button" className="btn" onClick={resetCurrentDate} disabled={!override}>
            <RefreshIcon size={14} />
            Reset to today
          </button>
        </div>
      </div>

      {/* ---------- Missing-data warnings (spec Part 19) ---------- */}
      {result.warnings.length > 0 && (
        <div className="validation-banner error">
          <AlertIcon size={15} />
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span>
              <b>
                {result.warnings.length} data gap{result.warnings.length === 1 ? "" : "s"} —
                missing sales data is never counted as zero:
              </b>
            </span>
            {result.warnings.map((w, i) => (
              <span key={i} style={{ whiteSpace: "pre-line", fontWeight: 500 }}>
                {leadWarningMessage(w)}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ---------- Summary table (spec Part 15) ---------- */}
      <div className="card">
        <div className="card-head">
          <div className="card-title">Lead Time Requirement Summary</div>
          <span className="row-count">
            {sales.loading
              ? "Loading phase sales data…"
              : `${result.skus.length} SKU${result.skus.length === 1 ? "" : "s"} · ${
                  sales.rows.length
                } phase sales rows`}
          </span>
        </div>
        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <p className="param-note" style={{ margin: 0 }}>
            {windowNote} Req = phase Avg Daily Sales × days; intermediate values are never rounded
            and only the final SKU total is rounded for display.
          </p>
          <div className="table-wrap" style={{ maxHeight: 420 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Material Name</th>
                  <th>SKU Code</th>
                  <th>Applicable Zones</th>
                  <th>Applicable Grades</th>
                  <th>Lead Time</th>
                  <th>Current Phase</th>
                  <th>Days Left</th>
                  <th>1st Phase Req</th>
                  <th>2nd Phase Req</th>
                  <th>3rd Phase Req</th>
                  <th>4th Phase Req</th>
                  <th>Total {LEAD_TIME_DAYS}-Day Requirement</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {result.skus.length === 0 && (
                  <tr>
                    <td colSpan={13}>
                      No materials in the Material Master yet — add SKUs there first, then their
                      zone × grade combinations pick up the matching phase sales data.
                    </td>
                  </tr>
                )}
                {result.skus.map((sku) => (
                  <tr key={sku.material.material_id}>
                    <td>
                      {sku.material.material_name}
                      {!sku.complete && (
                        <span className="badge amber" style={{ marginLeft: 6 }}>
                          Missing data
                        </span>
                      )}
                    </td>
                    <td>{sku.material.sku_code}</td>
                    <td>{sku.zoneNames.length > 0 ? sku.zoneNames.join(", ") : "—"}</td>
                    <td>{sku.gradeNames.length > 0 ? sku.gradeNames.join(", ") : "—"}</td>
                    <td>{LEAD_TIME_DAYS} Days</td>
                    <td>
                      {ordinal(currentPhase.number)} Phase ({formatDMY(currentPhase.start)} →{" "}
                      {formatDMY(currentPhase.end)})
                    </td>
                    <td>{result.days[0]}</td>
                    <td>{phaseCell(sku, 0)}</td>
                    <td>{phaseCell(sku, 1)}</td>
                    <td>{phaseCell(sku, 2)}</td>
                    <td>{phaseCell(sku, 3)}</td>
                    <td
                      title={
                        sku.complete
                          ? `Unrounded total: ${sku.total}`
                          : "Missing zone × grade or phase sales data — not counted as zero; see warnings above."
                      }
                    >
                      <b>{sku.complete ? Math.round(sku.total) : "—"}</b>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setDrill(sku)}
                        title="Zone × grade drill-down"
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ---------- Phase Sales Data (separate entity, source of Avg Daily Sales) ---------- */}
      <PhaseSalesImportCard
        zoneNames={data.zones.map((z) => z.zone_name)}
        gradeNames={data.grades.map((g) => g.grade_name)}
        sales={sales}
      />

      {/* ---------- Zone × Grade drill-down (spec Part 16) ---------- */}
      {drill && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && setDrill(null)}
        >
          <div
            className="modal"
            style={{ maxWidth: 1120 }}
            role="dialog"
            aria-modal="true"
            aria-label="Zone by grade drill-down"
          >
            <div className="modal-head">
              <h3>
                <CalendarIcon size={15} />
                {LEAD_TIME_DAYS}-Day Drill-down — {drill.material.material_name} (
                {drill.material.sku_code})
              </h3>
              <button
                type="button"
                className="modal-close"
                onClick={() => setDrill(null)}
                aria-label="Close"
              >
                <CloseIcon size={14} />
              </button>
            </div>
            <div className="modal-body">
              <p className="param-note" style={{ marginTop: 0 }}>
                One row per applicable zone × grade combination. Requirement = phase Avg Daily
                Sales × days; values display to 2 dp while the calculation keeps full precision.
                Skipped phases contribute 0 days; missing data shows "—" and is never treated as
                zero.
              </p>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Zone</th>
                      <th>Grade</th>
                      <th>P1 Avg Daily</th>
                      <th>P1 Days</th>
                      <th>P1 Req</th>
                      <th>P2 Avg Daily</th>
                      <th>P2 Days</th>
                      <th>P2 Req</th>
                      <th>P3 Avg Daily</th>
                      <th>P3 Days</th>
                      <th>P3 Req</th>
                      <th>P4 Avg Daily</th>
                      <th>P4 Days</th>
                      <th>P4 Req</th>
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drill.combos.map((c) => (
                      <tr key={`${c.zone}|${c.grade}`}>
                        <td>{c.zone}</td>
                        <td>{c.grade}</td>
                        {c.slots.map((s) => (
                          <Fragment key={s.index}>
                            <td>{s.skipped || s.avgDailySales == null ? "—" : dpad(s.avgDailySales)}</td>
                            <td>{s.skipped ? 0 : s.days}</td>
                            <td>{s.requirement == null ? "—" : dpad(s.requirement)}</td>
                          </Fragment>
                        ))}
                        <td>{c.complete ? dpad(c.total) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={2}>
                        <b>SKU total</b>
                      </td>
                      {[0, 1, 2, 3].map((i) => (
                        <td key={i} colSpan={3}>
                          {phaseCell(drill, i)}
                        </td>
                      ))}
                      <td>
                        <b>{drill.complete ? Math.round(drill.total) : "—"}</b>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {drill.warnings.length > 0 && (
                <div className="validation-banner error" style={{ marginTop: 14 }}>
                  <AlertIcon size={15} />
                  <div style={{ whiteSpace: "pre-line", display: "flex", flexDirection: "column", gap: 6 }}>
                    {drill.warnings.map((w, i) => (
                      <span key={i}>{leadWarningMessage(w)}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
