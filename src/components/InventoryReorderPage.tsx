import { ClockIcon } from "../icons";

/**
 * Inventory Re-Order 27-28 — flagship module.
 *
 * 27-28 data has not started flowing in Eduvate yet; when it does it will
 * arrive the same way the 26-27 payment data does (daily, one row per ERP).
 * The re-order logic itself is Step 2. For now the page is the shell the
 * admin will see: a fixed "awaiting data" state with a checklist of what is
 * already prepared (the Acads/Non-Acads zone mapping).
 */
export default function InventoryReorderPage() {
  return (
    <div>
      <div className="page-head">
        <h1 className="page-title">
          <span className="title-chip chip-green">
            <ClockIcon size={19} />
          </span>
          Inventory Re-Order 27-28
        </h1>
        <p className="page-subtitle">
          Automatic re-order recommendations for the 2027-28 session — rebuilding
          on the same daily payment feed that powers the Historic Report.
        </p>
      </div>

      <div className="card reorder-card">
        <div className="placeholder">
          <div className="placeholder-icon">📦</div>
          <h2>Waiting for 2027-28 data</h2>
          <p>
            The 27-28 session has not started in Eduvate yet. As soon as its
            payment data starts flowing (same as 26-27 does today), this module
            comes alive automatically.
          </p>
          <div className="reorder-kpis" style={{ width: "100%", marginTop: 8 }}>
            <div className="reorder-kpi">
              <span className="reorder-kpi-value">Zone groups</span>
              <span className="reorder-kpi-label">
                Set Branch (Eduvate) → Acads / Non-Acads zone groups in Settings →
                Pending GRN Related → Branch &amp; ZBH Mapping.
              </span>
            </div>
            <div className="reorder-kpi">
              <span className="reorder-kpi-value">Step 2</span>
              <span className="reorder-kpi-label">
                Re-order thresholds and logic are defined next — this page will
                be the control room.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
