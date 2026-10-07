
/**
 * App metadata helpers — badges shown next to each nav item across Home and
 * the sidebar. Single source so labels stay in sync with src/users.ts.
 */
export const MODULE_BADGES: Record<string, string> = {
  "inventory-reorder": "27-28",
};

export function moduleBadge(id: string): string {
  return MODULE_BADGES[id] ?? "";
}

export function isNewModule(id: string): boolean {
  return id === "inventory-reorder";
}
