/**
 * Admin: Seller Applications (/admin/seller-applications). Seller onboarding redesign. Module: admin, seller review.
 * The queue of applications from the new onboarding (drafts are never listed): counts by status, search (business,
 * reference, applicant name or email), status tabs, sort (newest, oldest, business name) and pages of 20. Each row
 * opens the application (AdminSellerApplicationDetail.tsx), where an operator reviews and decides.
 * Applications made before the redesign, and approved sellers, stay on the Sellers page (AdminVendors.tsx).
 * State: the filters live in the address (?status=&q=&sort=&page=), so Back and shared links keep them.
 * Hooks: useResource (GET /api/admin/seller-applications), useSearchParams.
 * Uses ApplicationBadge from ./lib/sellerApplications.tsx (shared with the detail page).
 * Security: the server requires vendors:read to list; nothing here grants or checks access.
 * Phase 14: titled "Vendor Applications" to match the sidebar; the Sellers page is now "Vendors".
 */
import { Link, useSearchParams } from "react-router-dom";
import { BadgeCheckIcon, ClipboardCheckIcon, ClockIcon, EyeIcon, InboxIcon, PencilLineIcon, XCircleIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Pagination from "../../components/admin/Pagination";
import StatCard from "../../components/admin/StatCard";
import { SearchInput, Select, Tabs, Toolbar } from "../../components/admin/Filters";
import { useResource } from "../../hooks/useResource";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { adminLive, SELLER_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { adminSellerApplicationsApi, type AdminApplicationRow } from "../../frontApisRoute/adminSellerApplications";
import { businessTypes, labelOf } from "../../utils/sellerApplicationForm";
import { ApplicationBadge } from "./lib/sellerApplications";
import { date, number } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";

const PAGE_SIZE = 20;
type Tab = "all" | "pending" | "under_review" | "changes_requested" | "approved" | "rejected";
const EMPTY: Record<Tab, string> = {
  all: "No seller applications yet", pending: "No applications waiting for review", under_review: "No applications under review",
  changes_requested: "No applications waiting for the applicant's changes", approved: "No approved applications", rejected: "No rejected applications",
};

export default function AdminSellerApplications() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("status") ?? "all") as Tab;
  const q = params.get("q") ?? "";
  const sort = params.get("sort") ?? "newest";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const query = { status: tab, q, sort, page };
  const list = useResource(`seller-applications:${JSON.stringify(query)}`, () => adminSellerApplicationsApi.list(query));
  // Newly submitted applications, and reviews by other staff, show within seconds (drafts never do).
  const { admin: operator } = useAdminAuth();
  useLiveChanges(adminCan(operator, ...SELLER_DUTIES) ? adminLive(operator?._id) : null, "sellers", list.reload);
  const counts = list.data?.counts;

  const setFilter = (key: string, value: string) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== "page") next.delete("page");
    return next;
  }, { replace: key !== "page" });
  const link = (row: AdminApplicationRow) => `/admin/seller-applications/${encodeURIComponent(row._id)}`;

  const columns: Column<AdminApplicationRow>[] = [
    {
      key: "business", header: "Business", primary: true, render: (row) => (
        <div className={ui.productCell} style={{ minWidth: 220 }}>
          <span className={styles.avatar} aria-hidden="true">{(row.businessName || "?").charAt(0).toUpperCase()}</span>
          <div className={ui.cellStack}>
            <Link className={styles.linkCell} to={link(row)}>{row.businessName || "Unnamed business"}</Link>
            <span className={`${ui.cellSecondary} ${ui.mono}`}>{row.reference}</span>
          </div>
        </div>
      ),
    },
    { key: "applicant", header: "Applicant", render: (row) => <div className={ui.cellStack}><span>{row.applicantName}</span><span className={ui.cellSecondary}>{row.applicantEmail}</span></div> },
    { key: "type", header: "Type", render: (row) => <span>{row.businessType ? labelOf(businessTypes, row.businessType) : "—"}</span> },
    { key: "location", header: "Location", render: (row) => <span>{row.location || "—"}</span> },
    { key: "submitted", header: "Submitted", render: (row) => <span className={ui.num}>{row.submittedAt ? date(row.submittedAt) : "—"}</span> },
    { key: "status", header: "Status", render: (row) => <ApplicationBadge status={row.status} /> },
    {
      key: "actions", header: "", align: "right", render: (row) => {
        const waiting = row.status === "pending" || row.status === "under_review";
        return (
          <Link className={`${ui.button} ${waiting ? ui.primary : ui.ghost} ${ui.small}`} to={link(row)}>
            <EyeIcon aria-hidden="true" /> {waiting ? "Review" : "View"}
          </Link>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader title="Vendor Applications"
        description="Review businesses that applied through seller onboarding. Approving one creates its shop and gives the applicant their seller dashboard."
        count={counts ? `${number(counts.pending + counts.under_review)} waiting for a decision` : undefined} />

      <section className={ui.statGrid} aria-label="Applications by status">
        <StatCard label="All applications" value={counts ? number(counts.total) : "—"} icon={InboxIcon} to="/admin/seller-applications" />
        <StatCard label="Waiting for review" value={counts ? number(counts.pending) : "—"} icon={ClockIcon} tone={counts?.pending ? "warning" : "default"}
          to="/admin/seller-applications?status=pending" />
        <StatCard label="Under review" value={counts ? number(counts.under_review) : "—"} icon={ClipboardCheckIcon} to="/admin/seller-applications?status=under_review" />
        <StatCard label="Changes requested" value={counts ? number(counts.changes_requested) : "—"} icon={PencilLineIcon}
          to="/admin/seller-applications?status=changes_requested" />
        <StatCard label="Approved" value={counts ? number(counts.approved) : "—"} icon={BadgeCheckIcon} to="/admin/seller-applications?status=approved" />
        <StatCard label="Rejected" value={counts ? number(counts.rejected) : "—"} icon={XCircleIcon} to="/admin/seller-applications?status=rejected" />
      </section>

      <Panel flush>
        <Tabs<Tab> label="Application status" value={tab} onChange={(value) => setFilter("status", value === "all" ? "" : value)} tabs={[
          { value: "all", label: "All", count: counts?.total },
          { value: "pending", label: "Waiting", count: counts?.pending },
          { value: "under_review", label: "Under review", count: counts?.under_review },
          { value: "changes_requested", label: "Changes requested", count: counts?.changes_requested },
          { value: "approved", label: "Approved", count: counts?.approved },
          { value: "rejected", label: "Rejected", count: counts?.rejected },
        ]} />
        <Toolbar end={
          <>
            {q && <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setFilter("q", "")}>Clear search</button>}
            <Select label="Sort applications" value={sort} onChange={(value) => setFilter("sort", value === "newest" ? "" : value)} options={[
              { value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }, { value: "name", label: "Business name" },
            ]} />
          </>
        }>
          <SearchInput label="Search seller applications" placeholder="Business, reference, name or email" value={q} onChange={(value) => setFilter("q", value)} />
        </Toolbar>
        <DataTable label="Seller applications" columns={columns} rows={list.data?.applications ?? null} rowKey={(row) => row._id}
          loading={list.loading} error={list.error} onRetry={list.reload}
          empty={q ? { icon: ClipboardCheckIcon, title: "No applications match", text: "Try a business name, a reference such as GFS-2026-…, or an email." }
            : { icon: ClipboardCheckIcon, title: EMPTY[tab] ?? EMPTY.all, text: tab === "all" ? "Applications submitted at /sell/apply appear here." : undefined }} />
        {list.data && <Pagination page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} pageSize={PAGE_SIZE} noun="applications"
          onChange={(next) => setFilter("page", String(next))} />}
      </Panel>
    </>
  );
}
