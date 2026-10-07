import { ArrowRightIcon, GradIcon, ShirtIcon } from "../../icons";

/**
 * Full-screen entry choice for Inventory Re-Order 27-28: ACADS vs NON-ACADS.
 * Picking an option is a major application-level decision, so the two cards
 * are deliberately large and few.
 */
export default function ReorderEntry({
  onOpenAcads,
  onOpenNonAcads,
}: {
  onOpenAcads: () => void;
  onOpenNonAcads: () => void;
}) {
  return (
    <div className="ro-entry">
      <button type="button" className="ro-entry-card acads" onClick={onOpenAcads}>
        <span className="ro-entry-icon">
          <GradIcon size={34} />
        </span>
        <span className="ro-entry-kicker">Option 1</span>
        <span className="ro-entry-title">ACADS</span>
        <span className="ro-entry-sub">Academic materials planning for 2027-28</span>
        <ul className="ro-entry-items">
          <li>Book Kits</li>
          <li>Stationeries</li>
          <li>Activity Kits</li>
          <li>Language Books</li>
        </ul>
        <span className="ro-entry-cta">
          Open Acads Dashboard
          <ArrowRightIcon size={15} />
        </span>
      </button>

      <button type="button" className="ro-entry-card non-acads" onClick={onOpenNonAcads}>
        <span className="ro-entry-icon">
          <ShirtIcon size={34} />
        </span>
        <span className="ro-entry-kicker">Option 2</span>
        <span className="ro-entry-title">NON-ACADS</span>
        <span className="ro-entry-sub">Non-academic supplies for 2027-28</span>
        <ul className="ro-entry-items">
          <li>Uniforms</li>
        </ul>
        <span className="ro-entry-cta">
          Open Non-Acads
          <ArrowRightIcon size={15} />
        </span>
      </button>
    </div>
  );
}
