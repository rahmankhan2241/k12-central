import { useCallback, useEffect, useRef, useState } from "react";
import {
  readAdmissionCache,
  writeAdmissionCache,
  type AdmissionCacheEntry,
} from "./admissionCache";
import type { AdmissionRecord, SessionYear, YearPreset } from "./types";

/** Fetch branches six at a time, as the ERP allows. */
const BRANCH_CONCURRENCY = 6;

type YearsResponse = { ok: boolean; years: SessionYear[]; error?: string };
type RowsResponse = {
  ok: boolean;
  rows: AdmissionRecord[];
  warnings?: string[];
  error?: string;
};

export type AdmissionProgress = {
  done: number;
  total: number;
  label: string;
};

export type AdmissionData = {
  rows: AdmissionRecord[];
  meta: AdmissionCacheEntry | null;
  connected: boolean;
  years: SessionYear[];
  fetching: boolean;
  progress: AdmissionProgress;
  error: string | null;
  warnings: string[];
  cacheInfo: string | null;
  connect: () => Promise<SessionYear[]>;
  loadCached: (preset: YearPreset, start: string, end: string) => Promise<boolean>;
  refreshCacheInfo: (preset: YearPreset) => Promise<void>;
  fetchAll: (preset: YearPreset, start: string, end: string) => Promise<void>;
  clear: () => void;
};

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  const body = (await response.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  if (!response.ok || body.ok === false) {
    throw new Error(body.error || `Request failed (HTTP ${response.status})`);
  }
  return body;
}

function formatFetchedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function cacheLabel(entry: AdmissionCacheEntry | null): string | null {
  if (!entry) return null;
  return `${entry.rowCount.toLocaleString("en-IN")} rows, fetched ${formatFetchedAt(entry.fetchedAt)} (${entry.start} to ${entry.end})`;
}

export function useAdmissionData(): AdmissionData {
  const [rows, setRows] = useState<AdmissionRecord[]>([]);
  const [meta, setMeta] = useState<AdmissionCacheEntry | null>(null);
  const [connected, setConnected] = useState(false);
  const [years, setYears] = useState<SessionYear[]>([]);
  const [fetching, setFetching] = useState(false);
  const [progress, setProgress] = useState<AdmissionProgress>({ done: 0, total: 0, label: "" });
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [cacheInfo, setCacheInfo] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const cancelledRef = useRef(false);
  const fetchingRef = useRef(false);
  const yearsRef = useRef<SessionYear[]>([]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
    };
  }, []);

  const connect = useCallback(async () => {
    if (yearsRef.current.length) {
      setConnected(true);
      return yearsRef.current;
    }
    setError(null);
    const body = await getJson<YearsResponse>("/api/admission-report?action=years");
    const list = Array.isArray(body.years) ? body.years : [];
    yearsRef.current = list;
    if (!mountedRef.current) return list;
    setYears(list);
    setConnected(true);
    return list;
  }, []);

  const loadCached = useCallback(
    async (preset: YearPreset, start: string, end: string) => {
      const entry = await readAdmissionCache(preset.session);
      if (!mountedRef.current) return false;
      setCacheInfo(cacheLabel(entry));
      if (!entry || entry.start !== start || entry.end !== end) return false;
      setRows(entry.rows ?? []);
      setMeta(entry);
      setError(null);
      setWarnings([]);
      return true;
    },
    []
  );

  const refreshCacheInfo = useCallback(async (preset: YearPreset) => {
    const entry = await readAdmissionCache(preset.session);
    if (mountedRef.current) setCacheInfo(cacheLabel(entry));
  }, []);

  const clear = useCallback(() => {
    setRows([]);
    setMeta(null);
    setWarnings([]);
    setError(null);
  }, []);

  const fetchAll = useCallback(
    async (preset: YearPreset, start: string, end: string) => {
      if (fetchingRef.current) return;
      fetchingRef.current = true;
      cancelledRef.current = false;
      setFetching(true);
      setError(null);
      setWarnings([]);
      setRows([]);
      setMeta(null);
      setProgress({ done: 0, total: 0, label: "" });

      try {
        const list = yearsRef.current.length ? yearsRef.current : await connect();
        const year = list.find((entry) => entry.session_year === preset.session);
        if (!year) throw new Error(`Session ${preset.session} is not open in the ERP yet.`);

        const branches = year.branches ?? [];
        if (!branches.length) throw new Error(`No branches were found for ${preset.session}.`);

        const collected: AdmissionRecord[] = [];
        const branchWarnings: string[] = [];
        let done = 0;
        let cursor = 0;

        const worker = async () => {
          while (!cancelledRef.current) {
            const branch = branches[cursor];
            cursor += 1;
            if (!branch) return;
            try {
              const query = new URLSearchParams({
                action: "rows",
                session: preset.session,
                start,
                end,
                branch_id: String(branch.id),
              });
              const body = await getJson<RowsResponse>(`/api/admission-report?${query}`);
              if (Array.isArray(body.rows)) collected.push(...body.rows);
              if (body.warnings?.length) {
                branchWarnings.push(`${branch.name}: ${body.warnings.join("; ")}`);
              }
            } catch (branchError) {
              const message = branchError instanceof Error ? branchError.message : String(branchError);
              branchWarnings.push(`${branch.name}: ${message}`);
            }
            done += 1;
            if (mountedRef.current && !cancelledRef.current) {
              setProgress({ done, total: branches.length, label: branch.name });
            }
          }
        };

        await Promise.all(
          Array.from({ length: Math.min(BRANCH_CONCURRENCY, branches.length) }, () => worker())
        );

        if (cancelledRef.current || !mountedRef.current) return;
        if (collected.length === 0 && branchWarnings.length > 0) {
          throw new Error(branchWarnings[0]);
        }

        const entry: AdmissionCacheEntry = {
          year: preset.session,
          session: preset.session,
          start,
          end,
          rowCount: collected.length,
          fetchedAt: new Date().toISOString(),
          rows: collected,
        };
        await writeAdmissionCache(entry);
        if (!mountedRef.current) return;

        setRows(collected);
        setMeta(entry);
        setWarnings(branchWarnings);
        setCacheInfo(cacheLabel(entry));
      } catch (fetchError) {
        if (mountedRef.current) {
          setError(fetchError instanceof Error ? fetchError.message : String(fetchError));
        }
      } finally {
        fetchingRef.current = false;
        if (mountedRef.current) setFetching(false);
      }
    },
    [connect]
  );

  return {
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
    refreshCacheInfo,
    fetchAll,
    clear,
  };
}
