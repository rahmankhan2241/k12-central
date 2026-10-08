import { useState } from "react";
import { ClockIcon } from "../icons";
import { useReorderData } from "../useReorderData";
import AcadsDashboard from "./reorder/AcadsDashboard";
import LeadTimeRequirement from "./reorder/LeadTimeRequirement";
import NonAcadsPlaceholder from "./reorder/NonAcadsPlaceholder";
import PhaseSalesWorking from "./reorder/PhaseSalesWorking";
import ReorderEntry from "./reorder/ReorderEntry";
import WorkingSection from "./reorder/WorkingSection";

/**
 * Inventory Re-Order 27-28 — flagship module.
 *
 * Flow (Step 2): entry choice (ACADS / NON-ACADS) → Acads Dashboard →
 * Working → Expected Phase-wise Sales Working (phase calendar + Material
 * Master). NON-ACADS is a visual placeholder until its requirements are
 * defined. Later steps (expected sales calc, growth calc, forecasting…)
 * plug in as new Working modules without changing this skeleton.
 */
type View = "entry" | "acads" | "non-acads" | "working" | "phase-sales" | "lead-time";

export default function InventoryReorderPage() {
  const [view, setView] = useState<View>("entry");
  const data = useReorderData();

  return (
    <div>
      <div className="page-head">
        <h1 className="page-title">
          <span className="title-chip chip-green">
            <ClockIcon size={19} />
          </span>
          Inventory Re-Order 27-28
        </h1>
      </div>

      {view === "entry" && (
        <ReorderEntry onOpenAcads={() => setView("acads")} onOpenNonAcads={() => setView("non-acads")} />
      )}
      {view === "acads" && (
        <AcadsDashboard onBack={() => setView("entry")} onOpenWorking={() => setView("working")} />
      )}
      {view === "non-acads" && <NonAcadsPlaceholder onBack={() => setView("entry")} />}
      {view === "working" && (
        <WorkingSection
          onBack={() => setView("acads")}
          onOpenPhaseSales={() => setView("phase-sales")}
          onOpenLeadTime={() => setView("lead-time")}
        />
      )}
      {view === "phase-sales" && (
        <PhaseSalesWorking
          data={data}
          onBack={() => setView("working")}
          onOpenAcads={() => setView("acads")}
        />
      )}
      {view === "lead-time" && (
        <LeadTimeRequirement
          data={data}
          onBack={() => setView("working")}
          onOpenAcads={() => setView("acads")}
        />
      )}
    </div>
  );
}
