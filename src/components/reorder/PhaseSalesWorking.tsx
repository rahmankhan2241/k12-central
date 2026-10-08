import { useMemo, useState } from "react";
import { CalendarIcon, RefreshIcon } from "../../icons";
import {
  buildPhaseCalendar,
  FALLBACK_PLANNING_CONFIG,
  formatDMY,
  ordinal,
  parseISODate,
  todayISO,
} from "../../reorderMasters";
import type { ReorderData } from "../../useReorderData";
import MaterialMaster from "./MaterialMaster";
import ReorderCrumbs from "./ReorderCrumbs";

const OVERRIDE_KEY = "k12.reorder.currentDateOverride";

/**
 * Expected Phase-wise Sales Working — verification/control page, not the final
 * dashboard. Shows the dynamically generated phase calendar and the Material
 * Master beneath it.
 */
export default function PhaseSalesWorking({
  data,
  onBack,
  onOpenAcads,
}: {
  data: ReorderData;
  onBack: () => void;
  onOpenAcads: () => void;
}) {
  // Current date: dynamic system date by default; a manual override (dev tool)
  // can be set and persists until "Reset to today" clears it.
  const [override, setOverride] = useState<string | null>(() => {
    try {
      return localStorage.getItem(OVERRIDE_KEY);
    } catch {
      return null;
    }
  });
  const currentISO = override ?? todayISO();

  const setCurrentDate = (iso: string) => {
    setOverride(iso);
    try {
      localStorage.setItem(OVERRIDE_KEY, iso);
    } catch {
      // ignore
    }
  };

  const resetCurrentDate = () => {
    setOverride(null);
    try {
      localStorage.removeItem(OVERRIDE_KEY);
    } catch {
      // ignore
    }
  };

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

  // The phase containing the current date is always re-numbered as the 1st
  // displayed row; all dates and Days Left values recalculate whenever the
  // current date changes.
  const phases = useMemo(() => buildPhaseCalendar(planning, currentISO), [planning, currentISO]);
  const startDate = parseISODate(planning.phase_start_date);

  return (
    <div className="ro-page">
      <ReorderCrumbs
        trail={[
          { label: "Inventory 27-28", onClick: onBack },
          { label: "Acads", onClick: onOpenAcads },
          { label: "Working", onClick: onBack },
          { label: "Expected Phase-wise Sales Working" },
        ]}
      />

      <div className="ro-section-head">
        <span className="ro-section-icon">
          <CalendarIcon size={18} />
        </span>
        <div>
          <div className="ro-section-title">Expected Phase-wise Sales Working</div>
          <div className="ro-section-sub">
            Verify the planning assumptions before the expected-sales calculation is built.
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
        <div className="ro-date-config">
          <span>
            Planning year <b>{planning.planning_year}</b>
          </span>
          <span>
            Phase duration <b>{planning.phase_duration_days} days</b>
          </span>
          <span>
            Calendar starts <b>{formatDMY(startDate)}</b>
          </span>
        </div>
      </div>

      {/* ---------- Phase Calculation Table ---------- */}
      <div className="card">
        <div className="card-head">
          <div className="card-title">Phase Calculation Table</div>
          <span className="row-count">
            {phases.length} phases · rolling window from the current phase (generated, not entered
            manually)
          </span>
        </div>
        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {parseISODate(currentISO) < startDate && (
            <div className="validation-banner info">
              <CalendarIcon size={15} />
              <div>
                The current date is before the planning start ({formatDMY(startDate)}) — the table
                still begins at the phase containing the current date, on the same continuous{" "}
                {planning.phase_duration_days}-day grid.
              </div>
            </div>
          )}
          <div className="table-wrap" style={{ maxHeight: 340 }}>
            <table className="data-table phase-table">
              <thead>
                <tr>
                  <th style={{ width: "34%" }}>Phase</th>
                  <th>Start Date</th>
                  <th>End Date</th>
                  <th>Days Left</th>
                </tr>
              </thead>
              <tbody>
                {phases.map((p) => (
                  <tr key={p.number} className={p.current ? "phase-current" : ""}>
                    <td>
                      {ordinal(p.number)} Phase
                      {p.current && <span className="badge green phase-badge">Current</span>}
                    </td>
                    <td>{formatDMY(p.start)}</td>
                    <td>{formatDMY(p.end)}</td>
                    <td>{p.daysLeft}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="drawer-hint" style={{ margin: 0 }}>
            Each phase is a {planning.phase_duration_days}-day window (both dates inclusive). The
            phase containing the Current Date is always shown first as 1st Phase (Current); every
            next phase starts the day after the previous one ends. Days Left counts the remaining
            days including the current date (future phases show the full{" "}
            {planning.phase_duration_days}-day duration).
          </p>
        </div>
      </div>

      {/* ---------- Material Master ---------- */}
      <MaterialMaster data={data} />
    </div>
  );
}
