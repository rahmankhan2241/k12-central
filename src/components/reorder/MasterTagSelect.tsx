import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronIcon } from "../YearDropdownIcons";
import { CloseIcon, PlusIcon } from "../../icons";

/**
 * Multi-select for master-backed fields (Applicable Zones / Applicable
 * Grades): selected values render as removable chips, the popover lists the
 * master with checkboxes + search, and typing an unknown value enables
 * "Add" — which calls onProposeNew so the parent can confirm before the
 * master is extended (new zones are never created silently).
 */
export default function MasterTagSelect({
  label,
  options,
  selected,
  onChange,
  onProposeNew,
  ariaLabel,
}: {
  label: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  onProposeNew?: (name: string) => void;
  ariaLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.toLowerCase().includes(q)) : options;
  }, [options, query]);

  const proposed = query.trim();
  const existsInMaster = options.some((o) => o.toLowerCase() === proposed.toLowerCase());
  const canAdd = onProposeNew !== undefined && proposed.length > 0 && !existsInMaster;

  const toggle = (opt: string) => {
    onChange(selected.includes(opt) ? selected.filter((s) => s !== opt) : [...selected, opt]);
  };

  const propose = () => {
    if (!canAdd) return;
    onProposeNew?.(proposed);
    setQuery("");
  };

  return (
    <div className="tagselect" ref={ref}>
      <div
        className={`tagselect-box ${open ? "open" : ""}`}
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
      >
        {selected.length === 0 && <span className="tagselect-placeholder">{label}</span>}
        {selected.map((s) => (
          <span key={s} className="tagselect-chip">
            {s}
            <button
              type="button"
              className="tagselect-x"
              onClick={(e) => {
                e.stopPropagation();
                onChange(selected.filter((x) => x !== s));
              }}
              aria-label={`Remove ${s}`}
            >
              <CloseIcon size={10} />
            </button>
          </span>
        ))}
        <span className="tagselect-caret">
          <ChevronIcon open={open} />
        </span>
      </div>

      {open && (
        <div className="tagselect-menu">
          <div className="tagselect-add">
            <input
              autoFocus
              value={query}
              placeholder={`Search or add new… (${options.length} in master)`}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  propose();
                }
              }}
            />
            <button type="button" className="btn" disabled={!canAdd} onClick={propose} title={existsInMaster ? "Already in the master — pick it from the list" : "Add a new entry to the master (asks for confirmation)"}>
              <PlusIcon size={13} />
              Add
            </button>
          </div>
          <div className="tagselect-list">
            {visible.map((opt) => (
              <label key={opt} className="msel-item">
                <input type="checkbox" checked={selected.includes(opt)} onChange={() => toggle(opt)} />
                <span>{opt}</span>
              </label>
            ))}
            {visible.length === 0 && (
              <div className="msel-empty">
                {proposed ? `“${proposed}” is not in the master — use Add to propose it` : "No matches"}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
