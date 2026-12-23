/**
 * AdminLayout: the platform administration shell (dashboard layout): sidebar, header and the page area for every
 * /admin page. Module: pages/admin; mounted by AdminRoute. Provides the operator's preferences
 * (AdminPreferencesProvider) and the sidebar counts (AdminStatsProvider).
 * While the admin session or the preferences are being checked, only the content area waits; the page itself only
 * mounts once the operator is known, so a change of administrator always starts every page afresh.
 * A page that is another duty's work isn't opened at all (adminMayOpen); the server refuses its data as well.
 */
import { AdminPreferencesProvider, useAdminPreferences } from "../../context/AdminPreferencesContext";
import { Suspense, useCallback, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { LockIcon } from "lucide-react";
import AdminNavbar from "./AdminNavbar";
import AdminSidebar from "./AdminSidebar";
import PasswordPrompt from "../../components/admin/PasswordPrompt";
import { EmptyState, LoadingState } from "../../components/admin/States";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { AdminStatsProvider } from "./lib/AdminStats";
import { adminMayOpen } from "./lib/navigation";
import ui from "../../components/admin/ui.module.css";
import styles from "./AdminLayout.module.css";

export default function AdminLayout() {
  return <AdminPreferencesProvider><AdminWorkspace /></AdminPreferencesProvider>;
}

function AdminWorkspace() {
  const { preferences, loading: preferencesLoading } = useAdminPreferences();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  // On a refresh the session is checked first; the sidebar and header stay, only the content area waits.
  const { admin, loading } = useAdminAuth();
  const { pathname } = useLocation();

  return (
    <AdminStatsProvider>
      <div className={`${styles.shell} ${styles.greenSidebar} ${preferences.sidebar === "collapsed" ? styles.collapsed : ""}`}>
        <AdminSidebar open={menuOpen} onClose={closeMenu} />
        <div className={styles.main}>
          <AdminNavbar menuOpen={menuOpen} onOpenMenu={() => setMenuOpen(true)} />
          <main className={styles.content}>
            {loading || preferencesLoading ? <div className={styles.contentLoading}><LoadingState label={loading ? "Checking your admin session" : "Loading your workspace preferences"} /></div> : !adminMayOpen(admin, pathname)
              ? <EmptyState icon={LockIcon} title="This isn't part of your work" text="Someone else looks after this page. If you need it, ask the Super Admin."
                  action={<Link to="/admin" className={`${ui.button} ${ui.primary} ${ui.small}`}>Go to your dashboard</Link>} />
              : <Suspense fallback={<div className={styles.contentLoading}><LoadingState label="Loading" /></div>}><Outlet /></Suspense>}
          </main>
        </div>
        <PasswordPrompt />
      </div>
    </AdminStatsProvider>
  );
}
