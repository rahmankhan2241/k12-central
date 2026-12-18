import type * as XLSXNS from "xlsx-js-style";
import { ADMISSION_COLUMNS, type StagedAdmissionRow } from "./types";

/** The 28 report columns, then the four Track Admission columns. */
export const EXPORT_COLUMNS = [
  ...ADMISSION_COLUMNS,
  "Stage",
  "Days in stage",
  "Days total",
  "Missing",
];

export function buildAdmissionExportRows(rows: StagedAdmissionRow[]): (string | number)[][] {
  return rows.map((row) => [
    ...ADMISSION_COLUMNS.map((column) => row[column] ?? ""),
    row._stage,
    row._daysInStage ?? "",
    row._daysTotal ?? "",
    row._missing,
  ]);
}

const NAVY = "12325E";
const HEADER_TEXT = "DCE8F7";

const headerStyle: XLSXNS.CellStyle = {
  font: { bold: true, color: { rgb: HEADER_TEXT }, sz: 11 },
  fill: { patternType: "solid", fgColor: { rgb: NAVY } },
  alignment: { horizontal: "left", vertical: "center" },
};

const WIDTHS: Record<string, number> = {
  "Class Name": 14,
  "Branch Name": 32,
  "Application No": 18,
  "Application Date": 16,
  "Application Amount": 12,
  "Registration No": 18,
  "Registration Date": 16,
  "Registration Amount": 12,
  "Admission No": 18,
  "Admission Date": 16,
  "Enrollment Code": 20,
  "Student Name": 26,
  "Father Name": 24,
  "Latest Status": 20,
  "Student Status": 14,
  "Student Address": 36,
  "Created At": 18,
  "Stage": 13,
  "Days in stage": 12,
  "Days total": 11,
  "Missing": 14,
};

/**
 * Export the rows as .xlsx. The heavy xlsx-js-style library is loaded on demand
 * so it stays out of the main bundle.
 */
export async function exportAdmissionExcel(
  rows: StagedAdmissionRow[],
  fileName: string
): Promise<string> {
  const XLSX = await import("xlsx-js-style");
  const data = buildAdmissionExportRows(rows);
  const sheet = XLSX.utils.aoa_to_sheet([EXPORT_COLUMNS, ...data]);

  sheet["!cols"] = EXPORT_COLUMNS.map((column) => ({ wch: WIDTHS[column] ?? 16 }));
  const lastColumn = XLSX.utils.encode_col(EXPORT_COLUMNS.length - 1);
  sheet["!autofilter"] = { ref: `A1:${lastColumn}${data.length + 1}` };

  for (let column = 0; column < EXPORT_COLUMNS.length; column++) {
    const address = XLSX.utils.encode_cell({ r: 0, c: column });
    const cell = (sheet[address] as XLSXNS.CellObject) ?? (sheet[address] = { t: "s", v: "" });
    cell.s = headerStyle;
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Track Admission");
  XLSX.writeFile(workbook, fileName);
  return fileName;
}
