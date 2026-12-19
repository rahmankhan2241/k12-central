import { useEffect, useMemo, useRef, useState } from "react";
import MultiSelect from "../components/MultiSelect";
import {
  AlertIcon,
  CloseIcon,
  FileReportIcon,
  SearchIcon,
  UploadIcon,
} from "../icons";
import { useBranchZbhMapping } from "../useBranchZbhMapping";
import { FILE_ACCEPT, getExtension } from "../fileUtils";
import { gradeSortKey } from "./types";
import {
  SUMMARY_COLUMNS,
  displayIsoDate,
  isAdmissionRow,
  parseReportMatrix,
  reportDateRange,
  summarizeByGrade,
  withZones,
  type SummaryRecord,
  type SummaryRow,
} from "./summaryLogic";
import "../admission/admission.css";

const PAGE_SIZE = 100;

type LoadedFile = {
  id: string;
  name: string;
  rowCount: number;
  skipCount: number;
  missing: string[];
  error: string | null;
  rows: SummaryRow[];
};

const TABLE_COLUMNS = ["Zone", ...SUMMARY_COLUMNS] as const;

/** Fetch branches in parallel; the ERP allows about this many at once. */
const BRANCH_WORKERS = 6;
const RETRY_DELAYS_MS = [1200, 2500];

