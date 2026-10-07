import { useMemo, useRef, useState } from "react";
import { FILE_ACCEPT, getExtension } from "../../fileUtils";
import {
  AlertIcon,
  CheckCircleIcon,
  CloseIcon,
  DownloadIcon,
  GearIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
  UploadIcon,
} from "../../icons";
import type { ReorderMaterial } from "../../reorderMasters";
import type { NewMaterialInput, ReorderData } from "../../useReorderData";
import { useAuth } from "../../useAuth";
import MultiSelect from "../MultiSelect";
import MasterTagSelect from "./MasterTagSelect";

/**
 * Material Master — the main editable data section of Expected Phase-wise
 * Sales Working. Materials live in a normalized table with many-to-many
 * mappings to the Zone and Grade masters; the UI shows them as multi-selects.
 * Editing/import are admin-only; everything else can browse/search/export.
 */

type SortKey = "name-asc" | "name-desc" | "sku-asc" | "sku-desc";

type ImportPreview = {
  sourceName: string;
  total: number;
  blank: number;
  valid: NewMaterialInput[];
  errors: { row: number; message: string }[];
};

const IMPORT_HEADERS = ["Material Name", "SKU Code", "Applicable Zones", "Applicable Grades"];

function normalizeKey(s: string): string {
  return s.trim().toLowerCase().replace(/[\s_\-().]/g, "");
}

function splitList(cell: string): string[] {
  return cell
    .split(/[,;]/)
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}

