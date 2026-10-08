import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  const boxRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<"down" | "up">("down");
  const [menuHeight, setMenuHeight] = useState<number | null>(null);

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

  // Keep the popover fully visible inside the modal: open downwards when
  // there is room, flip up when the field sits low in the modal, and size the
  // list to the available space so the whole master is visible at once
  // whenever it fits (two columns for longer masters such as zones).
  useLayoutEffect(() => {
    if (!open) return;
    const box = boxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const modalRect = box.closest(".modal")?.getBoundingClientRect();
    const limitTop = Math.max(modalRect ? modalRect.top : 0, 0);
    const limitBottom = Math.min(
      modalRect ? modalRect.bottom : window.innerHeight,
      window.innerHeight
    );
    const below = limitBottom - rect.bottom - 12;
    const above = rect.top - limitTop - 12;
    const columns = options.length >= 8 ? 2 : 1;
    const rowsWanted = Math.ceil(Math.min(options.length, 16) / columns);
    const wanted = Math.min(rowsWanted, 8) * 34 + 60;
    const down = below >= wanted || below >= above;
    const space = Math.max(160, down ? below : above);
    setPlacement(down ? "down" : "up");
    setMenuHeight(Math.min(wanted, space));
  }, [open, options.length]);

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
        ref={boxRef}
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
        <div
          className={`tagselect-menu ${placement === "up" ? "up" : ""}`}
          style={menuHeight ? { maxHeight: menuHeight } : undefined}
        >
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
          <div
            className={`tagselect-list ${options.length >= 8 ? "cols-2" : ""}`}
            style={menuHeight ? { maxHeight: Math.max(120, menuHeight - 60) } : undefined}
          >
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
