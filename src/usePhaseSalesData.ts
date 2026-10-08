import { useCallback, useEffect, useRef, useState } from "react";
import { isSupabaseConfigured, supabase } from "./supabaseClient";
import type { PhaseSalesDbRow, PhaseSalesRow } from "./phaseSalesData";

/**
 * Phase Sales Data (26-27) — loads the stored rows and supports the import
 * flow. Import semantics are REPLACE: a confirmed upload swaps the whole
 * dataset so re-importing a corrected file never piles duplicates on top of
 * the old one (the unique key Zone + Grade + Start + End still protects the
 * table). All values are stored exactly as uploaded — Avg Daily Sales is
 * never recalculated on the way in.
 */
const CHUNK = 500;

export type PhaseSalesReplaceResult =
  | { ok: true; imported: number }
  | { ok: false; error: string };

export function usePhaseSalesData() {
  const [rows, setRows] = useState<PhaseSalesDbRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      setError("Supabase is not configured — phase sales data cannot be loaded.");
      return;
    }
    setLoading(true);
    const { data, error: err } = await supabase
      .from("reorder_phase_sales_data")
      .select("*")
      .order("start_date")
      .order("zone")
      .order("grade");
    if (!mounted.current) return;
    setLoading(false);
    if (err) {
      setError(err.message || "Could not load Phase Sales Data.");
      return;
    }
    setError(null);
    setRows((data ?? []) as PhaseSalesDbRow[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Replace the stored dataset with the validated rows (spec Part 6). */
  const replaceAll = useCallback(
    async (valid: PhaseSalesRow[], sourceName: string): Promise<PhaseSalesReplaceResult> => {
      const { error: delErr } = await supabase
        .from("reorder_phase_sales_data")
        .delete()
        .neq("row_id", "00000000-0000-0000-0000-000000000000");
      if (delErr) {
        return { ok: false, error: `Could not clear existing rows: ${delErr.message}` };
      }
      const stamped = valid.map((r) => ({ ...r, source_name: sourceName }));
      for (let i = 0; i < stamped.length; i += CHUNK) {
        const { error: insErr } = await supabase
          .from("reorder_phase_sales_data")
          .insert(stamped.slice(i, i + CHUNK));
        if (insErr) {
          await load();
          return { ok: false, error: `Insert failed at rows ${i + 1}-${i + CHUNK}: ${insErr.message}` };
        }
      }
      await load();
      return { ok: true, imported: valid.length };
    },
    [load]
  );

  return { rows, loading, error, reload: load, replaceAll };
}

export type PhaseSalesData = ReturnType<typeof usePhaseSalesData>;
