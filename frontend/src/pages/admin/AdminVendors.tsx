/**
 * Admin "Vendors" page (/admin/vendors): the businesses selling on GreenFarm, filtered by status, newest first.
 * Each row opens the seller's own page (/admin/vendors/:vendorId, AdminVendorDetail.tsx).
 *
 * History: Phase 10 added the trusted-seller switch and Seller Center Phase C the full application details and private
 * verification documents; both now live in components/VendorProfile.tsx, the Profile tab of the seller's page.
 * Seller onboarding redesign: new applications are reviewed on Vendor Applications (AdminSellerApplications.tsx);
 * applications made before the redesign still appear here as pending sellers.
 * Phase 14: renamed "Vendors"; it opens on approved sellers (pending ones are mostly on Vendor Applications), and the
 * old ?review=<id> address opens that seller's page.
 *
 * Hooks: useSearchParams (status filter and paging cursor), useResource (vendorReviewApi.list). Loading, error and
 * empty states. Security: display only; the server checks vendors:read or vendors:manage.
 */
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ChevronRightIcon } from 'lucide-react';
import PageHeader from '../../components/admin/PageHeader';
import Panel from '../../components/admin/Panel';
import Badge from '../../components/admin/Badge';
import { sellerStatusLabel, vendorReviewApi, type SellerStatus } from '../../frontApisRoute/vendors';
import { useResource } from '../../hooks/useResource';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { adminCan } from '../../frontApisRoute/auth';
import { adminLive, SELLER_DUTIES, useLiveChanges } from '../../hooks/useLiveChanges';
import { SELLER_TONE } from './lib/sellerStatus';
import ui from '../../components/admin/ui.module.css';

const filters: (SellerStatus | 'all')[] = ['approved', 'suspended', 'pending', 'rejected', 'all'];

export default function AdminVendors() {
  const [params, setParams] = useSearchParams();
  const status = filters.find(filter => filter === params.get('status')) ?? 'approved';
  const before = params.get('before') || undefined;
  const reviewing = params.get('review');
  const queue = useResource(reviewing ? null : `vendor-queue:${status}:${before ?? ''}`, () => vendorReviewApi.list(status, before));
  // Businesses approved, suspended or changed by other staff show within seconds.
  const { admin } = useAdminAuth();
  useLiveChanges(adminCan(admin, ...SELLER_DUTIES) ? adminLive(admin?._id) : null, 'sellers', queue.reload);
  // The old review panel address opens the seller's page.
  if (reviewing) return <Navigate to={`/admin/vendors/${encodeURIComponent(reviewing)}`} replace />;
  function updateParam(key: string, value?: string) {
    setParams(current => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value); else next.delete(key);
      if (key === 'status') next.delete('before');
      return next;
    });
  }
  return <>
    <PageHeader title="Vendors" description="Businesses selling on GreenFarm. Open one to see its profile, products, orders, performance and activity. New applications are on Vendor Applications." />
    <div className="space-y-4">
      <Panel>
        <div className="space-y-3">
          <label className="flex flex-wrap items-center gap-3">Status
            <select className={ui.input} value={status} onChange={event => updateParam('status', event.target.value)}>
              {filters.map(filter => <option key={filter} value={filter}>{filter === 'all' ? 'All sellers' : sellerStatusLabel[filter]}</option>)}
            </select>
          </label>
          {queue.loading ? <p role="status">Loading sellers…</p> : queue.error ? (
            <><p role="alert">{queue.error}</p><button type="button" className="underline" onClick={queue.reload}>Try again</button></>
          ) : queue.data?.vendors.length ? <ul className="space-y-2">{queue.data.vendors.map(row => (
            <li key={row._id} className="flex flex-wrap items-center justify-between gap-2 border-b border-current/10 py-2">
              <div><strong>{row.name}</strong><p className="flex flex-wrap items-center gap-2">{row.location || 'Location unavailable'} <Badge tone={SELLER_TONE[row.status]}>{sellerStatusLabel[row.status]}</Badge></p></div>
              <Link to={`/admin/vendors/${row._id}`} className={`${ui.button} ${ui.ghost}`}>Open {row.name}<ChevronRightIcon aria-hidden="true" /></Link>
            </li>
          ))}</ul> : <p>No sellers with this status.</p>}
          <div className="flex gap-4">
            {before && <button type="button" className="underline" onClick={() => updateParam('before')}>First page</button>}
            {!queue.loading && !queue.error && queue.data?.nextCursor && <button type="button" className="underline" onClick={() => updateParam('before', queue.data!.nextCursor!)}>Next page</button>}
          </div>
        </div>
      </Panel>
    </div>
  </>;
}
