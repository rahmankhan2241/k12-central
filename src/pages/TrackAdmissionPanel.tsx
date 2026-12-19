import AdmissionSummaryPanel from "../admission/AdmissionSummaryPanel";
import "../admission/admission.css";

/**
 * Track Admission page.
 *
 * The page is only the combined branch-report summary: upload one downloaded
 * report per branch, keep the 11 needed columns, join Zone from Settings and
 * view the data as ERP level rows or grade wise admission totals.
 */
export default function TrackAdmissionPanel() {
  return (
    <div className="admission-panel">
      <div className="admission-head">
        <h2>Track Admission</h2>
        <p>
          Select an academic year and generate the combined admission report from the ERP, or upload
          downloaded branch report files. Filter by branch, zone, grade and ERP, then view ERP level
          rows or grade wise total admissions.
        </p>
      </div>
      <AdmissionSummaryPanel />
    </div>
  );
}
