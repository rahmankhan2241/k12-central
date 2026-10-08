/**
 * Phase Sales Data (26-27) — source/audit import layer.
 *
 * This is a SEPARATE entity from the Material Master: Material Master answers
 * "which zone/grade is this SKU applicable to?", Phase Sales Data answers
 * "for this zone + grade during this 15-day phase, what was the expected
 * payment and average daily sales?".
 *
 * Column headers are preserved exactly as they appear in the uploaded file
 * (including the 27-28 year reference) so exports/imports round-trip cleanly.
 */
import { toISODate } from "./reorderMasters";

/** Exact source headers, in file order. */
export const PHASE_SALES_HEADERS = [
  "Zone",
  "Grade",
  "Start-Date",
  "End-Date",
  "In Range Total Paid",
  "% Cont of range to overall payment",
  "27-28 Projection (Zone/Grade)",
  "Expected Range Wise Payment",
  "Avg Daily Sales",
] as const;

/** Required columns — the six business fields of every phase record. */
export const REQUIRED_PHASE_SALES_HEADERS = [
  "Zone",
  "Grade",
  "Start-Date",
  "End-Date",
  "Expected Range Wise Payment",
  "Avg Daily Sales",
] as const;

/** One validated phase record, ready for insert (dates as yyyy-mm-dd). */
export type PhaseSalesRow = {
  zone: string;
  grade: string;
  start_date: string;
  end_date: string;
  in_range_total_paid: number | null;
  range_contribution_pct: number | null;
  projection_2728: number | null;
  expected_range_payment: number;
  avg_daily_sales: number;
};

/** A stored row exactly as it comes back from Supabase. */
export type PhaseSalesDbRow = PhaseSalesRow & {
  row_id: string;
  source_name: string | null;
  imported_at: string;
  created_at: string;
  updated_at: string;
};

export type PhaseSalesImportError = { row: number; message: string };

export type PhaseSalesImportPreview = {
  sourceName: string;
  total: number;
  valid: PhaseSalesRow[];
  errors: PhaseSalesImportError[];
  blank: number;
  duplicates: number;
  missingEntity: number;
  badNumbers: number;
};

/** Header normalization: lowercase, strip spaces / underscores / dashes / punctuation. */
export function normalizeSalesKey(s: string): string {
  return s.trim().toLowerCase().replace(/[\s_\-()./%]/g, "");
}

const HEADER_ALIASES: Record<string, string> = {
  zone: "zone",
  grade: "grade",
  startdate: "start",
  enddate: "end",
  inrangetotalpaid: "paid",
  contofrangetooverallpayment: "pct",
  rangecontributiontopayment: "pct",
  contributionpct: "pct",
  percentofrange: "pct",
  "2728projectionzonegrade": "projection",
  projection2728zonegrade: "projection",
  projectionzonegrade: "projection",
  expectedrangewisepayment: "expected",
  expectedpayment: "expected",
  avgdailysales: "avg",
  avgdailysale: "avg",
};

const MONTH_ABBR = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
];

/**
 * Excel serial number → yyyy-mm-dd, using pure UTC integer arithmetic.
 *
 * A serial is a CALENDAR DAY, not an instant: converting it through a Date
 * epoch and reading the result back with local getters shifts it by a whole
 * day in zones whose offset is not a whole hour or whose historical offset
 * is rounded (Asia/Kolkata stores 17-Mar-2027 as 16-Mar-2027). Only the
 * UTC getters are used here, so the machine timezone cannot affect it.
 */
