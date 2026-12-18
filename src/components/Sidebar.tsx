import { useMemo, useState } from "react";
import type { NavItem } from "../types";
import {
  DashboardIcon,
  FileReportIcon,
  ClockIcon,
  UploadIcon,
  SearchIcon,
  GearIcon,
  BoxIcon,
} from "../icons";

type SidebarProps = {
  collapsed: boolean;
  activePage: string;
  onNavigate: (id: string) => void;
  /** Hides entries the signed-in account isn't allowed to open. */
  canAccess: (id: string) => boolean;
};

const NAV_SECTIONS: { label: string; items: NavItem[] }[] = [
  {
    label: "General",
    items: [{ id: "home", label: "Home", icon: <DashboardIcon /> }],
  },
  {
    label: "Reports",
    items: [
      {
        id: "pending-grn",
        label: "Pending GRN Report",
        icon: <FileReportIcon />,
        badge: "New",
        keywords: ["grn", "goods", "receipt", "note", "pending", "report"],
      },
      {
        id: "historic-report",
        label: "Historic Report",
        icon: <ClockIcon />,
        keywords: ["historic", "history", "tpnd", "store", "kit", "student", "paid", "installment"],
      },
      {
        id: "po-tracking",
        label: "PO Tracking",
        icon: <FileReportIcon />,
        badge: "New",
        keywords: ["po", "purchase", "order", "sku", "material", "stock", "qty", "tracking"],
      },
      {
        id: "track-admission",
        label: "Track Admission",
        icon: <ClockIcon />,
        badge: "New",
        keywords: ["admission", "track", "tracker", "enquiry", "application", "registration", "pipeline", "stage", "stuck"],
      },
      {
        id: "inventory-reorder",
        label: "Inventory Re-Order 27-28",
        icon: <BoxIcon />,
        badge: "27-28",
        keywords: [
          "inventory",
          "re-order",
          "reorder",
          "re",
          "order",
          "27-28",
          "2027",
          "books",
          "uniform",
          "stock",
          "zone",
        ],
      },
    ],
  },
  {
    label: "Logistics (Coming Soon)",
    items: [
      { id: "vendors", label: "Vendors", icon: <ClockIcon />, keywords: ["vendor", "supplier", "party"] },
      { id: "shipments", label: "Shipments", icon: <UploadIcon />, keywords: ["shipment", "delivery", "dispatch"] },
      { id: "inventory", label: "Inventory", icon: <UploadIcon />, keywords: ["inventory", "stock", "warehouse"] },
    ],
  },
  {
    label: "System",
    items: [
      {
        id: "settings",
        label: "Settings",
        icon: <GearIcon />,
        keywords: ["settings", "config", "configuration", "mapping", "columns"],
      },
    ],
  },
];

export default function Sidebar({ collapsed, activePage, onNavigate, canAccess }: SidebarProps) {
  const [query, setQuery] = useState("");

  const filteredSections = useMemo(() => {
    const permitted = NAV_SECTIONS.map((section) => ({
      ...section,
      items: section.items.filter((item) => canAccess(item.id)),
    })).filter((section) => section.items.length > 0);
    const q = query.trim().toLowerCase();
    if (!q) return permitted;
    return permitted
      .map((section) => ({
        ...section,
        items: section.items.filter((item) => {
          const haystack = [item.label, ...(item.keywords ?? [])].join(" ").toLowerCase();
          return q.split(/\s+/).every((word) => haystack.includes(word));
        }),
      }))
      .filter((section) => section.items.length > 0);
  }, [query, canAccess]);

  return (
    <aside className={`sidebar ${collapsed ? "collapsed" : ""}`}>
      <div className="sidebar-head">
        <div className="sidebar-search">
          <span className="search-icon">
            <SearchIcon size={15} />
          </span>
          <input
            type="text"
            placeholder={collapsed ? "" : "Search menu..."}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search navigation"
          />
        </div>
      </div>
      <nav className="sidebar-nav">
        {filteredSections.length === 0 && (
          <div className="sidebar-section-label">No matches found</div>
        )}
        {filteredSections.map((section) => (
          <div key={section.label}>
            <div className="sidebar-section-label">{section.label}</div>
            {section.items.map((item) => (
              <button
                key={item.id}
                className={`nav-item ${activePage === item.id ? "active" : ""} ${
                  item.id === "inventory-reorder" ? "nav-item-special" : ""
                }`}
                onClick={() => onNavigate(item.id)}
                title={item.label}
              >
                <span className="nav-icon">{item.icon}</span>
                <span className="nav-label">{item.label}</span>
                {item.badge && (
                  <span className={`nav-badge ${item.id === "inventory-reorder" ? "special" : ""}`}>
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar-foot">K12 Central · Logistics Suite v0.1</div>
    </aside>
  );
}
