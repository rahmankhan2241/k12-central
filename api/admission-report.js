/**
 * Vercel Serverless Function — Track Admission data from Eduvate.
 *
 * The ERP splits the admission funnel across three row endpoints:
 *  - admission-report/     one row per admitted student (the 28 report columns)
 *  - application-report/   one row per application fee payment
 *  - registration-report/  one row per registration fee payment
 *
 * This handler merges them for ONE branch and returns the 28 report columns.
 * The browser never sees the ERP token or password.
 *
 * The totalform-report/ endpoint only returns per-branch totals, so it is not
 * used here for rows.
 *
 * Env vars: EDUVATE_USERNAME / EDUVATE_PASSWORD (ERP_USERNAME / ERP_PASSWORD
 * are accepted as a fallback). Never log either value or the token.
 */

const ERP_BASE = "https://orchids.letseduvate.com/qbox";
const FINANCE_BASE = "https://orchids.finance.letseduvate.com/qbox";
const ALLOWED_ORIGINS = new Set(["https://k12-central.vercel.app"]);
const TOKEN_TTL_MS = 10 * 60 * 1000;
const YEARS_TTL_MS = 10 * 60 * 1000;

/** Same 28 columns and order as the existing admission report. */
const COLUMNS = [
  "Class Name", "Branch Name", "Application No", "Application Date", "Application Amount",
  "Registration No", "Registration Date", "Registration Amount", "Admission No",
  "Admission Date", "ERP Generated At", "Admission Date Time", "Enquiry Code",
  "Enrollment Code", "Student Name", "Gender", "Class Section", "Father Name",
  "Latest Status", "Student Status", "System Entered Date", "Student Address",
  "Principal Interview Status", "Special Child Interview Status", "Created At",
  "Staff Admission", "Staff ERP", "IS RTE Student",
];

/** Latest Status values observed in the ERP that mean the student is closed. */
const CLOSED_LATEST_STATUSES = new Set(["admission cancelled"]);

/** The 11 columns kept for the combined Admission Summary report. */
const SUMMARY_COLUMNS = [
  "Class Name", "Branch Name", "Admission Date", "Enrollment Code", "Gender",
  "Student Status", "Latest Status", "Principal Interview Status", "Staff Admission",
  "Special Child Interview Status", "IS RTE Student",
];

let tokenCache = { token: "", at: 0 };
let loginPromise = null;
let yearsCache = { years: null, at: 0 };

// ---------------------------------------------------------------- access
function requestOrigin(req) {
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin) {
    try { return new URL(origin).origin; } catch { /* malformed — try Referer */ }
  }
  const referer = req.headers.referer;
  if (typeof referer === "string" && referer) {
    try { return new URL(referer).origin; } catch { /* malformed */ }
  }
  return "";
}

