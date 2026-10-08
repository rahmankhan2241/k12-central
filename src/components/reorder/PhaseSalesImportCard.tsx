import { useRef, useState } from "react";
import { FILE_ACCEPT, getExtension } from "../../fileUtils";
import {
  AlertIcon,
  CheckCircleIcon,
  CloseIcon,
  GearIcon,
  UploadIcon,
} from "../../icons";
import {
  PHASE_SALES_HEADERS,
  PHASE_SALES_TEMPLATE_ROWS,
  validatePhaseSalesMatrix,
  type PhaseSalesImportPreview,
  type PhaseSalesRow,
} from "../../phaseSalesData";
import type { PhaseSalesData, PhaseSalesReplaceResult } from "../../usePhaseSalesData";

/**
 * Phase Sales Data card — import of the 26-27 zone × grade × phase sheet.
 * Separate entity from the Material Master: this answers "for this zone +
 * grade during this 15-day phase, what was the expected payment and average
 * daily sales?". Upload is validated first (summary before anything is
 * saved) and replaces the stored dataset on confirm.
 */
export default function PhaseSalesImportCard({
  zoneNames,
  gradeNames,
  sales,
}: {
  zoneNames: string[];
  gradeNames: string[];
  sales: PhaseSalesData;
}) {
  const [importOpen, setImportOpen] = useState(false);
  const [preview, setPreview] = useState<PhaseSalesImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const closeAll = () => {
    setImportOpen(false);
    setPreview(null);
    setFatal(null);
  };

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setFatal(null);
    if (!getExtension(file.name)) {
      setFatal("Unsupported file type. Please upload a .csv, .xlsx or .xls file.");
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const XLSX = await import("xlsx");
      // Dates are read as raw Excel serial numbers (NOT cellDates: true) so the
      // parser derives the calendar day arithmetically: SheetJS date objects are
      // built from the serial and can land a moment before local midnight, which
      // shifted every imported date one day back in Asia/Kolkata.
      const wb = XLSX.read(buf, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        defval: "",
        blankrows: false,
      });
      const result = validatePhaseSalesMatrix(matrix, zoneNames, gradeNames, file.name);
      if (!result.ok) {
        setFatal(result.error);
        return;
      }
      setPreview(result.preview);
    } catch {
      setFatal("Could not read the file. Please check it is a valid Excel/CSV file.");
    }
  };

  const runImport = async () => {
    if (!preview || preview.valid.length === 0) return;
    setBusy(true);
    const res: PhaseSalesReplaceResult = await sales.replaceAll(
      preview.valid as PhaseSalesRow[],
      preview.sourceName
    );
    setBusy(false);
    if (res.ok) {
      setNotice({
        kind: "success",
        text: `Imported ${res.imported} phase record${res.imported === 1 ? "" : "s"} from "${preview.sourceName}" — stored exactly as uploaded.`,
      });
      closeAll();
    } else {
      setFatal(res.error);
    }
  };

  const downloadTemplate = async () => {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([
      [...PHASE_SALES_HEADERS],
      ...PHASE_SALES_TEMPLATE_ROWS,
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Phase Sales Data");
    XLSX.writeFile(wb, "Phase_Sales_Data_Template.xlsx");
  };

  const comboCount = new Set(sales.rows.map((r) => `${r.zone}|${r.grade}`)).size;

  return (
    <div className="card material-master">
      <div className="card-head">
        <div className="card-title">Phase Sales Data (26-27)</div>
        <div className="ro-head-actions">
          <span className="row-count">
            {sales.loading
              ? "Loading…"
              : `${sales.rows.length} rows · ${comboCount} zone × grade combinations`}
          </span>
          <button
            type="button"
            className="btn primary"
            onClick={() => setImportOpen(true)}
            disabled={sales.loading}
          >
            <UploadIcon size={14} />
            Import phase sales data
          </button>
        </div>
      </div>

      <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {notice && (
          <div className={`validation-banner ${notice.kind === "success" ? "success" : "error"}`}>
            {notice.kind === "success" ? <CheckCircleIcon size={15} /> : <AlertIcon size={15} />}
            <div>{notice.text}</div>
            <button
              type="button"
              className="vib-close"
              onClick={() => setNotice(null)}
              aria-label="Dismiss"
            >
              <CloseIcon size={12} />
            </button>
          </div>
        )}

        {sales.error && (
          <div className="validation-banner error">
            <AlertIcon size={15} />
            <div>{sales.error}</div>
          </div>
        )}

        {!sales.loading && sales.rows.length === 0 && !sales.error && (
          <p className="drawer-hint" style={{ margin: 0 }}>
            No Phase Sales Data yet. Import the 26-27 sheet (one row per Zone + Grade + 15-day
            phase, with Avg Daily Sales exactly as calculated in the file) — the Lead Time
            Requirement below reads it to price each phase of the 45-day window.
          </p>
        )}

        {sales.rows.length > 0 && (
          <p className="param-note" style={{ margin: 0 }}>
            Stored records keep every uploaded column (including{" "}
            <b>Avg Daily Sales</b>, never recalculated) as source/audit data. Rows are matched to
            the phase calendar by Zone + Grade + Start-Date + End-Date. Re-importing replaces the
            stored dataset with the validated file.
          </p>
        )}
      </div>

      {importOpen && !preview && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && closeAll()}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Import phase sales data">
            <div className="modal-head">
              <h3>
                <UploadIcon size={15} />
                Import Phase Sales Data
              </h3>
              <button type="button" className="modal-close" onClick={closeAll} aria-label="Close">
                <CloseIcon size={14} />
              </button>
            </div>
            <div className="modal-body">
              {fatal && (
                <div className="validation-banner error">
                  <AlertIcon size={15} />
                  <div>{fatal}</div>
                </div>
              )}
              <div
                className={`dropzone compact ${dragOver ? "drag" : ""}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  void handleFile(e.dataTransfer.files?.[0]);
                }}
              >
                <div className="dropzone-icon small">
                  <UploadIcon size={20} />
                </div>
                <div>
                  <div className="dropzone-title" style={{ fontSize: 14 }}>
                    Drop the Excel/CSV file here
                  </div>
                  <div className="dropzone-sub" style={{ fontSize: 12 }}>
                    or click to browse · columns: {PHASE_SALES_HEADERS.join(" | ")}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      void downloadTemplate();
                    }}
                  >
                    <GearIcon size={14} />
                    Download template
                  </button>
                </div>
              </div>
              <p className="param-note">
                Every row is validated first: zone/grade must exist in the masters, dates must be
                valid, numeric fields must parse, and no duplicate Zone + Grade + Start-Date +
                End-Date is allowed (within the file). You will see a validation summary before
                anything is saved.
              </p>
            </div>
          </div>
        </div>
      )}

      {preview && (
        <div className="modal-backdrop">
          <div className="modal" role="dialog" aria-modal="true" aria-label="Phase sales validation summary">
            <div className="modal-head">
              <h3>
                <CheckCircleIcon size={15} />
                Validation summary — {preview.sourceName}
              </h3>
              <button type="button" className="modal-close" onClick={() => setPreview(null)} aria-label="Close">
                <CloseIcon size={14} />
              </button>
            </div>
            <div className="modal-body">
              <div className="ro-import-stats">
                <div className="ro-stat">
                  <span className="ro-stat-value">{preview.total}</span>
                  <span className="ro-stat-label">Total rows</span>
                </div>
                <div className="ro-stat ok">
                  <span className="ro-stat-value">{preview.valid.length}</span>
                  <span className="ro-stat-label">Valid</span>
                </div>
                <div className="ro-stat bad">
                  <span className="ro-stat-value">
                    {preview.total - preview.valid.length - preview.blank}
                  </span>
                  <span className="ro-stat-label">Invalid</span>
                </div>
                <div className="ro-stat bad">
                  <span className="ro-stat-value">{preview.duplicates}</span>
                  <span className="ro-stat-label">Duplicates</span>
                </div>
                <div className="ro-stat bad">
                  <span className="ro-stat-value">{preview.missingEntity}</span>
                  <span className="ro-stat-label">Missing zone/grade</span>
                </div>
                <div className="ro-stat bad">
                  <span className="ro-stat-value">{preview.badNumbers}</span>
                  <span className="ro-stat-label">Numeric issues</span>
                </div>
                {preview.blank > 0 && (
                  <div className="ro-stat">
                    <span className="ro-stat-value">{preview.blank}</span>
                    <span className="ro-stat-label">Blank skipped</span>
                  </div>
                )}
              </div>
              {preview.errors.length > 0 && (
                <div className="ro-errors-list">
                  {preview.errors.map((e, i) => (
                    <div key={`${e.row}-${i}`} className="ro-error-line">
                      <span className="ro-error-row">Row {e.row}</span>
                      <span>{e.message}</span>
                    </div>
                  ))}
                </div>
              )}
              <p className="param-note">
                {preview.valid.length === 0
                  ? "No valid rows to import — fix the errors above and re-upload."
                  : `Importing
 ${preview.valid.length} valid row${preview.valid.length === 1 ? "" : "s"} will REPLACE the stored Phase Sales Data (currently ${sales.rows.length} rows). Nothing is saved until you confirm.`}
              </p>
            </div>
            <div className="modal-foot">
              <button
                type="button"
                className="btn"
                onClick={() => setPreview(null)}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => void runImport()}
                disabled={busy || preview.valid.length === 0}
              >
                {busy ? (
                  "Importing…"
                ) : (
                  <>
                    <CheckCircleIcon size={14} />
                    Import {preview.valid.length} rows
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept={FILE_ACCEPT}
        hidden
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
