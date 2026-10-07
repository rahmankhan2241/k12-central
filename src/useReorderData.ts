import { useCallback, useEffect, useRef, useState } from "react";
import { isSupabaseConfigured, supabase } from "./supabaseClient";
import type { ReorderGrade, ReorderMaterial, ReorderPlanningConfig, ReorderZone } from "./reorderMasters";

/**
 * Master data for Inventory Re-Order 27-28: zone master, grade master,
 * material master (+ zone/grade mappings) and the planning config row that
 * drives the phase calendar. Everything lives in normalized Supabase tables;
 * the hook aggregates the mapping rows into each material's zoneIds/gradeIds.
 */

export type NewMaterialInput = {
  material_name: string;
  sku_code: string;
  zoneIds: string[];
  gradeIds: string[];
};

export type ZoneResult = { ok: true; zone: ReorderZone } | { ok: false; error: string };
export type GradeResult = { ok: true; grade: ReorderGrade } | { ok: false; error: string };
export type OpResult = { ok: true } | { ok: false; error: string };
export type ImportResult = { imported: number; failures: string[] };

type DbError = { code?: string; message?: string } | null;

function errText(error: DbError, duplicate: string, fallback: string): string {
  if (error?.code === "23505") return duplicate;
  return error?.message || fallback;
}

const byName = (a: { material_name: string }, b: { material_name: string }) =>
  a.material_name.localeCompare(b.material_name);

/** Rewrite the zone/grade mapping rows for one material. */
async function replaceMappings(
  materialId: string,
  zoneIds: string[],
  gradeIds: string[]
): Promise<string | null> {
  const zoneRows = zoneIds.map((zone_id) => ({ material_id: materialId, zone_id }));
  const gradeRows = gradeIds.map((grade_id) => ({ material_id: materialId, grade_id }));
  if (zoneRows.length > 0) {
    const res = await supabase.from("reorder_material_zones").insert(zoneRows);
    if (res.error) return res.error.message;
  }
  if (gradeRows.length > 0) {
    const res = await supabase.from("reorder_material_grades").insert(gradeRows);
    if (res.error) return res.error.message;
  }
  return null;
}

