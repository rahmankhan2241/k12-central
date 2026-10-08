import { useCallback, useState } from "react";
import { todayISO } from "./reorderMasters";

/**
 * Shared current-date control for the working pages: the system date by
 * default, with a manual override (dev/testing tool) persisted in
 * localStorage so the Phase Sales page and the Lead Time page always agree.
 */
export const DATE_OVERRIDE_KEY = "k12.reorder.currentDateOverride";

export function useCurrentDateOverride() {
  const [override, setOverride] = useState<string | null>(() => {
    try {
      return localStorage.getItem(DATE_OVERRIDE_KEY);
    } catch {
      return null;
    }
  });

  const currentISO = override ?? todayISO();

  const setCurrentDate = useCallback((iso: string) => {
    setOverride(iso);
    try {
      localStorage.setItem(DATE_OVERRIDE_KEY, iso);
    } catch {
      // ignore
    }
  }, []);

  const resetCurrentDate = useCallback(() => {
    setOverride(null);
    try {
      localStorage.removeItem(DATE_OVERRIDE_KEY);
    } catch {
      // ignore
    }
  }, []);

  return { currentISO, isOverride: Boolean(override), setCurrentDate, resetCurrentDate };
}