type ErpBranch = { id: number; name: string };
type ErpYear = { id: number; session_year: string; branches: ErpBranch[] };
type GeneratedReport = {
  session: string;
  start: string;
  end: string;
  rows: SummaryRecord[];
  branchCount: number;
  totalBranches: number;
  failed: { branch: string; error: string }[];
  fetchedAt: string;
};
type GenProgress = { done: number; total: number; ok: number; failed: number; current: string };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function FileDrop({
  busy,
  onFiles,
}: {
  busy: boolean;
  onFiles: (files: File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const pick = (list: FileList | null) => {
    if (!list || !list.length) return;
    onFiles([...list]);
  };

  return (
    <div
      className={`dropzone admission-dropzone ${dragOver ? "drag" : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => !busy && inputRef.current?.click()}
      onKeyDown={(event) => {
        if (!busy && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!busy) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        if (!busy) pick(event.dataTransfer.files);
      }}
    >
      <div className="dropzone-icon">
        <UploadIcon size={26} />
      </div>
      <div className="dropzone-title">
        {busy ? "Reading report files…" : "Drop branch report files here"}
      </div>
      <div className="dropzone-sub">
        or click to browse — select one report file for each branch at once
      </div>
      <div className="dropzone-hint">
        <span className="filetype-chip">XLSX</span>
        <span className="filetype-chip">XLS</span>
        <span className="filetype-chip">CSV</span>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={FILE_ACCEPT}
        multiple
        style={{ display: "none" }}
        onChange={(event) => {
          pick(event.target.files);
          event.target.value = "";
        }}
      />
    </div>
  );
}

export default function AdmissionSummaryPanel() {
  const { rows: mapping } = useBranchZbhMapping();
  const [files, setFiles] = useState<LoadedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);

  // ---- Generate report from ERP ----
  const [years, setYears] = useState<ErpYear[]>([]);
  const [yearsLoading, setYearsLoading] = useState(true);
  const [yearsError, setYearsError] = useState<string | null>(null);
  const [session, setSession] = useState("");
  const [generated, setGenerated] = useState<GeneratedReport | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState<GenProgress>({
    done: 0,
    total: 0,
    ok: 0,
    failed: 0,
    current: "",
  });
  const [genError, setGenError] = useState<string | null>(null);
  const cancelRef = useRef(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const response = await fetch("/api/admission-report?action=years", {
          headers: { Accept: "application/json" },
        });
        const body = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          years?: ErpYear[];
          error?: string;
        };
        if (!response.ok || body.ok === false) {
          throw new Error(body.error || `Request failed (HTTP ${response.status})`);
        }
        const list = (Array.isArray(body.years) ? body.years : [])
          .filter((year) => /^\d{4}-\d{2}$/.test(year.session_year))
          .sort((a, b) => b.session_year.localeCompare(a.session_year));
        if (!alive) return;
        setYears(list);
        setSession((current) => {
          if (current) return current;
          return (
            list.find((year) => year.session_year === "2026-27")?.session_year ??
            list[0]?.session_year ??
            ""
          );
        });
      } catch (error) {
        if (alive) {
          setYearsError(error instanceof Error ? error.message : String(error));
        }
      } finally {
        if (alive) setYearsLoading(false);
      }
    })();
    return () => {
      alive = false;
      cancelRef.current = true;
    };
  }, []);

  const selectedYear = useMemo(
    () => years.find((year) => year.session_year === session) ?? null,
    [years, session]
  );
  const range = useMemo(() => (session ? reportDateRange(session) : null), [session]);

  const handleGenerate = async () => {
    if (generating) return;
    const year = selectedYear;
    if (!year) {
      setGenError("Select an academic year first.");
      return;
    }
    const dates = reportDateRange(year.session_year);
    if (!dates) {
      setGenError("Could not work out the report dates for this year.");
      return;
    }
    if (!year.branches.length) {
      setGenError(`No branches were found for ${year.session_year}.`);
      return;
    }

    cancelRef.current = false;
    setGenerating(true);
    setGenError(null);
    setLoadError(null);
    setGenerated(null);
    setFiles([]);
    setBranch([]);
    setZone([]);
    setGrade([]);
    setErpQuery("");
    setPage(0);

    const branches = year.branches;
    const total = branches.length;
    setGenProgress({ done: 0, total, ok: 0, failed: 0, current: "" });

    let cursor = 0;
    let done = 0;
    let ok = 0;
    const collected: SummaryRecord[] = [];
    const failed: { branch: string; error: string }[] = [];

    const fetchBranch = async (branch: ErpBranch): Promise<SummaryRecord[]> => {
      let lastError = "Request failed";
      for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
        if (cancelRef.current) throw new Error("stopped");
        try {
          const query = new URLSearchParams({
            action: "summary",
            session: year.session_year,
            start: dates.start,
            end: dates.end,
            branch_id: String(branch.id),
          });
          const response = await fetch(`/api/admission-report?${query}`, {
            headers: { Accept: "application/json" },
          });
          const body = (await response.json().catch(() => ({}))) as {
            ok?: boolean;
            rows?: SummaryRecord[];
            error?: string;
          };
          if (!response.ok || body.ok === false) {
            throw new Error(body.error || `Request failed (HTTP ${response.status})`);
          }
          return Array.isArray(body.rows) ? body.rows : [];
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error);
          if (cancelRef.current) throw new Error("stopped");
          const wait = RETRY_DELAYS_MS[attempt];
          if (wait != null) await sleep(wait);
        }
      }
      throw new Error(lastError);
    };

    const worker = async (index: number) => {
      // Small stagger so all workers do not hit the ERP at the same moment.
      if (index > 0) await sleep(index * 250);
      while (!cancelRef.current) {
        const branch = branches[cursor];
        cursor += 1;
        if (!branch) return;
        setGenProgress((current) => ({ ...current, current: branch.name }));
        try {
          const rows = await fetchBranch(branch);
          collected.push(...rows);
          ok += 1;
        } catch (error) {
          if (cancelRef.current) return;
          failed.push({
            branch: branch.name,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        done += 1;
        setGenProgress({
          done,
          total,
          ok,
          failed: failed.length,
          current: branch.name,
        });
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(BRANCH_WORKERS, branches.length) }, (_, index) =>
        worker(index)
      )
    );

    setGenerating(false);
    setGenProgress((current) => ({ ...current, current: "" }));
    if (cancelRef.current) {
      setGenError("Report generation stopped. No report was saved.");
      return;
    }
    if (collected.length === 0) {
      const first = failed[0];
      setGenError(
        first
          ? `No branch data was loaded. First error — ${first.branch}: ${first.error}`
          : "The ERP returned no records for this year and date range."
      );
      return;
    }
    setGenerated({
      session: year.session_year,
      start: dates.start,
      end: dates.end,
      rows: collected,
      branchCount: ok,
      totalBranches: total,
      failed,
      fetchedAt: new Date().toISOString(),
    });
    setPage(0);
  };

  const [kind, setKind] = useState<"erp" | "grade">("erp");
  const [branch, setBranch] = useState<string[]>([]);
  const [zone, setZone] = useState<string[]>([]);
  const [grade, setGrade] = useState<string[]>([]);
  const [erpQuery, setErpQuery] = useState("");
  const [page, setPage] = useState(0);

  const handleFiles = async (picked: File[]) => {
    if (!picked.length || busy) return;
    setBusy(true);
    setLoadError(null);
    setGenerated(null);
    let added = 0;
    const results: LoadedFile[] = [];

    for (let i = 0; i < picked.length; i++) {
      const file = picked[i];
      setProgress(`Reading ${file.name} (${i + 1} of ${picked.length})`);
      const base: LoadedFile = {
        id: `${file.name}-${file.size}-${file.lastModified}`,
        name: file.name,
        rowCount: 0,
        skipCount: 0,
        missing: [],
        error: null,
        rows: [],
      };
      if (!getExtension(file.name)) {
        results.push({ ...base, error: "Unsupported file type. Use .csv, .xlsx or .xls." });
        continue;
      }
      try {
        const buffer = await file.arrayBuffer();
        const XLSX = await import("xlsx");
        // Raw values (no cellDates) so Excel date serials are converted with UTC
        // arithmetic and never shift by one day.
        const workbook = XLSX.read(buffer, { type: "array" });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        if (!sheet) {
          results.push({ ...base, error: "The workbook has no sheets." });
          continue;
        }
        const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          defval: "",
          blankrows: false,
        });
        const parsed = parseReportMatrix(matrix);
        if (!parsed.ok) {
          results.push({ ...base, error: parsed.error });
          continue;
        }
        results.push({
          ...base,
          rowCount: parsed.rows.length,
          skipCount: parsed.skippedRows,
          missing: parsed.missingOptional,
          rows: parsed.rows.map((row) => ({ ...row, Zone: "NA" })),
        });
        added += 1;
      } catch {
        results.push({
          ...base,
          error: "Could not read the file. Check that it is a valid Excel/CSV file.",
        });
      }
    }

    setFiles((current) => {
      // Re-uploading a file with the same name replaces the old copy.
      const byName = new Map(current.map((entry) => [entry.name.toLowerCase(), entry]));
      for (const result of results) byName.set(result.name.toLowerCase(), result);
      return [...byName.values()];
    });
    if (added === 0) setLoadError("No records were loaded. Check the errors below.");
    setProgress("");
    setPage(0);
    setBusy(false);
  };

  const removeFile = (id: string) => {
    setFiles((current) => current.filter((entry) => entry.id !== id));
    setPage(0);
  };

  const clearAll = () => {
    setFiles([]);
    setGenerated(null);
    setGenError(null);
    setBranch([]);
    setZone([]);
    setGrade([]);
    setErpQuery("");
    setPage(0);
    setLoadError(null);
  };

  const fileErrors = files.filter((entry) => entry.error);
  const goodFiles = files.filter((entry) => !entry.error);

  const allRows = useMemo(
    () =>
      withZones(
        [...(generated?.rows ?? []), ...goodFiles.flatMap((entry) => entry.rows)],
        mapping
      ),
    [generated, goodFiles, mapping]
  );

  const branchOptions = useMemo(
    () =>
      [...new Set(allRows.map((row) => row["Branch Name"]).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b)
      ),
    [allRows]
  );
  const zoneOptions = useMemo(
    () =>
      [...new Set(allRows.map((row) => row.Zone).filter(Boolean))].sort((a, b) =>
        a === "NA" ? 1 : b === "NA" ? -1 : a.localeCompare(b)
      ),
    [allRows]
  );
  const gradeOptions = useMemo(
    () =>
      [...new Set(allRows.map((row) => row["Class Name"]).filter(Boolean))].sort(
        (a, b) => gradeSortKey(a) - gradeSortKey(b) || a.localeCompare(b)
      ),
    [allRows]
  );

  const query = erpQuery.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      allRows.filter((row) => {
        if (branch.length && !branch.includes(row["Branch Name"])) return false;
        if (zone.length && !zone.includes(row.Zone)) return false;
        if (grade.length && !grade.includes(row["Class Name"])) return false;
        if (query && !row["Enrollment Code"].toLowerCase().includes(query)) return false;
        return true;
      }),
    [allRows, branch, zone, grade, query]
  );

  const admissionCount = useMemo(
    () => filtered.filter((row) => isAdmissionRow(row)).length,
    [filtered]
  );
  const gradeTotals = useMemo(() => summarizeByGrade(filtered), [filtered]);
  const gradeTotalAdmissions = useMemo(
    () => gradeTotals.reduce((sum, entry) => sum + entry.admissions, 0),
    [gradeTotals]
  );

  // Reset paging when a filter or the tab changes.
  const filterKey = `${kind}|${branch.join("|")}|${zone.join("|")}|${grade.join("|")}|${query}`;
  const lastKey = useRef(filterKey);
  if (lastKey.current !== filterKey) {
    lastKey.current = filterKey;
    if (page !== 0) setPage(0);
  }
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const hasFilters =
    branch.length > 0 || zone.length > 0 || grade.length > 0 || query.length > 0;
  const clearFilters = () => {
    setBranch([]);
    setZone([]);
    setGrade([]);
    setErpQuery("");
  };

  const missingNote = useMemo(() => {
    const missing = new Set<string>();
    for (const entry of goodFiles) entry.missing.forEach((name) => missing.add(name));
    return [...missing];
  }, [goodFiles]);

  return (
    <div className="admission-summary">
      <div className="card admission-summary-upload admission-generate">
        <div className="admission-summary-upload-head">
          <div>
            <h3>Generate report from ERP</h3>
            <p>
              Select the academic year and click Generate Report. The report fetches the Total Form
              Report for every branch in that year and keeps only the 11 needed columns. Zone comes
              from Settings → Branch &amp; ZBH mapping; unmapped branches show NA.
            </p>
          </div>
        </div>
        <div className="admission-generate-row">
          <label className="admission-field-inline">
            <span>Academic year</span>
            <select
              value={session}
              disabled={generating || yearsLoading || !years.length}
              onChange={(event) => setSession(event.target.value)}
              aria-label="Academic year"
            >
              {!years.length && <option value="">{yearsLoading ? "Loading years…" : "No years"}</option>}
              {years.map((year) => (
                <option key={year.id} value={year.session_year}>
                  {year.session_year}
                </option>
              ))}
            </select>
          </label>
          <div className="admission-gen-range">
            <span>Report dates</span>
            <strong>
              {range
                ? `${displayIsoDate(range.start)} to ${displayIsoDate(range.end)}`
                : "—"}
            </strong>
            {selectedYear && (
              <em>{selectedYear.branches.length.toLocaleString("en-IN")} branches</em>
            )}
          </div>
          <button
            type="button"
            className="btn btn-primary admission-gen-btn"
            disabled={generating || yearsLoading || !session}
            onClick={() => void handleGenerate()}
          >
            {generating ? "Generating…" : "Generate Report"}
          </button>
          {generating && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                cancelRef.current = true;
                setGenProgress((current) => ({ ...current, current: "Stopping…" }));
              }}
            >
              Stop
            </button>
          )}
        </div>
        {yearsError && (
          <div className="upload-error">
            <AlertIcon size={14} />
            Could not load the academic years: {yearsError}
          </div>
        )}
        {genError && (
          <div className="upload-error">
            <AlertIcon size={14} />
            {genError}
          </div>
        )}
        {generating && (
          <div className="admission-progress-wrap">
            <div className="admission-progress">
              <span
                style={{
                  width: `${genProgress.total ? Math.round((genProgress.done / genProgress.total) * 100) : 0}%`,
                }}
              />
            </div>
            <div className="admission-progress-label">
              {genProgress.done.toLocaleString("en-IN")} of{" "}
              {genProgress.total.toLocaleString("en-IN")} branches checked · {genProgress.ok} loaded
              {genProgress.failed > 0 ? `, ${genProgress.failed} failed` : ""}
              {genProgress.current ? ` · ${genProgress.current}` : ""}
            </div>
          </div>
        )}
      </div>

      {generated && (
        <div className="card admission-generated">
          <div className="admission-generated-top">
            <div>
              <strong>Generated report · {generated.session}</strong>
              <span>
                {displayIsoDate(generated.start)} to {displayIsoDate(generated.end)} ·{" "}
                {generated.branchCount} of {generated.totalBranches} branches ·{" "}
                {generated.rows.length.toLocaleString("en-IN")} records
              </span>
            </div>
            <button type="button" className="link-btn" onClick={clearAll}>
              Clear report
            </button>
          </div>
          {generated.failed.length > 0 && (
            <details className="admission-warnings">
              <summary>
                {generated.failed.length} branch
                {generated.failed.length === 1 ? "" : "es"} failed — click to see
              </summary>
              <ul>
                {generated.failed.map((entry) => (
                  <li key={entry.branch}>
                    <b>{entry.branch}</b>: {entry.error}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <div className="card admission-summary-upload">
        <div className="admission-summary-upload-head">
          <div>
            <h3>Or upload branch report files</h3>
            <p>
              Upload the downloaded admission report for each branch. Only the 11 needed
              columns are kept from every file, then combined into one dataset. Uploading files
              replaces a generated report.
            </p>
          </div>
        </div>
        <FileDrop busy={busy} onFiles={(picked) => void handleFiles(picked)} />
        {busy && progress && <div className="admission-progress-label">{progress}</div>}
        {loadError && (
          <div className="upload-error">
            <AlertIcon size={14} />
            {loadError}
          </div>
        )}

        {files.length > 0 && (
          <div className="admission-file-list">
            {files.map((entry) => (
              <div
                key={entry.id}
                className={`admission-file-chip ${entry.error ? "error" : ""}`}
                title={entry.error ?? entry.name}
              >
                <FileReportIcon size={14} />
                <span className="admission-file-name">{entry.name}</span>
                <span className="admission-file-meta">
                  {entry.error
                    ? "Failed"
                    : `${entry.rowCount.toLocaleString("en-IN")} rows`}
                </span>
                <button
                  type="button"
                  className="admission-file-remove"
                  onClick={() => removeFile(entry.id)}
                  aria-label={`Remove ${entry.name}`}
                  title="Remove file"
                >
                  <CloseIcon size={12} />
                </button>
              </div>
            ))}
            <button type="button" className="link-btn" onClick={clearAll}>
              Clear all files
            </button>
          </div>
        )}

        {fileErrors.length > 0 && (
          <div className="upload-error admission-file-errors">
            <AlertIcon size={14} />
            <div>
              {fileErrors.map((entry) => (
                <div key={entry.id}>
                  <b>{entry.name}</b>: {entry.error}
                </div>
              ))}
            </div>
          </div>
        )}

        {missingNote.length > 0 && (
          <div className="admission-warn">
            <AlertIcon size={14} />
            Column{missingNote.length === 1 ? "" : "s"} not found in some files and left blank:{" "}
            {missingNote.join(", ")}
          </div>
        )}
      </div>

      {allRows.length === 0 && !busy && !generating && files.length === 0 && (
        <div className="card">
          <div className="placeholder admission-summary-empty">
            <div className="placeholder-icon">
              <FileReportIcon size={30} />
            </div>
            <h2>No report files loaded</h2>
            <p>
              Add the branch report files above to build the combined admission data. Nothing is
              uploaded to a server — files are read in this browser only.
            </p>
          </div>
        </div>
      )}

      {allRows.length > 0 && (
        <>
          <div className="admission-kpi-grid">
            <div className="admission-kpi">
              <span className="admission-kpi-value">
                {generated
                  ? `${generated.branchCount.toLocaleString("en-IN")}${
                      generated.failed.length ? ` / ${generated.totalBranches.toLocaleString("en-IN")}` : ""
                    }`
                  : goodFiles.length.toLocaleString("en-IN")}
              </span>
              <span className="admission-kpi-label">
                {generated ? "Branches loaded" : "Files loaded"}
              </span>
            </div>
            <div className="admission-kpi">
              <span className="admission-kpi-value">{allRows.length.toLocaleString("en-IN")}</span>
              <span className="admission-kpi-label">Total records</span>
            </div>
            <div className="admission-kpi">
              <span className="admission-kpi-value">
                {allRows.filter((row) => isAdmissionRow(row)).length.toLocaleString("en-IN")}
              </span>
              <span className="admission-kpi-label">Total admissions</span>
            </div>
            <div className="admission-kpi">
              <span className="admission-kpi-value">{branchOptions.length.toLocaleString("en-IN")}</span>
              <span className="admission-kpi-label">Branches</span>
            </div>
          </div>

          <div className="card admission-filters">
            <div className="filters">
              <div className="sidebar-search admission-search">
                <span className="search-icon">
                  <SearchIcon size={15} />
                </span>
                <input
                  className="table-search"
                  style={{ paddingLeft: 32 }}
                  placeholder="Search ERP / enrollment code…"
                  value={erpQuery}
                  onChange={(event) => setErpQuery(event.target.value)}
                  aria-label="Search ERP or enrollment code"
                />
              </div>
              <MultiSelect
                label="All Branches"
                options={branchOptions}
                selected={branch}
                onChange={setBranch}
                ariaLabel="Filter by branch"
              />
              <MultiSelect
                label="All Zones"
                options={zoneOptions}
                selected={zone}
                onChange={setZone}
                ariaLabel="Filter by zone"
              />
              <MultiSelect
                label="All Grades"
                options={gradeOptions}
                selected={grade}
                onChange={setGrade}
                ariaLabel="Filter by grade"
              />
              {hasFilters && (
                <button type="button" className="link-btn" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>
            <span className="row-count">
              {filtered.length.toLocaleString("en-IN")} of {allRows.length.toLocaleString("en-IN")} records
            </span>
          </div>

          <div className="admission-viewbar">
            <div className="admission-view-switch" role="tablist" aria-label="Combined data view">
              <button
                type="button"
                role="tab"
                aria-selected={kind === "erp"}
                className={kind === "erp" ? "active" : ""}
                onClick={() => setKind("erp")}
              >
                ERP Level
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={kind === "grade"}
                className={kind === "grade" ? "active" : ""}
                onClick={() => setKind("grade")}
              >
                Grade Wise
              </button>
            </div>
            <span className="admission-caption admission-viewbar-note">
              {kind === "erp"
                ? "One row per ERP record."
                : "Total admissions per grade for the current filters (records with an Admission Date)."}
            </span>
          </div>

          {kind === "erp" ? (
            <>
              <div className="table-wrap admission-table-wrap">
                <table className="data-table admission-summary-table">
                  <thead>
                    <tr>
                      {TABLE_COLUMNS.map((column) => (
                        <th key={column}>{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row, index) => (
                      <tr key={`${row["Enrollment Code"] || row["Branch Name"]}-${safePage * PAGE_SIZE + index}`}>
                        {TABLE_COLUMNS.map((column) => {
                          const value = row[column];
                          return (
                            <td key={column} title={value || undefined}>
                              {value === "" ? "—" : value}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                    {filtered.length === 0 && (
                      <tr>
                        <td colSpan={TABLE_COLUMNS.length} className="table-empty">
                          No records match these filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="admission-pager">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPage(Math.max(0, safePage - 1))}
                  disabled={safePage === 0}
                >
                  Previous
                </button>
                <span>
                  Page {safePage + 1} of {pageCount} · {filtered.length.toLocaleString("en-IN")} rows
                </span>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))}
                  disabled={safePage >= pageCount - 1}
                >
                  Next
                </button>
              </div>
            </>
          ) : (
            <div className="table-wrap admission-table-wrap admission-grade-wrap">
              <table className="data-table admission-grade-table">
                <thead>
                  <tr>
                    <th>Class Name</th>
                    <th className="admission-num-col">Total Admissions</th>
                  </tr>
                </thead>
                <tbody>
                  {gradeTotals.map((entry) => (
                    <tr key={entry.grade}>
                      <td>{entry.grade}</td>
                      <td className="admission-num-col">{entry.admissions.toLocaleString("en-IN")}</td>
                    </tr>
                  ))}
                  {gradeTotals.length === 0 && (
                    <tr>
                      <td colSpan={2} className="table-empty">
                        No admissions match these filters.
                      </td>
                    </tr>
                  )}
                </tbody>
                {gradeTotals.length > 0 && (
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      <td className="admission-num-col">
                        {gradeTotalAdmissions.toLocaleString("en-IN")}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}

          <p className="admission-caption">
            {filtered.length.toLocaleString("en-IN")} filtered record
            {filtered.length === 1 ? "" : "s"} · {admissionCount.toLocaleString("en-IN")} with an
            Admission Date.{" "}
            {missingNote.length > 0
              ? `Some files did not have: ${missingNote.join(", ")}.`
              : generated
                ? "Generated report uses all 11 columns."
                : "All 11 columns were found in the loaded files."}
          </p>

        </>
      )}
    </div>
  );
}