export function useReorderData() {
  const [zones, setZones] = useState<ReorderZone[]>([]);
  const [grades, setGrades] = useState<ReorderGrade[]>([]);
  const [materials, setMaterials] = useState<ReorderMaterial[]>([]);
  const [config, setConfig] = useState<ReorderPlanningConfig | null>(null);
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
      setError("Supabase is not configured.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [zonesQ, gradesQ, matsQ, mzQ, mgQ, cfgQ] = await Promise.all([
      supabase.from("reorder_zone_master").select("*").order("zone_name"),
      supabase.from("reorder_grade_master").select("*").order("grade_name"),
      supabase.from("reorder_material_master").select("*").order("material_name"),
      supabase.from("reorder_material_zones").select("material_id, zone_id"),
      supabase.from("reorder_material_grades").select("material_id, grade_id"),
      supabase
        .from("reorder_planning_config")
        .select("*")
        .order("planning_year", { ascending: false })
        .limit(1),
    ]);
    if (!mounted.current) return;
    const firstError =
      zonesQ.error || gradesQ.error || matsQ.error || mzQ.error || mgQ.error || cfgQ.error;
    if (firstError) {
      setError(firstError.message);
      setLoading(false);
      return;
    }
    setZones((zonesQ.data ?? []) as ReorderZone[]);
    setGrades((gradesQ.data ?? []) as ReorderGrade[]);
    const zoneMap = new Map<string, string[]>();
    for (const row of (mzQ.data ?? []) as { material_id: string; zone_id: string }[]) {
      const list = zoneMap.get(row.material_id) ?? [];
      list.push(row.zone_id);
      zoneMap.set(row.material_id, list);
    }
    const gradeMap = new Map<string, string[]>();
    for (const row of (mgQ.data ?? []) as { material_id: string; grade_id: string }[]) {
      const list = gradeMap.get(row.material_id) ?? [];
      list.push(row.grade_id);
      gradeMap.set(row.material_id, list);
    }
    setMaterials(
      ((matsQ.data ?? []) as ReorderMaterial[]).map((m) => ({
        ...m,
        zoneIds: zoneMap.get(m.material_id) ?? [],
        gradeIds: gradeMap.get(m.material_id) ?? [],
      }))
    );
    setConfig((cfgQ.data?.[0] as ReorderPlanningConfig) ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Add a zone to the master — used by the "add as new zone?" confirm flow. */
  const addZone = useCallback(
    async (name: string): Promise<ZoneResult> => {
      const trimmed = name.trim();
      if (!trimmed) return { ok: false, error: "Zone name is empty." };
      const existing = zones.find((z) => z.zone_name.toLowerCase() === trimmed.toLowerCase());
      if (existing) return { ok: true, zone: existing };
      const { data, error: err } = await supabase
        .from("reorder_zone_master")
        .insert({ zone_name: trimmed })
        .select()
        .single();
      if (!mounted.current) return { ok: false, error: "Page was closed." };
      if (err) {
        return {
          ok: false,
          error: errText(err, `Zone "${trimmed}" already exists in the Zone Master.`, "Could not add the zone."),
        };
      }
      const zone = data as ReorderZone;
      setZones((prev) => [...prev, zone].sort((a, b) => a.zone_name.localeCompare(b.zone_name)));
      return { ok: true, zone };
    },
    [zones]
  );

  /** Add a grade to the master — same confirm-first principle as zones. */
  const addGrade = useCallback(
    async (name: string): Promise<GradeResult> => {
      const trimmed = name.trim();
      if (!trimmed) return { ok: false, error: "Grade name is empty." };
      const existing = grades.find((g) => g.grade_name.toLowerCase() === trimmed.toLowerCase());
      if (existing) return { ok: true, grade: existing };
      const { data, error: err } = await supabase
        .from("reorder_grade_master")
        .insert({ grade_name: trimmed })
        .select()
        .single();
      if (!mounted.current) return { ok: false, error: "Page was closed." };
      if (err) {
        return {
          ok: false,
          error: errText(err, `Grade "${trimmed}" already exists in the Grade Master.`, "Could not add the grade."),
        };
      }
      const grade = data as ReorderGrade;
      setGrades((prev) => [...prev, grade].sort((a, b) => a.grade_name.localeCompare(b.grade_name)));
      return { ok: true, grade };
    },
    [grades]
  );

  const createMaterial = useCallback(async (input: NewMaterialInput): Promise<OpResult> => {
    const { data, error: err } = await supabase
      .from("reorder_material_master")
      .insert({ material_name: input.material_name.trim(), sku_code: input.sku_code.trim() })
      .select()
      .single();
    if (!mounted.current) return { ok: false, error: "Page was closed." };
    if (err) {
      return {
        ok: false,
        error: errText(
          err,
          `A material with this name or SKU already exists (Name: "${input.material_name.trim()}", SKU: "${input.sku_code.trim()}").`,
          "Could not save the material."
        ),
      };
    }
    const material = data as ReorderMaterial;
    const mappingError = await replaceMappings(material.material_id, input.zoneIds, input.gradeIds);
    if (mappingError) {
      // Roll the half-created master row back so the admin can retry cleanly.
      await supabase.from("reorder_material_master").delete().eq("material_id", material.material_id);
      if (!mounted.current) return { ok: false, error: "Page was closed." };
      return { ok: false, error: mappingError };
    }
    setMaterials((prev) =>
      [...prev, { ...material, zoneIds: [...input.zoneIds], gradeIds: [...input.gradeIds] }].sort(byName)
    );
    return { ok: true };
  }, []);

  const updateMaterial = useCallback(
    async (materialId: string, input: NewMaterialInput): Promise<OpResult> => {
      const { error: err } = await supabase
        .from("reorder_material_master")
        .update({ material_name: input.material_name.trim(), sku_code: input.sku_code.trim() })
        .eq("material_id", materialId);
      if (!mounted.current) return { ok: false, error: "Page was closed." };
      if (err) {
        return {
          ok: false,
          error: errText(
            err,
            `Another material already uses this name or SKU (Name: "${input.material_name.trim()}", SKU: "${input.sku_code.trim()}").`,
            "Could not update the material."
          ),
        };
      }
      await supabase.from("reorder_material_zones").delete().eq("material_id", materialId);
      await supabase.from("reorder_material_grades").delete().eq("material_id", materialId);
      const mappingError = await replaceMappings(materialId, input.zoneIds, input.gradeIds);
      if (mappingError) return { ok: false, error: mappingError };
      setMaterials((prev) =>
        prev
          .map((m) =>
            m.material_id === materialId
              ? {
                  ...m,
                  material_name: input.material_name.trim(),
                  sku_code: input.sku_code.trim(),
                  zoneIds: [...input.zoneIds],
                  gradeIds: [...input.gradeIds],
                  updated_at: new Date().toISOString(),
                }
              : m
          )
          .sort(byName)
      );
      return { ok: true };
    },
    []
  );

  const deleteMaterial = useCallback(async (materialId: string): Promise<OpResult> => {
    const { error: err } = await supabase
      .from("reorder_material_master")
      .delete()
      .eq("material_id", materialId);
    if (!mounted.current) return { ok: false, error: "Page was closed." };
    if (err) return { ok: false, error: err.message || "Could not delete the material." };
    setMaterials((prev) => prev.filter((m) => m.material_id !== materialId));
    return { ok: true };
  }, []);

  /**
   * Bulk import of pre-validated rows (the UI validates first and shows a
   * summary). Rows that hit a DB conflict are reported instead of failing
   * the whole batch.
   */
  const importMaterials = useCallback(
    async (inputs: NewMaterialInput[]): Promise<ImportResult> => {
      const failures: string[] = [];
      let imported = 0;
      for (const input of inputs) {
        const res = await createMaterial(input);
        if (res.ok) imported += 1;
        else failures.push(`${input.sku_code || input.material_name || "row"} — ${res.error}`);
      }
      return { imported, failures };
    },
    [createMaterial]
  );

  return {
    zones,
    grades,
    materials,
    config,
    loading,
    error,
    reload: load,
    addZone,
    addGrade,
    createMaterial,
    updateMaterial,
    deleteMaterial,
    importMaterials,
  };
}

export type ReorderData = ReturnType<typeof useReorderData>;
