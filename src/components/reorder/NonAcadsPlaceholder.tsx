import { ShirtIcon } from "../../icons";
import ReorderCrumbs from "./ReorderCrumbs";

/** Non-Acads (Uniforms) — visual placeholder until its requirements are defined. */
export default function NonAcadsPlaceholder({ onBack }: { onBack: () => void }) {
  return (
    <div className="ro-page">
      <ReorderCrumbs trail={[{ label: "Inventory 27-28", onClick: onBack }, { label: "Non-Acads" }]} />

      <div className="ro-hero navy">
        <span className="ro-hero-icon">
          <ShirtIcon size={26} />
        </span>
        <div>
          <div className="ro-hero-title">Non-Acads — Uniforms</div>
          <div className="ro-hero-sub">
            The Uniforms dashboard for 2027-28 will be built once its requirements are defined.
          </div>
        </div>
      </div>

      <div className="card reorder-card">
        <div className="placeholder">
          <div className="placeholder-icon">
            <ShirtIcon size={30} />
          </div>
          <h2>Dashboard coming soon</h2>
          <p>
            The Non-Acads flow (Uniforms) is intentionally left as a placeholder for now. The Acads
            flow — phase-wise sales working and the Material Master — is ready under{" "}
            <b>ACADS → Working</b>.
          </p>
        </div>
      </div>
    </div>
  );
}