export default function MaterialMaster({ data }: { data: ReorderData }) {
  const { session } = useAuth();
  const isAdmin = session?.isAdmin === true;
  const { zones, grades, materials, loading, error, reload } = data;

  const [search, setSearch] = useState("");
  const [zoneFilter, setZoneFilter] = useState<string[]>([]);
  const [gradeFilter, setGradeFilter] = useState<string[]>([]);
  const [sort, setSort] = useState<SortKey>("name-asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ReorderMaterial | null>(null);
  const [formName, setFormName] = useState("");
  const [formSku, setFormSku] = useState("");
  const [formZoneIds, setFormZoneIds] = useState<string[]>([]);
  const [formGradeIds, setFormGradeIds] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSaving, setFormSaving] = useState(false);

  const [masterPrompt, setMasterPrompt] = useState<{ kind: "zone" | "grade"; name: string } | null>(null);
  const [masterPromptBusy, setMasterPromptBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ReorderMaterial | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importDragOver, setImportDragOver] = useState(false);

  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const zoneById = useMemo(() => new Map(zones.map((z) => [z.zone_id, z.zone_name])), [zones]);
  const zoneByName = useMemo(
    () => new Map(zones.map((z) => [z.zone_name.toLowerCase(), z.zone_id])),
    [zones]
  );
  const gradeById = useMemo(() => new Map(grades.map((g) => [g.grade_id, g.grade_name])), [grades]);
  const gradeByName = useMemo(
    () => new Map(grades.map((g) => [g.grade_name.toLowerCase(), g.grade_id])),
    [grades]
  );
  const zoneNames = useMemo(() => zones.map((z) => z.zone_name), [zones]);
  const gradeNames = useMemo(() => grades.map((g) => g.grade_name), [grades]);

  const q = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    return materials.filter((m) => {
      if (q && !m.material_name.toLowerCase().includes(q) && !m.sku_code.toLowerCase().includes(q)) {
        return false;
      }
      if (zoneFilter.length > 0 && !m.zoneIds.some((id) => zoneFilter.includes(zoneById.get(id) ?? ""))) {
        return false;
      }
      if (gradeFilter.length > 0 && !m.gradeIds.some((id) => gradeFilter.includes(gradeById.get(id) ?? ""))) {
        return false;
      }
      return true;
    });
  }, [materials, q, zoneFilter, gradeFilter, zoneById, gradeById]);

  const sorted = useMemo(() => {
    const rows = [...filtered];
    rows.sort((a, b) => {
      switch (sort) {
        case "name-desc":
          return b.material_name.localeCompare(a.material_name);
        case "sku-asc":
          return a.sku_code.localeCompare(b.sku_code);
        case "sku-desc":
          return b.sku_code.localeCompare(a.sku_code);
        default:
          return a.material_name.localeCompare(b.material_name);
      }
    });
    return rows;
  }, [filtered, sort]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const paged = useMemo(
    () => sorted.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sorted, safePage, pageSize]
  );

  const zoneNamesOf = (m: ReorderMaterial) =>
    m.zoneIds.map((id) => zoneById.get(id)).filter((n): n is string => Boolean(n));
  const gradeNamesOf = (m: ReorderMaterial) =>
    m.gradeIds.map((id) => gradeById.get(id)).filter((n): n is string => Boolean(n));

  const openAddForm = () => {
    setEditing(null);
    setFormName("");
    setFormSku("");
    setFormZoneIds([]);
    setFormGradeIds([]);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (m: ReorderMaterial) => {
    setEditing(m);
    setFormName(m.material_name);
    setFormSku(m.sku_code);
    setFormZoneIds([...m.zoneIds]);
    setFormGradeIds([...m.gradeIds]);
    setFormError(null);
    setFormOpen(true);
  };

  const saveForm = async () => {
    setFormError(null);
    const name = formName.trim();
    const sku = formSku.trim();
    if (!name) {
      setFormError("Material Name is required.");
      return;
    }
    if (!sku) {
      setFormError("SKU Code is required.");
      return;
    }
    const dup = materials.find(
      (m) =>
        m.material_id !== editing?.material_id &&
        (m.material_name.toLowerCase() === name.toLowerCase() || m.sku_code.toLowerCase() === sku.toLowerCase())
    );
    if (dup) {
      setFormError(
        dup.material_name.toLowerCase() === name.toLowerCase()
          ? `A material named "${dup.material_name}" already exists.`
          : `SKU Code "${dup.sku_code}" is already used by "${dup.material_name}".`
      );
      return;
    }
    setFormSaving(true);
    const input: NewMaterialInput = { material_name: name, sku_code: sku, zoneIds: formZoneIds, gradeIds: formGradeIds };
    const res = editing
      ? await data.updateMaterial(editing.material_id, input)
      : await data.createMaterial(input);
    setFormSaving(false);
    if (!res.ok) {
      setFormError(res.error);
      return;
    }
    setFormOpen(false);
    setNotice({
      kind: "success",
      text: editing
        ? `Material "${name}" updated.`
        : `Material "${name}" added to the Material Master.`,
    });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    const res = await data.deleteMaterial(deleteTarget.material_id);
    setDeleteBusy(false);
    if (!res.ok) {
      setNotice({ kind: "error", text: res.error });
      setDeleteTarget(null);
      return;
    }
    setNotice({ kind: "success", text: `Material "${deleteTarget.material_name}" deleted.` });
    setDeleteTarget(null);
  };

  const confirmAddToMaster = async () => {
    if (!masterPrompt) return;
    setMasterPromptBusy(true);
    const res =
      masterPrompt.kind === "zone"
        ? await data.addZone(masterPrompt.name)
        : await data.addGrade(masterPrompt.name);
    setMasterPromptBusy(false);
    if (!res.ok) {
      setNotice({ kind: "error", text: res.error });
      setMasterPrompt(null);
      return;
    }
    const newId = "zone" in res ? res.zone.zone_id : res.grade.grade_id;
    if (masterPrompt.kind === "zone") {
      setFormZoneIds((prev) => (prev.includes(newId) ? prev : [...prev, newId]));
    } else {
      setFormGradeIds((prev) => (prev.includes(newId) ? prev : [...prev, newId]));
    }
    setNotice({
      kind: "success",
      text: `"${masterPrompt.name}" added to the ${masterPrompt.kind === "zone" ? "Zone" : "Grade"} Master.`,
    });
    setMasterPrompt(null);
  };

  const handleImportFile = async (file: File | null | undefined) => {
    if (!file) return;
    setNotice(null);
    if (!getExtension(file.name)) {
      setNotice({ kind: "error", text: "Unsupported file type. Please upload a .csv, .xlsx or .xls file." });
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const XLSX = await import("xlsx");
      const wb = XLSX.read(buf, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "", blankrows: false });
      if (matrix.length < 2) {
        setNotice({ kind: "error", text: "The file appears to have no data rows." });
        return;
      }
      const headerRow = matrix[0].map((h) => {
        const nh = normalizeKey(String(h));
        if (nh === "materialname" || nh === "material" || nh === "name") return "name";
        if (nh === "skucode" || nh === "sku" || nh === "code") return "sku";
        if (nh === "applicablezones" || nh === "zones" || nh === "zone") return "zones";
        if (nh === "applicablegrades" || nh === "grades" || nh === "grade") return "grades";
        return null;
      });
      const nameIdx = headerRow.indexOf("name");
      const skuIdx = headerRow.indexOf("sku");
      const zonesIdx = headerRow.indexOf("zones");
      const gradesIdx = headerRow.indexOf("grades");
      if (nameIdx === -1 || skuIdx === -1) {
        setNotice({
          kind: "error",
          text: "Could not find the required columns (Material Name, SKU Code). Optional: Applicable Zones, Applicable Grades.",
        });
        return;
      }
      const errors: ImportPreview["errors"] = [];
      const valid: NewMaterialInput[] = [];
      let blank = 0;
      const skuSeen = new Map<string, number>();
      const nameSeen = new Map<string, number>();
      for (let r = 1; r < matrix.length; r++) {
        const row = matrix[r];
        const rowNum = r + 1;
        const name = String(row[nameIdx] ?? "").trim();
        const sku = String(row[skuIdx] ?? "").trim();
        const zoneValues = zonesIdx === -1 ? [] : splitList(String(row[zonesIdx] ?? ""));
        const gradeValues = gradesIdx === -1 ? [] : splitList(String(row[gradesIdx] ?? ""));
        if (!name && !sku && zoneValues.length === 0 && gradeValues.length === 0) {
          blank += 1;
          continue;
        }
        let rowOk = true;
        if (!name) {
          errors.push({ row: rowNum, message: "Material Name is missing." });
          rowOk = false;
        }
        if (!sku) {
          errors.push({ row: rowNum, message: "SKU Code is missing." });
          rowOk = false;
        }
        const unknownZones = zoneValues.filter((z) => !zoneByName.has(z.toLowerCase()));
        if (unknownZones.length > 0) {
          errors.push({
            row: rowNum,
            message: `Unknown zone(s): ${unknownZones.join(", ")} — add them to the Zone Master first.`,
          });
          rowOk = false;
        }
        const unknownGrades = gradeValues.filter((g) => !gradeByName.has(g.toLowerCase()));
        if (unknownGrades.length > 0) {
          errors.push({
            row: rowNum,
            message: `Unknown grade(s): ${unknownGrades.join(", ")} — add them to the Grade Master first.`,
          });
          rowOk = false;
        }
        const skuKey = sku.toLowerCase();
        if (sku) {
          const prevRow = skuSeen.get(skuKey);
          if (prevRow) {
            errors.push({ row: rowNum, message: `Duplicate SKU Code "${sku}" (also on row ${prevRow}).` });
            rowOk = false;
          } else if (materials.some((m) => m.sku_code.toLowerCase() === skuKey)) {
            errors.push({ row: rowNum, message: `SKU Code "${sku}" already exists in the Material Master.` });
            rowOk = false;
          } else {
            skuSeen.set(skuKey, rowNum);
          }
        }
        const nameKey = name.toLowerCase();
        if (name) {
          const prevRow = nameSeen.get(nameKey);
          if (prevRow) {
            errors.push({ row: rowNum, message: `Duplicate Material Name "${name}" (also on row ${prevRow}).` });
            rowOk = false;
          } else if (materials.some((m) => m.material_name.toLowerCase() === nameKey)) {
            errors.push({ row: rowNum, message: `Material "${name}" already exists in the Material Master.` });
            rowOk = false;
          } else {
            nameSeen.set(nameKey, rowNum);
          }
        }
        if (rowOk) {
          valid.push({
            material_name: name,
            sku_code: sku,
            zoneIds: zoneValues.map((z) => zoneByName.get(z.toLowerCase())!).filter(Boolean),
            gradeIds: gradeValues.map((g) => gradeByName.get(g.toLowerCase())!).filter(Boolean),
          });
        }
      }
      setImportPreview({ sourceName: file.name, total: matrix.length - 1, blank, valid, errors });
    } catch {
      setNotice({ kind: "error", text: "Could not read the file. Please check it is a valid Excel/CSV file." });
    }
  };

  const runImport = async () => {
    if (!importPreview || importPreview.valid.length === 0) return;
    setImportBusy(true);
    const res = await data.importMaterials(importPreview.valid);
    setImportBusy(false);
    setImportPreview(null);
    setImportOpen(false);
    if (res.imported > 0) {
      setNotice({
        kind: "success",
        text: `Imported ${res.imported} material${res.imported === 1 ? "" : "s"} from "${importPreview.sourceName}".`,
      });
    }
    if (res.failures.length > 0) {
      setNotice({
        kind: "error",
        text: `${res.imported} imported, ${res.failures.length} failed: ${res.failures
          .slice(0, 3)
          .join(" | ")}${res.failures.length > 3 ? " …" : ""}`,
      });
    }
  };

  const exportRows = () =>
    sorted.map((m) => [m.material_name, m.sku_code, zoneNamesOf(m).join(", "), gradeNamesOf(m).join(", ")]);

  const downloadCurrent = async () => {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([IMPORT_HEADERS, ...exportRows()]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Material Master");
    XLSX.writeFile(wb, "Material_Master_Current.xlsx");
  };

  const downloadCsv = async () => {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([IMPORT_HEADERS, ...exportRows()]);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Material_Master_Current.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadTemplate = async () => {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([
      IMPORT_HEADERS,
      ["English Book", "ENG-001", "Bangalore, Mumbai", "Grade 1, Grade 2"],
      ["Maths Book", "MAT-001", "Bangalore, Pune", "Grade 1"],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Material Master");
    XLSX.writeFile(wb, "Material_Master_Template.xlsx");
  };

  return (
    <div className="card material-master">
      <div className="card-head">
        <div className="card-title">Material Master</div>
        <div className="ro-head-actions">
          <span className="row-count">
            {materials.length} material{materials.length === 1 ? "" : "s"}
          </span>
          {isAdmin && (
            <button type="button" className="btn primary" onClick={openAddForm}>
              <PlusIcon size={14} />
              Add Material
            </button>
          )}
        </div>
      </div>
      <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {loading ? (
          <div className="placeholder">
            <span className="spinner" aria-hidden="true" />
            <h2>Loading master data…</h2>
            <p>Fetching zones, grades, materials and the planning configuration.</p>
          </div>
        ) : (
          <>
            {error && (
              <div className="upload-error">
                <AlertIcon size={14} />
                Could not load master data: {error}
                <button type="button" className="link-btn" onClick={() => void reload()}>
                  Retry now
                </button>
              </div>
            )}
            {notice && (
              <div className={`validation-banner ${notice.kind === "success" ? "success" : "error"}`} style={{ marginBottom: 0 }}>
                {notice.kind === "success" ? <CheckCircleIcon size={15} /> : <AlertIcon size={15} />}
                <div>{notice.text}</div>
                <button type="button" className="vib-close" onClick={() => setNotice(null)} aria-label="Dismiss">
                  <CloseIcon size={13} />
                </button>
              </div>
            )}

            <div className="table-toolbar ro-toolbar">
              <div className="filters">
                <div className="sidebar-search" style={{ width: 220 }}>
                  <span className="search-icon">
                    <SearchIcon size={15} />
                  </span>
                  <input
                    className="table-search"
                    style={{ paddingLeft: 32 }}
                    placeholder="Search name or SKU…"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>
                <MultiSelect
                  label="All Zones"
                  options={zoneNames}
                  selected={zoneFilter}
                  onChange={(next) => {
                    setZoneFilter(next);
                    setPage(1);
                  }}
                  ariaLabel="Filter by zone"
                />
                <MultiSelect
                  label="All Grades"
                  options={gradeNames}
                  selected={gradeFilter}
                  onChange={(next) => {
                    setGradeFilter(next);
                    setPage(1);
                  }}
                  ariaLabel="Filter by grade"
                />
                <select
                  className="ro-select"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)}
                  aria-label="Sort materials"
                >
                  <option value="name-asc">Name A→Z</option>
                  <option value="name-desc">Name Z→A</option>
                  <option value="sku-asc">SKU A→Z</option>
                  <option value="sku-desc">SKU Z→A</option>
                </select>
              </div>
              <div className="ro-toolbar-actions">
                {isAdmin && (
                  <button type="button" className="btn" onClick={() => setImportOpen(true)}>
                    <UploadIcon size={14} />
                    Import
                  </button>
                )}
                <button type="button" className="btn" onClick={() => void downloadCurrent()} disabled={materials.length === 0}>
                  <DownloadIcon size={14} />
                  Excel
                </button>
                <button type="button" className="btn" onClick={() => void downloadCsv()} disabled={materials.length === 0}>
                  <DownloadIcon size={14} />
                  CSV
                </button>
                <button type="button" className="btn" onClick={() => void downloadTemplate()}>
                  <GearIcon size={14} />
                  Template
                </button>
              </div>
            </div>

            <div className="table-wrap material-wrap">
              <table className="data-table material-table">
                <thead>
                  <tr>
                    <th style={{ width: 40 }}>#</th>
                    <th>Material Name</th>
                    <th>SKU Code</th>
                    <th>Applicable Zones</th>
                    <th>Applicable Grades</th>
                    {isAdmin && <th style={{ width: 80 }} />}
                  </tr>
                </thead>
                <tbody>
                  {paged.map((m, i) => (
                    <tr key={m.material_id}>
                      <td className="mapping-idx">{(safePage - 1) * pageSize + i + 1}</td>
                      <td className="cell-strong">{m.material_name}</td>
                      <td>{m.sku_code}</td>
                      <td>
                        <div className="ro-chip-row">
                          {zoneNamesOf(m).length === 0 ? (
                            <span className="ro-none">—</span>
                          ) : (
                            zoneNamesOf(m).map((n) => (
                              <span key={n} className="ro-chip">
                                {n}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="ro-chip-row">
                          {gradeNamesOf(m).length === 0 ? (
                            <span className="ro-none">—</span>
                          ) : (
                            gradeNamesOf(m).map((n) => (
                              <span key={n} className="ro-chip grade">
                                {n}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      {isAdmin && (
                        <td>
                          <div className="ro-row-actions">
                            <button type="button" className="icon-btn" onClick={() => openEditForm(m)} title="Edit material">
                              <PencilIcon size={13} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn danger"
                              onClick={() => setDeleteTarget(m)}
                              title="Delete material"
                            >
                              <TrashIcon size={13} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                  {paged.length === 0 && (
                    <tr>
                      <td colSpan={isAdmin ? 6 : 5} className="table-empty">
                        {materials.length === 0
                          ? "No materials yet — add the first material or import from Excel."
                          : `No materials match "${search.trim()}" or the selected filters.`}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="ro-pager">
              <span className="row-count">
                {sorted.length === 0
                  ? "0 rows"
                  : `${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, sorted.length)} of ${sorted.length}`}
              </span>
              <div className="ro-pager-controls">
                <select
                  className="ro-select"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  aria-label="Rows per page"
                >
                  <option value={10}>10 rows</option>
                  <option value={25}>25 rows</option>
                  <option value={50}>50 rows</option>
                  <option value={100}>100 rows</option>
                </select>
                <button type="button" className="btn" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>
                  ‹ Prev
                </button>
                <span className="ro-pager-page">
                  Page {safePage} of {pageCount}
                </span>
                <button
                  type="button"
                  className="btn"
                  disabled={safePage >= pageCount}
                  onClick={() => setPage(safePage + 1)}
                >
                  Next ›
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {formOpen && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setFormOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={editing ? "Edit material" : "Add material"}>
            <div className="modal-head">
              <h3>
                <PencilIcon size={15} />
                {editing ? `Edit material — ${editing.material_name}` : "Add material"}
              </h3>
              <button type="button" className="modal-close" onClick={() => setFormOpen(false)} aria-label="Close">
                <CloseIcon size={14} />
              </button>
            </div>
            <div className="modal-body ro-form">
              <label className="ro-field">
                <span>Material Name *</span>
                <input
                  autoFocus
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. English Book"
                />
              </label>
              <label className="ro-field">
                <span>SKU Code *</span>
                <input value={formSku} onChange={(e) => setFormSku(e.target.value)} placeholder="e.g. ENG-001" />
              </label>
              <div className="ro-field">
                <span>Applicable Zones</span>
                <MasterTagSelect
                  label="Select zones"
                  options={zoneNames}
                  selected={formZoneIds.map((id) => zoneById.get(id) ?? "").filter(Boolean)}
                  onChange={(names) =>
                    setFormZoneIds(names.map((n) => zoneByName.get(n.toLowerCase())!).filter(Boolean))
                  }
                  onProposeNew={(name) => setMasterPrompt({ kind: "zone", name })}
                  ariaLabel="Applicable zones"
                />
              </div>
              <div className="ro-field">
                <span>Applicable Grades</span>
                <MasterTagSelect
                  label="Select grades"
                  options={gradeNames}
                  selected={formGradeIds.map((id) => gradeById.get(id) ?? "").filter(Boolean)}
                  onChange={(names) =>
                    setFormGradeIds(names.map((n) => gradeByName.get(n.toLowerCase())!).filter(Boolean))
                  }
                  onProposeNew={(name) => setMasterPrompt({ kind: "grade", name })}
                  ariaLabel="Applicable grades"
                />
              </div>
              {formError && (
                <div className="upload-error" style={{ margin: 0 }}>
                  <AlertIcon size={14} />
                  {formError}
                </div>
              )}
            </div>
            <div className="modal-foot">
              <button type="button" className="btn" onClick={() => setFormOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn primary" onClick={() => void saveForm()} disabled={formSaving}>
                {formSaving ? "Saving…" : editing ? "Save changes" : "Add material"}
              </button>
            </div>
          </div>
        </div>
      )}

      {masterPrompt && (
        <div className="modal-backdrop">
          <div className="modal" role="dialog" aria-modal="true" aria-label="Confirm new master entry">
            <div className="modal-head">
              <h3>
                <AlertIcon size={15} />
                Not in the {masterPrompt.kind === "zone" ? "Zone" : "Grade"} Master
              </h3>
            </div>
            <div className="modal-body">
              <p className="param-note" style={{ margin: 0 }}>
                “{masterPrompt.name}” is not currently available in the {masterPrompt.kind === "zone" ? "Zone" : "Grade"}{" "}
                Master. Do you want to add it as a new{" "}
                {masterPrompt.kind === "zone" ? "zone" : "grade"}?
              </p>
            </div>
            <div className="modal-foot">
              <button type="button" className="btn" onClick={() => setMasterPrompt(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => void confirmAddToMaster()}
                disabled={masterPromptBusy}
              >
                {masterPromptBusy ? "Adding…" : masterPrompt.kind === "zone" ? "Add Zone" : "Add Grade"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="modal-backdrop">
          <div className="modal" role="dialog" aria-modal="true" aria-label="Confirm delete">
            <div className="modal-head">
              <h3>
                <AlertIcon size={15} />
                Delete material?
              </h3>
            </div>
            <div className="modal-body">
              <p className="param-note" style={{ margin: 0 }}>
                “<strong>{deleteTarget.material_name}</strong>” ({deleteTarget.sku_code}) will be
                removed from the Material Master together with its zone and grade mappings. This
                cannot be undone.
              </p>
            </div>
            <div className="modal-foot">
              <button type="button" className="btn" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button type="button" className="btn danger" onClick={() => void confirmDelete()} disabled={deleteBusy}>
                {deleteBusy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {importOpen && !importPreview && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setImportOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Import material master">
            <div className="modal-head">
              <h3>
                <UploadIcon size={15} />
                Import Material Master
              </h3>
              <button type="button" className="modal-close" onClick={() => setImportOpen(false)} aria-label="Close">
                <CloseIcon size={14} />
              </button>
            </div>
            <div className="modal-body">
              <div
                className={`dropzone compact ${importDragOver ? "drag" : ""}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setImportDragOver(true);
                }}
                onDragLeave={() => setImportDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setImportDragOver(false);
                  void handleImportFile(e.dataTransfer.files?.[0]);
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
                    or click to browse · columns: Material Name | SKU Code | Applicable Zones | Applicable Grades
                    (zones/grades comma-separated)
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
                Every row is validated first (missing name/SKU, unknown zones or grades, duplicate
                SKUs or materials). You will see a validation summary before anything is saved.
              </p>
            </div>
          </div>
        </div>
      )}

      {importPreview && (
        <div className="modal-backdrop">
          <div className="modal" role="dialog" aria-modal="true" aria-label="Import validation summary">
            <div className="modal-head">
              <h3>
                <CheckCircleIcon size={15} />
                Validation summary — {importPreview.sourceName}
              </h3>
              <button
                type="button"
                className="modal-close"
                onClick={() => setImportPreview(null)}
                aria-label="Close"
              >
                <CloseIcon size={14} />
              </button>
            </div>
            <div className="modal-body">
              <div className="ro-import-stats">
                <div className="ro-stat">
                  <span className="ro-stat-value">{importPreview.total}</span>
                  <span className="ro-stat-label">Total rows</span>
                </div>
                <div className="ro-stat ok">
                  <span className="ro-stat-value">{importPreview.valid.length}</span>
                  <span className="ro-stat-label">Valid</span>
                </div>
                <div className="ro-stat bad">
                  <span className="ro-stat-value">{importPreview.errors.length}</span>
                  <span className="ro-stat-label">Errors</span>
                </div>
                {importPreview.blank > 0 && (
                  <div className="ro-stat">
                    <span className="ro-stat-value">{importPreview.blank}</span>
                    <span className="ro-stat-label">Blank skipped</span>
                  </div>
                )}
              </div>
              {importPreview.errors.length > 0 && (
                <div className="ro-errors-list">
                  {importPreview.errors.map((e, i) => (
                    <div key={`${e.row}-${i}`} className="ro-error-line">
                      <span className="ro-error-row">Row {e.row}</span>
                      <span>{e.message}</span>
                    </div>
                  ))}
                </div>
              )}
              <p className="param-note">
                {importPreview.valid.length === 0
                  ? "No valid rows to import — fix the errors above and re-upload."
                  : `Only the ${importPreview.valid.length} valid row${importPreview.valid.length === 1 ? "" : "s"} will be imported. Rows with errors are skipped.`}
              </p>
            </div>
            <div className="modal-foot">
              <button type="button" className="btn" onClick={() => setImportPreview(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => void runImport()}
                disabled={importPreview.valid.length === 0 || importBusy}
              >
                {importBusy
                  ? "Importing…"
                  : `Import ${importPreview.valid.length} valid row${importPreview.valid.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept={FILE_ACCEPT}
        style={{ display: "none" }}
        onChange={(e) => {
          void handleImportFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
