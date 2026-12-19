import { useEffect, useMemo, useRef, useState } from "react";
import MultiSelect from "../components/MultiSelect";
import {
  AlertIcon,
  CloseIcon,
  DownloadIcon,
  FileReportIcon,
  RefreshIcon,
  SearchIcon,
} from "../icons";
import { useAdmissionData } from "../admission/useAdmissionData";
import {
  ADMISSION_COLUMNS,
  DEFAULT_YEAR_LABEL,
  STAGES,
  STAGE_HELP,
  YEAR_PRESETS,
  gradeSortKey,
  presetFor,
  type StageName,
  type StagedAdmissionRow,
} from "../admission/types";
import {
  enrichRows,
  formatDisplayDate,
  formatDisplayDateTime,
  isOpenStage,
  latestStatusSummary,
  stageSummary,
  stuckRows,
} from "../admission/stageLogic";
import { exportAdmissionExcel } from "../admission/exportAdmissionExcel";
import AdmissionSummaryPanel from "../admission/AdmissionSummaryPanel";
import "../admission/admission.css";

const DEFAULT_PRESET = presetFor(DEFAULT_YEAR_LABEL);
const BOARD_LIMIT = 200;
const PAGE_SIZE = 100;

type SortDir = "asc" | "desc";
type SortState = { key: string; dir: SortDir };
type TableColumn = {
  key: string;
  label: string;
  get: (row: StagedAdmissionRow) => string | number;
};

const TABLE_COLUMNS: TableColumn[] = [
  ...ADMISSION_COLUMNS.map((column) => ({
    key: column,
    label: column,
    get: (row: StagedAdmissionRow) => row[column] ?? "",
  })),
  { key: "_stage", label: "Stage", get: (row: StagedAdmissionRow) => row._stage },
  {
    key: "_daysInStage",
    label: "Days in stage",
    get: (row: StagedAdmissionRow) => row._daysInStage ?? "",
  },
  {
    key: "_daysTotal",
    label: "Days total",
    get: (row: StagedAdmissionRow) => row._daysTotal ?? "",
  },
  { key: "_missing", label: "Missing", get: (row: StagedAdmissionRow) => row._missing },
];

const slug = (stage: StageName) => stage.toLowerCase();

function compareRows(
  a: StagedAdmissionRow,
  b: StagedAdmissionRow,
  key: string,
  dir: SortDir
): number {
  const sign = dir === "asc" ? 1 : -1;
  if (key === "_stage") {
    return (STAGES.indexOf(a._stage) - STAGES.indexOf(b._stage)) * sign;
  }
  const aValue =
    key === "_daysInStage" ? a._daysInStage : key === "_daysTotal" ? a._daysTotal : a[key];
  const bValue =
    key === "_daysInStage" ? b._daysInStage : key === "_daysTotal" ? b._daysTotal : b[key];
  if (aValue == null && bValue == null) return 0;
  if (aValue == null) return 1;
  if (bValue == null) return -1;
  if (typeof aValue === "number" && typeof bValue === "number") return (aValue - bValue) * sign;
  return (
    String(aValue).localeCompare(String(bValue), undefined, {
      numeric: true,
      sensitivity: "base",
    }) * sign
  );
}

function detailValue(column: string, value: string): string {
  if (!value) return "—";
  if (
    column === "Created At" ||
    column === "System Entered Date" ||
    column === "Admission Date Time" ||
    column === "ERP Generated At"
  ) {
    return formatDisplayDateTime(value);
  }
  if (column.endsWith("Date")) return formatDisplayDate(value);
  return value;
}