function isAllowedOrigin(origin) {
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const host = new URL(origin).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- ERP auth
async function login() {
  if (loginPromise) return loginPromise;
  loginPromise = (async () => {
    const username = process.env.EDUVATE_USERNAME || process.env.ERP_USERNAME;
    const password = process.env.EDUVATE_PASSWORD || process.env.ERP_PASSWORD;
    if (!username || !password) {
      throw new Error("ERP credentials are not set on the server");
    }
    let res;
    try {
      res = await fetch(`${ERP_BASE}/erp_user/user-mgmt/staff-login/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, unified_login: true }),
        signal: AbortSignal.timeout(25000),
      });
    } catch {
      throw new Error("ERP login timed out");
    }
    const data = await res.json().catch(() => ({}));
    const token = data?.result?.access || data?.result?.access_token;
    if (!token) throw new Error(`ERP login failed (HTTP ${res.status})`);
    tokenCache = { token, at: Date.now() };
    return token;
  })();
  try {
    return await loginPromise;
  } finally {
    loginPromise = null;
  }
}

async function getToken(force = false) {
  if (!force && tokenCache.token && Date.now() - tokenCache.at < TOKEN_TTL_MS) {
    return tokenCache.token;
  }
  return login();
}

async function erpGet(url, token, retry = true) {
  let res;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new Error("ERP request timed out");
  }
  if (res.status === 401 && retry) {
    const fresh = await getToken(true);
    return erpGet(url, fresh, false);
  }
  if (!res.ok) throw new Error(`ERP request failed (HTTP ${res.status})`);
  return res.json();
}

function normalizeYears(raw) {
  const list = Array.isArray(raw) ? raw : raw?.data;
  if (!Array.isArray(list)) return [];
  return list
    .map((year) => ({
      id: Number(year?.id),
      session_year: String(year?.session_year ?? ""),
      branches: (Array.isArray(year?.branches) ? year.branches : [])
        .map((branch) => ({
          id: Number(branch?.branch_id),
          name: String(branch?.branch_name ?? ""),
        }))
        .filter((branch) => Number.isInteger(branch.id) && branch.id > 0 && branch.name),
    }))
    .filter((year) => Number.isInteger(year.id) && year.session_year);
}

async function sessionYears() {
  if (yearsCache.years && Date.now() - yearsCache.at < YEARS_TTL_MS) {
    return yearsCache.years;
  }
  const token = await getToken();
  const data = await erpGet(`${FINANCE_BASE}/apiV2/finance-session-year-list/`, token);
  const years = normalizeYears(data);
  yearsCache = { years, at: Date.now() };
  return years;
}

// ------------------------------------------------------------- row mapping
function pad(value) {
  return String(value).padStart(2, "0");
}

function utcDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function parseDate(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]|$)/);
  if (match) return utcDate(Number(match[1]), Number(match[2]), Number(match[3]));
  match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[T ]|$)/);
  if (match) return utcDate(Number(match[3]), Number(match[2]), Number(match[1]));
  return null;
}

function formatDate(value) {
  const date = parseDate(value);
  if (!date) return String(value ?? "");
  return `${pad(date.getUTCDate())}-${pad(date.getUTCMonth() + 1)}-${date.getUTCFullYear()}`;
}

function formatDateTime(value) {
  const date = parseDate(value);
  if (!date) return String(value ?? "");
  const time = String(value ?? "").match(/[T ](\d{2}):(\d{2})/);
  const day = `${pad(date.getUTCDate())}-${pad(date.getUTCMonth() + 1)}-${date.getUTCFullYear()}`;
  return time ? `${day} ${time[1]}:${time[2]}` : day;
}

function amount(value) {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  return Number.isFinite(number) ? String(number) : String(value);
}

function isTrue(value) {
  return value === true || value === 1 || value === "1" || String(value).toLowerCase() === "true";
}

function yesNo(value) {
  if (value === null || value === undefined || value === "") return "";
  return isTrue(value) ? "Yes" : "No";
}

function emptyRecord() {
  return Object.fromEntries(COLUMNS.map((column) => [column, ""]));
}

function admissionRecord(row) {
  return {
    "Class Name": row.grade_name || "",
    "Branch Name": row.branch_name || "",
    "Application No": row.application_no || "",
    "Application Date": row.application_date || "",
    "Application Amount": amount(row.application_amount),
    "Registration No": row.registration_no || "",
    "Registration Date": row.registration_date || "",
    "Registration Amount": amount(row.registration_amount),
    "Admission No": row.admission_number || "",
    "Admission Date": row.admission_date || "",
    "ERP Generated At": row.erp_generated_at || "",
    "Admission Date Time": row.admission_datetime || "",
    "Enquiry Code": row.registration__application__enquiry_code || "",
    "Enrollment Code": row.erp_id || "",
    "Student Name": row.student_name || "",
    "Gender": row.gender || "",
    "Class Section": row.section_name || "",
    "Father Name": row.father_name || "",
    "Latest Status": row.latest_status || "",
    "Student Status": isTrue(row.is_active) ? "Active" : "Inactive",
    "System Entered Date": formatDate(row.system_entry_date),
    "Student Address": row.current_address || "",
    "Principal Interview Status": row.principle_interview_status || "",
    "Special Child Interview Status": row.special_child_interview_status || "",
    "Created At": formatDateTime(row.system_entry_date),
    "Staff Admission": yesNo(row.is_staff),
    "Staff ERP": row.staff_erp || "",
    "IS RTE Student": String(row.RTE_STUDENT || "").toUpperCase(),
  };
}

/** Reduce a merged row to the 11 summary columns only. */
function summaryRecord(record) {
  const out = {};
  for (const column of SUMMARY_COLUMNS) out[column] = record[column] ?? "";
  return out;
}

function applicationRecord(row) {
  const record = emptyRecord();
  record["Class Name"] = row.application__opting_class || "";
  record["Branch Name"] = row.branch_name || "";
  record["Application No"] = row.application__application_number || "";
  record["Application Date"] = row.application__application_date || "";
  record["Application Amount"] = amount(row.payment_amount);
  record["Enquiry Code"] = row.application__enquiry_code || "";
  record["Student Name"] = row.application__student_name || "";
  record["Gender"] = row.application__gender || "";
  record["Father Name"] = row.application__father_name || "";
  record["Student Status"] = "Active";
  record["System Entered Date"] = formatDate(row.application__created_at);
  record["Student Address"] = row.application__address || "";
  record["Created At"] = formatDateTime(row.application__created_at);
  return record;
}

function registrationRecord(row, applicationRow) {
  const record = emptyRecord();
  record["Class Name"] = row.application__opting_class || "";
  record["Branch Name"] = row.branch_name || "";
  record["Application No"] = row.application__application_number || "";
  record["Application Date"] = row.application__application_date || "";
  record["Application Amount"] = applicationRow ? amount(applicationRow.payment_amount) : "";
  record["Registration No"] = row.registration_number || "";
  record["Registration Date"] = row.system_entry_date || "";
  record["Registration Amount"] = amount(row.payment_amount);
  record["Enquiry Code"] = row.application__enquiry_code || "";
  record["Student Name"] = row.application__student_name || "";
  record["Gender"] = row.application__gender || "";
  record["Father Name"] = row.application__father_name || "";
  record["Student Status"] = "Active";
  record["System Entered Date"] = formatDate(row.system_entry_date);
  record["Student Address"] = row.application__address || "";
  record["Created At"] = formatDateTime(row.application__created_at || row.system_entry_date);
  return record;
}

function recordKey(record, fallback) {
  const application = String(record["Application No"] ?? "").trim();
  if (application) return `app:${application.toLowerCase()}`;
  const enquiry = String(record["Enquiry Code"] ?? "").trim();
  if (enquiry) return `enq:${enquiry.toLowerCase()}`;
  return fallback;
}

function mergeRows(admissions, applications, registrations) {
  const applicationByKey = new Map();
  for (const row of applications) {
    const record = applicationRecord(row);
    const key = recordKey(record, `app-row:${row.student_id ?? row.application__application_number ?? ""}`);
    if (!applicationByKey.has(key)) applicationByKey.set(key, { record, raw: row });
  }

  const registrationByKey = new Map();
  for (const row of registrations) {
    const keyFromApp = String(row.application__application_number ?? "").trim().toLowerCase();
    const match = keyFromApp ? applicationByKey.get(`app:${keyFromApp}`) : null;
    const record = registrationRecord(row, match?.raw);
    const key = recordKey(record, `reg-row:${row.registration_number ?? row.student_id ?? ""}`);
    if (!registrationByKey.has(key)) registrationByKey.set(key, record);
  }

  const merged = new Map();
  const admittedKeys = new Set();
  for (const row of admissions) {
    const record = admissionRecord(row);
    const key = recordKey(record, `adm-row:${record["Admission No"] || record["Student Name"]}`);
    admittedKeys.add(key);
    if (!merged.has(key)) merged.set(key, record);
  }
  for (const [key, record] of registrationByKey) {
    if (!admittedKeys.has(key)) merged.set(key, record);
  }
  for (const [key, entry] of applicationByKey) {
    if (!admittedKeys.has(key) && !registrationByKey.has(key)) merged.set(key, entry.record);
  }
  return [...merged.values()];
}

function rowsOf(result, label, warnings) {
  if (result.status === "rejected") {
    const reason = result.reason instanceof Error ? result.reason.message : "request failed";
    warnings.push(`${label}: ${reason}`);
    return [];
  }
  const data = result.value;
  const rows = Array.isArray(data) ? data : data?.data;
  if (!Array.isArray(rows)) {
    warnings.push(`${label}: unexpected response`);
    return [];
  }
  return rows;
}

// ---------------------------------------------------------------- handler
export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  const origin = requestOrigin(req);
  const originOk = isAllowedOrigin(origin);
  const cors = {
    ...(originOk ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Methods": "GET,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };

  if (req.method === "OPTIONS") {
    res.writeHead(204, cors);
    return res.end();
  }
  if (req.method !== "GET") {
    res.writeHead(405, { ...cors, Allow: "GET,OPTIONS", "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
  }
  if (!originOk) {
    res.writeHead(403, { ...cors, "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: false, error: "Forbidden — this endpoint is only callable by the app" }));
  }

  const action = String(req.query?.action ?? "rows");
  try {
    if (action === "years") {
      const years = await sessionYears();
      res.writeHead(200, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(JSON.stringify({ ok: true, years }));
    }

    if (action !== "rows" && action !== "summary") {
      res.writeHead(400, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: false, error: "Unknown action" }));
    }

    const session = String(req.query?.session ?? "").trim();
    const start = String(req.query?.start ?? "").trim();
    const end = String(req.query?.end ?? "").trim();
    const branchId = Number(req.query?.branch_id);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      res.writeHead(400, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: false, error: "start and end must be YYYY-MM-DD" }));
    }
    if (start > end) {
      res.writeHead(400, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: false, error: "start must be on or before end" }));
    }
    if (!Number.isInteger(branchId) || branchId <= 0) {
      res.writeHead(400, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: false, error: "branch_id is required" }));
    }

    const years = await sessionYears();
    const year = years.find((entry) => entry.session_year === session);
    if (!year) {
      res.writeHead(404, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: false, error: `Session ${session || "(empty)"} is not open in the ERP` }));
    }
    const branch = year.branches.find((entry) => entry.id === branchId);
    if (!branch) {
      res.writeHead(404, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: false, error: "Branch is not in this session year" }));
    }

    const token = await getToken();
    const params = new URLSearchParams({
      finance_session_year_id: String(year.id),
      start_date: start,
      end_date: end,
      branch_id: String(branchId),
    }).toString();

    // The Total Form Report page lists per-branch totals from totalform-report,
    // then shows/downloads the rows from the admission, application and
    // registration reports. The summary action follows the same path.
    const wantsSummary = action === "summary";
    const settled = await Promise.allSettled([
      ...(wantsSummary
        ? [erpGet(`${FINANCE_BASE}/apiV1/report/totalform-report/?${params}`, token)]
        : []),
      erpGet(`${FINANCE_BASE}/apiV1/report/admission-report/?${params}`, token),
      erpGet(`${FINANCE_BASE}/apiV1/report/application-report/?${params}`, token),
      erpGet(`${FINANCE_BASE}/apiV1/report/registration-report/?${params}`, token),
    ]);
    const offset = wantsSummary ? 1 : 0;
    const totalResult = wantsSummary ? settled[0] : null;
    const admissionResult = settled[offset];
    const applicationResult = settled[offset + 1];
    const registrationResult = settled[offset + 2];

    const warnings = [];
    let totals = null;
    if (totalResult) {
      const totalRows = rowsOf(totalResult, "totalform-report", warnings);
      const match = totalRows.find((row) => Number(row?.branch_id) === branch.id) ?? totalRows[0];
      if (match) {
        totals = {
          applications: Number(match.total_applications) || 0,
          registrations: Number(match.total_registrations) || 0,
          admissions: Number(match.total_admissions) || 0,
        };
      }
    }
    const admissions = rowsOf(admissionResult, "admission-report", warnings);
    const applications = rowsOf(applicationResult, "application-report", warnings);
    const registrations = rowsOf(registrationResult, "registration-report", warnings);

    if (admissions.length === 0 && applications.length === 0 && registrations.length === 0) {
      const dataWarnings = warnings.filter((warning) => !warning.startsWith("totalform-report:"));
      if (dataWarnings.length === 3) {
        throw new Error(dataWarnings.map((warning) => warning.split(": ").slice(1).join(": ")).join("; "));
      }
    }

    const merged = mergeRows(admissions, applications, registrations);
    const rows = wantsSummary ? merged.map(summaryRecord) : merged;
    res.writeHead(200, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({
      ok: true,
      session,
      branch: { id: branch.id, name: branch.name },
      ...(wantsSummary ? { totals } : {}),
      counts: {
        admissions: admissions.length,
        applications: applications.length,
        registrations: registrations.length,
        merged: merged.length,
      },
      warnings,
      rows,
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.writeHead(502, { ...cors, "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: false, error: message.slice(0, 300) }));
  }
}
