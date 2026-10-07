/** Breadcrumb trail shared by the Inventory 27-28 sub-pages. */
export type Crumb = { label: string; onClick?: () => void };

export default function ReorderCrumbs({ trail }: { trail: Crumb[] }) {
  return (
    <nav className="ro-crumb" aria-label="Breadcrumb">
      {trail.map((c, i) => (
        <span key={`${c.label}-${i}`} className="ro-crumb-item">
          {i > 0 && <span className="ro-crumb-sep">›</span>}
          {c.onClick ? (
            <button type="button" className="ro-crumb-link" onClick={c.onClick}>
              {c.label}
            </button>
          ) : (
            <span className="ro-crumb-here">{c.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