function DetailModal({ row, onClose }: { row: StagedAdmissionRow; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const timeline: { label: string; stage: StageName; date: string; amount: string }[] = [
    { label: "Enquiry", stage: "Enquiry", date: row["Created At"], amount: "" },
    {
      label: "Application",
      stage: "Applied",
      date: row["Application Date"],
      amount: row["Application Amount"],
    },
    {
      label: "Registration",
      stage: "Registered",
      date: row["Registration Date"],
      amount: row["Registration Amount"],
    },
    { label: "Admission", stage: "Admitted", date: row["Admission Date"], amount: "" },
  ];

  return (
    <div
      className="modal-backdrop admission-detail-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="admission-detail" role="dialog" aria-modal="true" aria-label="Student detail">
        <div className="admission-detail-head">
          <div>
            <h3 title={row["Student Name"]}>{row["Student Name"] || "(No name)"}</h3>
            <p>
              {row["Class Name"] || "—"} · {row["Branch Name"] || "—"} · Application{" "}
              {row["Application No"] || "—"}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close student detail">
            <CloseIcon size={15} />
          </button>
        </div>
        <div className="admission-detail-body">
          <div className="admission-detail-stats">
            <span className={`admission-chip stage-${slug(row._stage)}`}>{row._stage}</span>
            <span>
              <b>{row._daysInStage ?? "—"}</b> days in stage
            </span>
            <span>
              <b>{row._daysTotal ?? "—"}</b> days total
            </span>
            <span>Entered {row._stageEnteredOn ? formatDisplayDate(row._stageEnteredOn) : "—"}</span>
            <span>{row._missing ? `Needs ${row._missing}` : "No next step"}</span>
          </div>

          <div className="admission-timeline">
            {timeline.map((step) => (
              <div className={`admission-timeline-step stage-${slug(step.stage)}`} key={step.label}>
                <span className="admission-timeline-label">
                  <span className="admission-dot" />
                  {step.label}
                </span>
                <span className="admission-timeline-date">
                  {step.date ? formatDisplayDate(step.date) : "—"}
                </span>
                <span className="admission-timeline-amount">
                  {step.amount ? `Amount ${step.amount}` : "Amount —"}
                </span>
              </div>
            ))}
          </div>
          <p className="admission-caption">
            Enquiry uses the ERP Created At (system entry date); the report has no separate
            enquiry date.
          </p>

          <div className="admission-fields">
            {ADMISSION_COLUMNS.map((column) => (
              <div className="admission-field" key={column}>
                <span>{column}</span>
                <strong>{detailValue(column, row[column] ?? "")}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function AdmissionPipelinePanel() {
  const {
    rows,
    meta,
    connected,
    years,
    fetching,
    progress,
    error,
    warnings,
    cacheInfo,
    connect,
    loadCached,
    fetchAll,
    clear,
  } = useAdmissionData();

  const [yearLabel, setYearLabel] = useState(DEFAULT_YEAR_LABEL);
  const [start, setStart] = useState(DEFAULT_PRESET.start);
  const [end, setEnd] = useState(DEFAULT_PRESET.end);
  const [reuse, setReuse] = useState(true);
  const [grade, setGrade] = useState<string[]>([]);
  const [branch, setBranch] = useState<string[]>([]);
  const [stageFilter, setStageFilter] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"board" | "table">("board");
  const [boardMetric, setBoardMetric] = useState<"stage" | "total">("stage");
  const [tableSort, setTableSort] = useState<SortState>({ key: "_stage", dir: "asc" });
  const [tablePage, setTablePage] = useState(0);
  const [stuckDays, setStuckDays] = useState("7");
  const [selectedRow, setSelectedRow] = useState<StagedAdmissionRow | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    if (reuse) void loadCached(DEFAULT_PRESET, DEFAULT_PRESET.start, DEFAULT_PRESET.end);
  }, [loadCached, reuse]);

  const today = useMemo(() => new Date(), []);
  const preset = presetFor(yearLabel);
  const staged = useMemo(() => enrichRows(rows, today), [rows, today]);
  const searchText = search.trim().toLowerCase();

  const withoutStage = useMemo(
    () =>
      staged.filter((row) => {
        if (grade.length && !grade.includes(row["Class Name"])) return false;
        if (branch.length && !branch.includes(row["Branch Name"])) return false;
        if (!searchText) return true;
        const name = String(row["Student Name"] ?? "").toLowerCase();
        const applicationNo = String(row["Application No"] ?? "").toLowerCase();
        return name.includes(searchText) || applicationNo.includes(searchText);
      }),
    [staged, grade, branch, searchText]
  );

  const filtered = useMemo(
    () =>
      withoutStage.filter(
        (row) => stageFilter.length === 0 || stageFilter.includes(row._stage)
      ),
    [withoutStage, stageFilter]
  );

  const gradeOptions = useMemo(() => {
    const values = [
      ...new Set(staged.map((row) => String(row["Class Name"] ?? "")).filter(Boolean)),
    ];
    return values.sort(
      (a, b) => gradeSortKey(a) - gradeSortKey(b) || a.localeCompare(b)
    );
  }, [staged]);

  const branchOptions = useMemo(
    () => [
      ...new Set(staged.map((row) => String(row["Branch Name"] ?? "")).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b)),
    [staged]
  );

  const counts = useMemo(() => stageSummary(withoutStage), [withoutStage]);
  const statusValues = useMemo(() => latestStatusSummary(staged), [staged]);
  const threshold = Math.max(0, Number(stuckDays) || 0);
  const stuck = useMemo(() => stuckRows(filtered, threshold), [filtered, threshold]);

  const sorted = useMemo(
    () => [...filtered].sort((a, b) => compareRows(a, b, tableSort.key, tableSort.dir)),
    [filtered, tableSort]
  );
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(tablePage, pageCount - 1);
  const pageRows = sorted.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  useEffect(() => {
    setTablePage(0);
  }, [grade, branch, stageFilter, searchText, tableSort.key, tableSort.dir]);

  const datesValid = Boolean(start && end && start <= end);
  const hasFilters =
    grade.length > 0 || branch.length > 0 || stageFilter.length > 0 || searchText.length > 0;
  const dateMismatch = meta != null && (meta.start !== start || meta.end !== end);
  const sessionOpen =
    years.length === 0 || years.some((entry) => entry.session_year === preset.session);

  const changeYear = (label: string) => {
    const next = presetFor(label);
    setYearLabel(label);
    setStart(next.start);
    setEnd(next.end);
    setStageFilter([]);
    setSelectedRow(null);
    if (reuse) void loadCached(next, next.start, next.end);
    else clear();
  };

  const toggleReuse = (checked: boolean) => {
    setReuse(checked);
    if (checked) void loadCached(presetFor(yearLabel), start, end);
  };

  const handleConnect = async () => {
    try {
      await connect();
    } catch {
      // the hook puts the message in error
    }
  };

  const handleFetch = async () => {
    if (!datesValid) return;
    setSelectedRow(null);
    await fetchAll(presetFor(yearLabel), start, end);
  };

  const handleExport = async (items: StagedAdmissionRow[], label: string) => {
    if (!items.length) return;
    setExporting(true);
    setExportError(null);
    try {
      const safeStart = start.replace(/[^0-9-]/g, "");
      const safeEnd = end.replace(/[^0-9-]/g, "");
      await exportAdmissionExcel(
        items,
        `Admission_${label}_${preset.session}_${safeStart}_to_${safeEnd}.xlsx`
      );
    } catch (exportFailure) {
      setExportError(
        `Export failed: ${exportFailure instanceof Error ? exportFailure.message : String(exportFailure)}`
      );
    } finally {
      setExporting(false);
    }
  };

  const toggleStage = (stage: StageName) => {
    setStageFilter((current) =>
      current.includes(stage)
        ? current.filter((value) => value !== stage)
        : [...current, stage]
    );
  };

  const toggleSort = (key: string) => {
    setTableSort((current) =>
      current.key === key
        ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" }
    );
  };

  const clearFilters = () => {
    setGrade([]);
    setBranch([]);
    setStageFilter([]);
    setSearch("");
  };

  const percent = progress.total
    ? Math.round((progress.done / progress.total) * 100)
    : 0;

  return (
    <>
      <div className="card admission-setup">
        <div className="admission-setup-grid">
          <label className="admission-field-inline">
            <span>Year</span>
            <select value={yearLabel} onChange={(event) => changeYear(event.target.value)}>
              {YEAR_PRESETS.map((item) => (
                <option key={item.label} value={item.label}>
                  {item.label} ({item.session})
                </option>
              ))}
            </select>
          </label>
          <label className="admission-field-inline">
            <span>Start date</span>
            <input
              type="date"
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
          </label>
          <label className="admission-field-inline">
            <span>End date</span>
            <input type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
          </label>
          <label className="admission-check">
            <input
              type="checkbox"
              checked={reuse}
              onChange={(event) => toggleReuse(event.target.checked)}
            />
            <span>Use saved data when the dates match</span>
          </label>
          <div className="admission-setup-actions">
            <button
              type="button"
              className="btn"
              onClick={() => void handleConnect()}
              disabled={fetching}
            >
              Connect
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => void handleFetch()}
              disabled={fetching || !datesValid || !sessionOpen}
            >
              <span className={fetching ? "spin" : ""} style={{ display: "inline-flex" }}>
                <RefreshIcon size={14} />
              </span>
              {fetching ? "Fetching…" : "Fetch admission data"}
            </button>
          </div>
        </div>

        <div className="admission-meta">
          <span className={`admission-dot ${connected ? "ok" : ""}`} />
          <span>
            {connected ? `ERP connected · ${years.length} session years` : "ERP not connected"}
          </span>
          <span>·</span>
          <span>Session {preset.session}</span>
          {cacheInfo && (
            <>
              <span>·</span>
              <span>Saved: {cacheInfo}</span>
            </>
          )}
        </div>

        {!sessionOpen && (
          <div className="upload-error">
            <AlertIcon size={14} />
            Session {preset.session} is not open in the ERP yet. Pick another year.
          </div>
        )}
        {dateMismatch && meta && (
          <div className="admission-warn">
            Loaded data is for {meta.start} to {meta.end}. Press Fetch to load the new range.
          </div>
        )}

        {fetching && (
          <div className="admission-progress-wrap">
            <div
              className="admission-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
            >
              <span style={{ width: `${percent}%` }} />
            </div>
            <div className="admission-progress-label">
              {progress.total
                ? `${progress.done} / ${progress.total} branches · ${percent}%`
                : "Connecting to the ERP…"}
              {progress.label ? ` · ${progress.label}` : ""}
            </div>
          </div>
        )}

        {error && (
          <div className="upload-error">
            <AlertIcon size={14} />
            {error}
          </div>
        )}

        {warnings.length > 0 && (
          <details className="admission-warnings">
            <summary>
              {warnings.length} branch warning{warnings.length === 1 ? "" : "s"}
            </summary>
            <ul>
              {warnings.slice(0, 10).map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
              {warnings.length > 10 && <li>…and {warnings.length - 10} more</li>}
            </ul>
          </details>
        )}
      </div>

      {rows.length > 0 && (
        <>
          <div className="card admission-filters">
            <div className="filters">
              <div className="sidebar-search admission-search">
                <span className="search-icon">
                  <SearchIcon size={15} />
                </span>
                <input
                  className="table-search"
                  style={{ paddingLeft: 32 }}
                  placeholder="Search student / application no…"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Search student name or application number"
                />
              </div>
              <MultiSelect
                label="All Grades"
                options={gradeOptions}
                selected={grade}
                onChange={setGrade}
                ariaLabel="Filter by grade"
              />
              <MultiSelect
                label="All Branches"
                options={branchOptions}
                selected={branch}
                onChange={setBranch}
                ariaLabel="Filter by branch"
              />
              <MultiSelect
                label="All Stages"
                options={[...STAGES]}
                selected={stageFilter}
                onChange={setStageFilter}
                ariaLabel="Filter by stage"
              />
              {hasFilters && (
                <button type="button" className="link-btn" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>
            <span className="row-count">
              {filtered.length.toLocaleString("en-IN")} of {staged.length.toLocaleString("en-IN")} students
            </span>
          </div>

          <div className="admission-stage-grid">
            {counts.map((item) => {
              const active = stageFilter.includes(item.stage);
              return (
                <button
                  type="button"
                  key={item.stage}
                  className={`admission-stage-card stage-${slug(item.stage)} ${active ? "active" : ""}`}
                  onClick={() => toggleStage(item.stage)}
                  aria-pressed={active}
                  title={STAGE_HELP[item.stage]}
                >
                  <span className="admission-stage-name">
                    <span className="admission-dot" />
                    {item.stage}
                  </span>
                  <span className="admission-stage-count">
                    {item.count.toLocaleString("en-IN")}
                  </span>
                  <span className="admission-stage-avg">
                    Avg wait {item.averageDays != null ? `${item.averageDays} d` : "—"}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="admission-caption">
            Counts use the Grade, Branch and Search filters. Click a card to add or remove that
            stage from the filter.
          </p>

          <details className="card admission-status-card">
            <summary>Latest Status values in this data ({statusValues.length})</summary>
            <div className="table-wrap admission-status-body">
              <table className="data-table admission-status-table">
                <thead>
                  <tr>
                    <th>Latest Status</th>
                    <th>Students</th>
                    <th>Closed status?</th>
                  </tr>
                </thead>
                <tbody>
                  {statusValues.map((status) => (
                    <tr key={status.value}>
                      <td>{status.value}</td>
                      <td>{status.count.toLocaleString("en-IN")}</td>
                      <td>{status.closed ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="admission-caption" style={{ padding: "0 18px 14px" }}>
              Closed also applies when Student Status is not Active. Only values present in the
              data are listed.
            </p>
          </details>

          <div className="admission-viewbar">
            <div className="admission-view-switch" role="tablist" aria-label="Admission view">
              <button
                type="button"
                role="tab"
                aria-selected={view === "board"}
                className={view === "board" ? "active" : ""}
                onClick={() => setView("board")}
              >
                Board
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === "table"}
                className={view === "table" ? "active" : ""}
                onClick={() => setView("table")}
              >
                Table
              </button>
            </div>
            {view === "board" && (
              <label className="admission-sort">
                <span>Sort board by</span>
                <select
                  value={boardMetric}
                  onChange={(event) => setBoardMetric(event.target.value as "stage" | "total")}
                >
                  <option value="stage">Days in stage</option>
                  <option value="total">Days total</option>
                </select>
              </label>
            )}
            <button
              type="button"
              className="btn"
              onClick={() => void handleExport(filtered, "Filtered")}
              disabled={exporting || filtered.length === 0}
            >
              <DownloadIcon size={14} />
              {exporting ? "Exporting…" : "Download filtered Excel"}
            </button>
          </div>

          {view === "board" ? (
            <div className="admission-board">
              {STAGES.map((stage) => {
                const stageRows = filtered.filter((row) => row._stage === stage);
                const ordered = [...stageRows].sort((a, b) => {
                  const aValue = boardMetric === "total" ? a._daysTotal : a._daysInStage;
                  const bValue = boardMetric === "total" ? b._daysTotal : b._daysInStage;
                  if (aValue == null && bValue == null) return 0;
                  if (aValue == null) return 1;
                  if (bValue == null) return -1;
                  return bValue - aValue;
                });
                return (
                  <section className={`admission-column stage-${slug(stage)}`} key={stage}>
                    <header className="admission-column-head">
                      <span>{stage}</span>
                      <span className="admission-column-count">
                        {stageRows.length.toLocaleString("en-IN")}
                      </span>
                    </header>
                    <div className="admission-column-body">
                      {ordered.slice(0, BOARD_LIMIT).map((row, index) => {
                        const attention =
                          isOpenStage(row._stage) &&
                          row._daysInStage != null &&
                          row._daysInStage >= threshold;
                        return (
                          <button
                            type="button"
                            className="admission-card"
                            key={`${row["Admission No"] || row["Application No"] || row["Student Name"]}-${index}`}
                            onClick={() => setSelectedRow(row)}
                            title={`${row["Student Name"] || "No name"} — open detail`}
                          >
                            <span className="admission-card-name" title={row["Student Name"]}>
                              {row["Student Name"] || "(No name)"}
                            </span>
                            <span className="admission-card-meta">
                              {row["Class Name"] || "—"} · {row["Branch Name"] || "—"}
                            </span>
                            <span className="admission-card-app">
                              {row["Application No"] ? `App ${row["Application No"]}` : "No application no"}
                            </span>
                            <span className="admission-card-bottom">
                              <span className="admission-days">
                                {row._daysInStage != null ? `${row._daysInStage} d` : "No date"}
                              </span>
                              {attention && (
                                <span className="admission-attention">
                                  {row._daysInStage != null && row._daysInStage >= threshold * 2
                                    ? "Long wait"
                                    : "Stuck"}
                                </span>
                              )}
                              <span className="admission-missing">
                                {row._missing ? `Needs ${row._missing}` : "No next step"}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                      {ordered.length === 0 && (
                        <div className="admission-empty">No students</div>
                      )}
                    </div>
                    {ordered.length > BOARD_LIMIT && (
                      <div className="admission-column-foot">
                        Showing {BOARD_LIMIT} of {ordered.length.toLocaleString("en-IN")} — use the
                        Table view for all.
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          ) : (
            <>
              <div className="table-wrap admission-table-wrap">
                <table className="data-table admission-table">
                  <thead>
                    <tr>
                      {TABLE_COLUMNS.map((column) => (
                        <th
                          key={column.key}
                          aria-sort={
                            tableSort.key === column.key
                              ? tableSort.dir === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                        >
                          <button
                            type="button"
                            className="admission-sort-btn"
                            onClick={() => toggleSort(column.key)}
                            title={`Sort by ${column.label}`}
                          >
                            <span>{column.label}</span>
                            <span>
                              {tableSort.key === column.key
                                ? tableSort.dir === "asc"
                                  ? "▲"
                                  : "▼"
                                : ""}
                            </span>
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row, index) => (
                      <tr
                        key={`${row["Admission No"] || row["Application No"] || row["Student Name"]}-${safePage * PAGE_SIZE + index}`}
                      >
                        {TABLE_COLUMNS.map((column) => {
                          if (column.key === "_stage") {
                            return (
                              <td key={column.key}>
                                <span className={`admission-chip stage-${slug(row._stage)}`}>
                                  {row._stage}
                                </span>
                              </td>
                            );
                          }
                          const value = column.get(row);
                          return (
                            <td key={column.key} title={String(value)}>
                              {value === "" || value == null ? "—" : String(value)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                    {sorted.length === 0 && (
                      <tr>
                        <td colSpan={TABLE_COLUMNS.length} className="table-empty">
                          No students match these filters.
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
                  onClick={() => setTablePage((page) => Math.max(0, page - 1))}
                  disabled={safePage === 0}
                >
                  Previous
                </button>
                <span>
                  Page {safePage + 1} of {pageCount} · {sorted.length.toLocaleString("en-IN")} rows
                </span>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setTablePage((page) => Math.min(pageCount - 1, page + 1))}
                  disabled={safePage >= pageCount - 1}
                >
                  Next
                </button>
              </div>
            </>
          )}

          <section className="card admission-stuck">
            <div className="card-head">
              <div className="card-title admission-stuck-title">
                Stuck students ({stuck.length.toLocaleString("en-IN")}) — waiting more than
                <input
                  className="admission-number"
                  type="number"
                  min={0}
                  step={1}
                  value={stuckDays}
                  onChange={(event) => setStuckDays(event.target.value)}
                  aria-label="Stuck day threshold"
                />
                days
              </div>
              <button
                type="button"
                className="btn"
                onClick={() => void handleExport(stuck, "Stuck")}
                disabled={exporting || stuck.length === 0}
              >
                <DownloadIcon size={14} />
                Export stuck list
              </button>
            </div>
            <div className="table-wrap">
              <table className="data-table admission-stuck-table">
                <thead>
                  <tr>
                    <th>Student Name</th>
                    <th>Grade</th>
                    <th>Branch</th>
                    <th>Application No</th>
                    <th>Stage</th>
                    <th>Days in stage</th>
                    <th>Missing</th>
                  </tr>
                </thead>
                <tbody>
                  {stuck.map((row, index) => (
                    <tr
                      key={`${row["Admission No"] || row["Application No"] || row["Student Name"]}-${index}`}
                    >
                      <td>{row["Student Name"] || "—"}</td>
                      <td>{row["Class Name"] || "—"}</td>
                      <td>{row["Branch Name"] || "—"}</td>
                      <td>{row["Application No"] || "—"}</td>
                      <td>
                        <span className={`admission-chip stage-${slug(row._stage)}`}>
                          {row._stage}
                        </span>
                      </td>
                      <td>
                        <span className="admission-days">{row._daysInStage ?? "—"} d</span>
                      </td>
                      <td>{row._missing || "—"}</td>
                    </tr>
                  ))}
                  {stuck.length === 0 && (
                    <tr>
                      <td colSpan={7} className="table-empty">
                        No open student is waiting longer than {threshold} days.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="admission-caption" style={{ padding: "12px 18px 16px" }}>
              Open stages only (Enquiry, Applied, Registered). Admitted and Closed are excluded.
            </p>
          </section>
        </>
      )}

      {rows.length === 0 && !fetching && (
        <div className="card">
          <div className="placeholder">
            <div className="placeholder-icon">
              <FileReportIcon size={30} />
            </div>
            <h2>No admission data loaded</h2>
            <p>
              Connect to the ERP, pick a year and press Fetch. Saved data for the same year and
              dates loads automatically.
            </p>
          </div>
        </div>
      )}

      {exportError && (
        <div className="upload-error">
          <AlertIcon size={14} />
          {exportError}
        </div>
      )}

      {selectedRow && (
        <DetailModal row={selectedRow} onClose={() => setSelectedRow(null)} />
      )}
    </>
  );
}

export default function TrackAdmissionPanel() {
  const [mode, setMode] = useState<"pipeline" | "summary">("pipeline");
  return (
    <div className="admission-panel">
      <div className="admission-head">
        <h2>Track Admission</h2>
        <p>
          Where each student stands from enquiry to a confirmed admission, or combine the
          downloaded branch reports into one admission summary. The stage is derived from the
          ERP row; nothing is written back.
        </p>
      </div>
      <div className="admission-modebar">
        <div className="admission-view-switch" role="tablist" aria-label="Track Admission mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "pipeline"}
            className={mode === "pipeline" ? "active" : ""}
            onClick={() => setMode("pipeline")}
          >
            Live Pipeline
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "summary"}
            className={mode === "summary" ? "active" : ""}
            onClick={() => setMode("summary")}
          >
            Admission Summary
          </button>
        </div>
      </div>
      {mode === "pipeline" ? <AdmissionPipelinePanel /> : <AdmissionSummaryPanel />}
    </div>
  );
}
