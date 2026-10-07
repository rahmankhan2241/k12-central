import { ArrowRightIcon, GearIcon, GradIcon } from "../../icons";
import ReorderCrumbs from "./ReorderCrumbs";

/**
 * Acads Dashboard — the hub after choosing ACADS. The main planning
 * dashboard table will be designed later; today the actionable section is
 * the Working area, so it gets the prominent card.
 */
export default function AcadsDashboard({
  onBack,
  onOpenWorking,
}: {
  onBack: () => void;
  onOpenWorking: () => void;
}) {
  return (
    <div className="ro-page">
      <ReorderCrumbs trail={[{ label: "Inventory 27-28", onClick: onBack }, { label: "Acads" }]} />

      <div className="ro-hero acads">
        <span className="ro-hero-icon">
          <GradIcon size={26} />
        </span>
        <div>
          <div className="ro-hero-title">Acads Dashboard</div>
          <div className="ro-hero-sub">
            Book Kits · Stationeries · Activity Kits · Language Books — planning &amp; working area
            for the 2027-28 session.
          </div>
        </div>
      </div>

      <div className="ro-cards">
        <button type="button" className="ro-card enabled" onClick={onOpenWorking}>
          <span className="ro-card-icon">
            <GearIcon size={22} />
          </span>
          <span className="ro-card-title">Working</span>
          <span className="ro-card-desc">
            Planning tools and calculations — phase-wise sales working, growth calculation and more.
          </span>
          <span className="ro-card-cta">
            Open Working
            <ArrowRightIcon size={14} />
          </span>
        </button>

        <div className="ro-card disabled">
          <span className="ro-card-icon">
            <GradIcon size={22} />
          </span>
          <span className="ro-card-title">Main Dashboard</span>
          <span className="ro-card-desc">
            The main Acads planning dashboard (stock vs requirement, phase-wise view) is being
            designed and will appear here.
          </span>
          <span className="ro-card-badge">Coming soon</span>
        </div>
      </div>
    </div>
  );
}
