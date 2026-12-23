/**
 * Admin navigation reflects the current operator profile. The API owns enforcement.
 * Badges (components/NavBadge.tsx, counts from lib/AdminStats.tsx): products needing restock, delivery applications
 * waiting, seller listings waiting for review or reported, vendor applications waiting for a decision, orders waiting
 * for a rider, GreenFarm's own orders to confirm or pack, and rider payments to check, each only for the duty that does
 * that work. While a link has a count it opens its page already filtered to those records.
 */
import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { ArrowUpRightIcon, XIcon, PanelLeftCloseIcon, PanelLeftOpenIcon } from "lucide-react";
import StoreIcon from "../../components/brand/StoreIcon";
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import toast, { errorMessage } from "../../components/toast/toast";
import { adminLanding, visibleAdminNavigation } from "./lib/navigation";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useAdminStats } from "./lib/AdminStats";
import NavBadge from "./components/NavBadge";
import ui from "../../components/admin/ui.module.css";
import styles from "./AdminLayout.module.css";

export default function AdminSidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { preferences, save } = useAdminPreferences();
  const { admin } = useAdminAuth();
  const [saving, setSaving] = useState(false);
  const toggleSidebar = async () => {
    setSaving(true);
    try { await save({ ...preferences, sidebar: preferences.sidebar === "expanded" ? "collapsed" : "expanded" }); }
    catch (error) { toast.error(errorMessage(error, "Unable to save sidebar preference")); }
    finally { setSaving(false); }
  };
  // Waiting work stays visible from every page.
  const { badges } = useAdminStats();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      {open && <button type="button" className={styles.scrim} aria-label="Close menu" onClick={onClose} />}
      <aside id="admin-sidebar" className={`${styles.sidebar} ${open ? styles.sidebarOpen : ""}`} aria-label="Admin">
        <div className={styles.brandRow}>
          <Link to={admin ? adminLanding(admin) : "/admin"} className={styles.brand} onClick={onClose} aria-label="GreenFarm management dashboard">
            <StoreIcon size={34} tile />
            <span>Green<strong>Farm</strong><span className={styles.brandLabel}>MANAGEMENT</span></span>
          </Link>
          <button type="button" className={`${ui.iconButton} ${styles.closeButton}`} onClick={onClose} aria-label="Close menu">
            <XIcon aria-hidden="true" />
          </button>
        </div>

        <nav className={styles.nav} aria-label="Admin sections">
          {visibleAdminNavigation(admin).map((section) => (
            <div key={section.title} className={styles.section}>
              <p className={styles.sectionTitle}>{section.title}</p>
              {section.items.map((item) => {
                const badge = item.badge && badges[item.badge];
                // NavLink marks the current page by its path alone, so the filter doesn't change which link is active.
                return (
                  <NavLink key={item.to} title={item.label} to={badge?.to ?? item.to} end={item.end} onClick={onClose} className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ""}`}>
                    <item.icon aria-hidden="true" />
                    <span className={styles.linkLabel}>{item.label}</span>
                    {badge && <NavBadge badge={badge} />}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        <div className={styles.sidebarFooter}>
          <button type="button" className={`${styles.storeLink} ${styles.collapseButton}`} onClick={toggleSidebar} disabled={saving} title={preferences.sidebar === "expanded" ? "Collapse sidebar" : "Expand sidebar"} aria-label={preferences.sidebar === "expanded" ? "Collapse sidebar" : "Expand sidebar"}>
            {preferences.sidebar === "expanded" ? <PanelLeftCloseIcon aria-hidden="true" /> : <PanelLeftOpenIcon aria-hidden="true" />}<span>Collapse sidebar</span>
          </button>
          <Link to="/" aria-label="View store" title="View store" className={styles.storeLink}><span>View store</span><ArrowUpRightIcon aria-hidden="true" /></Link>
        </div>
      </aside>
    </>
  );
}
