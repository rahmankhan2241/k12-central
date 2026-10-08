import { CalendarIcon, GearIcon, TrendingUpIcon } from "../../icons";
import ReorderCrumbs from "./ReorderCrumbs";

/**
 * Working — selector screen inside the Acads dashboard. Modules are declared
 * in a registry so new working tools can be added later without redesigning
 * the screen: add an entry with enabled: true and wire its onOpen.
 */
export type WorkingModule = {
  id: string;
  title: string;
  desc: string;
  icon: "calendar" | "growth";
  enabled: boolean;
};

const WORKING_MODULES: WorkingModule[] = [
  {
    id: "phase-sales",
    title: "Expected Phase-wise Sales Working",
    desc: "Phase calendar for 2027-28 (15-day phases) and the Material Master (zones × grades).",
    icon: "calendar",
    enabled: true,
  },
  {
    id: "lead-time",
    title: "Lead Time Requirement",
    desc: "45-day requirement per SKU from the current date using zone × grade phase sales data.",
    icon: "growth",
    enabled: true,
  },
  {
    id: "growth",
    title: "Growth Calculation",
    desc: "Compare 27-28 vs 26-27 payments per zone and grade to find the current growth pattern.",
    icon: "growth",
    enabled: false,
  },
];

export default function WorkingSection({
  onBack,
  onOpenPhaseSales,
  onOpenLeadTime,
}: {
  onBack: () => void;
  onOpenPhaseSales: () => void;
  onOpenLeadTime: () => void;
}) {
  const iconFor = (id: string) =>
    id === "calendar" ? <CalendarIcon size={22} /> : <TrendingUpIcon size={22} />;

  return (
    <div className="ro-page">
      <ReorderCrumbs
        trail={[
          { label: "Inventory 27-28", onClick: onBack },
          { label: "Acads", onClick: onBack },
          { label: "Working" },
        ]}
      />

      <div className="ro-section-head">
        <span className="ro-section-icon">
          <GearIcon size={18} />
        </span>
        <div>
          <div className="ro-section-title">Working</div>
          <div className="ro-section-sub">Pick a working module to open its calculation page.</div>
        </div>
      </div>

      <div className="ro-cards three">
        {WORKING_MODULES.map((m) =>
          m.enabled ? (
            <button
              type="button"
              key={m.id}
              className="ro-card enabled"
              onClick={m.id === "lead-time" ? onOpenLeadTime : onOpenPhaseSales}
              data-module={m.id}
            >
              <span className="ro-card-icon">{iconFor(m.icon)}</span>
              <span className="ro-card-title">{m.title}</span>
              <span className="ro-card-desc">{m.desc}</span>
              <span className="ro-card-cta">
                Open
                <TrendingUpIcon size={13} />
              </span>
            </button>
          ) : (
            <div key={m.id} className="ro-card disabled" data-module={m.id}>
              <span className="ro-card-icon">{iconFor(m.icon)}</span>
              <span className="ro-card-title">{m.title}</span>
              <span className="ro-card-desc">{m.desc}</span>
              <span className="ro-card-badge">Coming soon</span>
            </div>
          )
        )}

        <div className="ro-card slot" aria-hidden="true">
          <span className="ro-card-slot-plus">+</span>
          <span className="ro-card-slot-text">More working modules coming soon</span>
        </div>
      </div>
    </div>
  );
}