export function excelSerialToISODate(serial: number): string | null {
  if (!Number.isFinite(serial)) return null;
  const whole = Math.floor(serial);
  if (whole < 1) return null;
  // Excel counts a non-existent 1900-02-29: serial 1 = 1900-01-01, so the
  // first 60 serials are one day behind the 1899-12-30 epoch used from 61 on.
  const epoch = whole < 61 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
  const d = new Date(epoch + whole * 86_400_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

/**
 * A date cell that arrives as a real Date object (SheetJS cellDates). Those
 * instants are built from the serial and can land a fraction of a second
 * BEFORE local midnight — 17-Mar-2027 becomes 2027-03-16T18:29:59.999Z in
 * Asia/Kolkata — which reads back as the previous day. Anything within a
 * minute of the next local midnight is therefore snapped forward.
 */
function sheetDateCellToISO(d: Date): string {
  const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  if (nextMidnight.getTime() - d.getTime() <= 60_000) return toISODate(nextMidnight);
  return toISODate(d);
}

/**
 * Parse a date cell from an uploaded sheet. Handles real Date objects
 * (xlsx cellDates), Excel serial numbers, ISO strings, US M/D/YYYY (the
 * file convention — "01/15/2026"), D/M/Y when the first part cannot be a
 * month, and "01-Jan-2027" style labels. Returns yyyy-mm-dd or null.
 *
 * The parsed day is always the day the file displays — never shifted by the
 * machine's timezone or DST rules.
 */
export function parseSalesDateCell(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return sheetDateCellToISO(value);
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return excelSerialToISODate(value);
  }
  const raw = String(value ?? "").trim();
  if (!raw) return null;

  // ISO: 2027-01-31
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return buildISO(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  // M/D/YYYY (or D/M/Y when the first part is > 12)
  const slash = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (slash) {
    let a = Number(slash[1]);
    let b = Number(slash[2]);
    if (a > 12 && b <= 12) {
      const tmp = a;
      a = b;
      b = tmp;
    }
    return buildISO(Number(slash[3]), a, b);
  }

  // 01-Jan-2027 / 1 Jan 2027
  const named = raw.match(/^(\d{1,2})[\s-]([A-Za-z]{3,})[\s-](\d{4})$/);
  if (named) {
    const mi = MONTH_ABBR.indexOf(named[2].slice(0, 3).toLowerCase());
    if (mi >= 0) return buildISO(Number(named[3]), mi + 1, Number(named[1]));
  }
  return null;
}

function buildISO(y: number, m: number, d: number): string | null {
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const probe = new Date(y, m - 1, d);
  if (probe.getFullYear() !== y || probe.getMonth() !== m - 1 || probe.getDate() !== d) {
    return null;
  }
  return toISODate(probe);
}

/**
 * Parse a numeric cell: strips thousands separators, currency marks and a
 * trailing percent sign. Blank → null (caller decides if that is allowed).
 * Non-numeric junk → null with `invalid` true.
 */
export function parseSalesNumber(value: unknown): { num: number | null; invalid: boolean } {
  if (value === null || value === undefined) return { num: null, invalid: false };
  if (typeof value === "number") {
    return Number.isFinite(value) ? { num: value, invalid: false } : { num: null, invalid: true };
  }
  const raw = String(value).trim();
  if (!raw) return { num: null, invalid: false };
  const cleaned = raw.replace(/[,\s]/g, "").replace(/^[$₹]/, "").replace(/%$/, "");
  if (!/^-?\d*\.?\d+$/.test(cleaned)) return { num: null, invalid: true };
  const num = Number(cleaned);
  return Number.isFinite(num) ? { num, invalid: false } : { num: null, invalid: true };
}

/** Stable lookup key for a phase record: Zone + Grade + Start + End. */
export function phaseSalesKey(zone: string, grade: string, startISO: string, endISO: string): string {
  return `${zone.trim().toLowerCase()}|${grade.trim().toLowerCase()}|${startISO}|${endISO}`;
}

/** Two example rows for the downloadable template. */
export const PHASE_SALES_TEMPLATE_ROWS: string[][] = [
  ["Bangalore", "Grade 1", "01/01/2026", "01/15/2026", "746", "4.2%", "900", "746", "49.73"],
  ["Bangalore", "Grade 1", "01/16/2026", "01/30/2026", "690", "3.9%", "840", "690", "46"],
];

export type PhaseSalesValidation =
  | { ok: true; preview: PhaseSalesImportPreview }
  | { ok: false; error: string };

/**
 * Validate an uploaded sheet against the masters. Never silently drops a
 * row: every rejected row lands in `errors` with its row number, and the
 * preview carries the category counters for the summary dialog.
 */
export function validatePhaseSalesMatrix(
  matrix: unknown[][],
  zoneNames: string[],
  gradeNames: string[],
  sourceName: string
): PhaseSalesValidation {
  if (matrix.length < 2) {
    return { ok: false, error: "The file appears to have no data rows." };
  }

  // Map each header cell to a field key (any column order).
  const headerRow = (matrix[0] ?? []).map((h) => {
    const mapped = HEADER_ALIASES[normalizeSalesKey(String(h ?? ""))];
    return mapped ?? null;
  });
  const missingHeaders = REQUIRED_PHASE_SALES_HEADERS.filter((req) => {
    const fieldKey = HEADER_ALIASES[normalizeSalesKey(req)];
    return !fieldKey || headerRow.indexOf(fieldKey) === -1;
  });
  if (missingHeaders.length > 0) {
    return {
      ok: false,
      error: `Missing required column(s): ${missingHeaders.join(", ")}. Expected the exact headers from the template.`,
    };
  }

  const idx = (field: string) => headerRow.indexOf(field);
  const zoneIdx = idx("zone");
  const gradeIdx = idx("grade");
  const startIdx = idx("start");
  const endIdx = idx("end");
  const paidIdx = idx("paid");
  const pctIdx = idx("pct");
  const projectionIdx = idx("projection");
  const expectedIdx = idx("expected");
  const avgIdx = idx("avg");

  const zoneByLower = new Map(zoneNames.map((z) => [z.trim().toLowerCase(), z]));
  const gradeByLower = new Map(gradeNames.map((g) => [g.trim().toLowerCase(), g]));

  const preview: PhaseSalesImportPreview = {
    sourceName,
    total: matrix.length - 1,
    valid: [],
    errors: [],
    blank: 0,
    duplicates: 0,
    missingEntity: 0,
    badNumbers: 0,
  };
  const seen = new Map<string, number>();

  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r] ?? [];
    const rowNum = r + 1;
    const cell = (i: number) => (i === -1 ? "" : String(row[i] ?? "").trim());
    const rawZone = cell(zoneIdx);
    const rawGrade = cell(gradeIdx);
    const rawStart = cell(startIdx);
    const rawEnd = cell(endIdx);
    const rawExpected = cell(expectedIdx);
    const rawAvg = cell(avgIdx);
    const rawPaid = paidIdx === -1 ? "" : cell(paidIdx);
    const rawPct = pctIdx === -1 ? "" : cell(pctIdx);
    const rawProjection = projectionIdx === -1 ? "" : cell(projectionIdx);

    if (
      !rawZone && !rawGrade && !rawStart && !rawEnd &&
      !rawExpected && !rawAvg && !rawPaid && !rawPct && !rawProjection
    ) {
      preview.blank += 1;
      continue;
    }

    let rowOk = true;

    // 1-2. Zone / Grade must exist in the masters.
    let zone = "";
    if (!rawZone) {
      preview.errors.push({ row: rowNum, message: "Zone is missing." });
      preview.missingEntity += 1;
      rowOk = false;
    } else {
      const canonical = zoneByLower.get(rawZone.toLowerCase());
      if (!canonical) {
        preview.errors.push({
          row: rowNum,
          message: `Unknown zone "${rawZone}" — add it to the Zone Master first.`,
        });
        preview.missingEntity += 1;
        rowOk = false;
      } else {
        zone = canonical;
      }
    }

    let grade = "";
    if (!rawGrade) {
      preview.errors.push({ row: rowNum, message: "Grade is missing." });
      preview.missingEntity += 1;
      rowOk = false;
    } else {
      const canonical = gradeByLower.get(rawGrade.toLowerCase());
      if (!canonical) {
        preview.errors.push({
          row: rowNum,
          message: `Unknown grade "${rawGrade}" — add it to the Grade Master first.`,
        });
        preview.missingEntity += 1;
        rowOk = false;
      } else {
        grade = canonical;
      }
    }

    // 3-4. Dates.
    const startISO = parseSalesDateCell(row[startIdx]);
    if (!startISO) {
      preview.errors.push({ row: rowNum, message: `"${rawStart || "(blank)"}" is not a valid Start-Date.` });
      rowOk = false;
    }
    const endISO = parseSalesDateCell(row[endIdx]);
    if (!endISO) {
      preview.errors.push({ row: rowNum, message: `"${rawEnd || "(blank)"}" is not a valid End-Date.` });
      rowOk = false;
    }

    // 5-7. Numeric fields.
    const expected = parseSalesNumber(row[expectedIdx]);
    if (expected.invalid || expected.num === null) {
      preview.errors.push({
        row: rowNum,
        message: expected.invalid
          ? `Expected Range Wise Payment "${rawExpected}" is not a valid number.`
          : "Expected Range Wise Payment is missing.",
      });
      preview.badNumbers += 1;
      rowOk = false;
    }
    const avg = parseSalesNumber(row[avgIdx]);
    if (avg.invalid || avg.num === null) {
      preview.errors.push({
        row: rowNum,
        message: avg.invalid
          ? `Avg Daily Sales "${rawAvg}" is not a valid number.`
          : "Avg Daily Sales is missing.",
      });
      preview.badNumbers += 1;
      rowOk = false;
    }

    const paid = parseSalesNumber(rawPaid);
    const pct = parseSalesNumber(rawPct);
    const projection = parseSalesNumber(rawProjection);
    for (const [label, parsed, raw] of [
      ["In Range Total Paid", paid, rawPaid],
      ["% Cont of range to overall payment", pct, rawPct],
      ["27-28 Projection (Zone/Grade)", projection, rawProjection],
    ] as const) {
      if (parsed.invalid) {
        preview.errors.push({ row: rowNum, message: `${label} "${raw}" is not a valid number.` });
        preview.badNumbers += 1;
        rowOk = false;
      }
    }

    // 8. Duplicate: Zone + Grade + Start-Date + End-Date.
    if (zone && grade && startISO && endISO) {
      const key = phaseSalesKey(zone, grade, startISO, endISO);
      const firstRow = seen.get(key);
      if (firstRow) {
        preview.errors.push({
          row: rowNum,
          message: `Duplicate record ${zone} × ${grade} (${startISO} → ${endISO}) — already on row ${firstRow}.`,
        });
        preview.duplicates += 1;
        rowOk = false;
      } else {
        seen.set(key, rowNum);
      }
    }

    if (rowOk) {
      preview.valid.push({
        zone,
        grade,
        start_date: startISO!,
        end_date: endISO!,
        in_range_total_paid: paid.num,
        range_contribution_pct: pct.num,
        projection_2728: projection.num,
        expected_range_payment: expected.num!,
        avg_daily_sales: avg.num!,
      });
    }
  }

  return { ok: true, preview };
}
