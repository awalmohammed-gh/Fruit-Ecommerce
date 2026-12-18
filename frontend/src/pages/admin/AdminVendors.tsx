/**
 * Platform review queue for seller applications. Uses the existing admin layout, resource hook and components.
 * Phase 10 adds the trusted-seller switch to an approved seller's details: a trusted seller's new listings and
 * content edits go live without review. The switch needs a reason; the backend enforces vendors:manage, stores the
 * reason in the seller's activity log and never trusts GreenFarm's own store id from this page.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '../../components/admin/PageHeader';
import Panel from '../../components/admin/Panel';
import { errorMessage } from '../../components/toast/toast';
import { sellerStatusLabel, vendorReviewApi, type SellerStatus } from '../../frontApisRoute/vendors';
import { useResource } from '../../hooks/useResource';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { adminCan } from '../../frontApisRoute/auth';
import ui from '../../components/admin/ui.module.css';

const filters: (SellerStatus | 'all')[] = ['pending', 'approved', 'rejected', 'suspended', 'all'];
const actions: Record<SellerStatus, { status: SellerStatus; label: string }[]> = {
  pending: [{ status: 'approved', label: 'Approve' }, { status: 'rejected', label: 'Reject' }],
  approved: [{ status: 'suspended', label: 'Suspend' }],
  suspended: [{ status: 'approved', label: 'Reinstate' }],
  rejected: [{ status: 'pending', label: 'Reopen application' }],
};

/**
 * Trusted-seller switch (Phase 10). Props: vendorId, trusted (current value), onChanged(next) to update the parent.
 * State: reason, busy, error, message. Calls vendorReviewApi.trust. Not reusable outside the vendor review panel.
 */
function TrustSeller({ vendorId, trusted, onChanged }: { vendorId: string; trusted: boolean; onChanged: (trusted: boolean) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function change() {
    if (busy) return;
    if (!reason.trim()) { setError('Give a reason for this change. The seller sees it in their activity.'); return; }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { vendor } = await vendorReviewApi.trust(vendorId, !trusted, reason.trim());
      setReason('');
      setMessage(vendor.trustedSeller ? 'This seller is now trusted.' : 'This seller\'s listings are reviewed again.');
      onChanged(vendor.trustedSeller);
    } catch (failure) {
      setError(errorMessage(failure, 'Unable to change trusted status'));
    } finally {
      setBusy(false);
    }
  }
  return <section className="space-y-3 border-t border-current/10 pt-4" aria-labelledby="trusted-seller-heading">
    <h3 id="trusted-seller-heading" className="font-semibold">Trusted seller: {trusted ? 'Yes' : 'No'}</h3>
    <p>{trusted
      ? 'New listings and content edits from this seller go live without review. GreenFarm can still remove any listing.'
      : 'GreenFarm reviews this seller\'s new listings and content edits before they go live. Price and stock changes never need review.'}</p>
    <label className="block space-y-1">
      <span>Reason (required, shown to the seller)</span>
      <textarea value={reason} onChange={event => setReason(event.target.value)} rows={2} maxLength={500} className="block w-full rounded-lg border border-current/20 bg-transparent p-2" />
    </label>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <button type="button" disabled={busy} className={`${ui.button} ${trusted ? ui.ghost : ui.primary}`} onClick={() => void change()}>
      {trusted ? 'Stop trusting this seller' : 'Mark as trusted seller'}
    </button>
  </section>;
}

function Review({ id, onChanged, onClose }: { id: string; onChanged: () => void; onClose: () => void }) {
  const { admin } = useAdminAuth();
  const canManage = adminCan(admin, 'vendors:manage');
  const detail = useResource(`vendor-review:${id}`, () => vendorReviewApi.detail(id));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function decide(status: SellerStatus) {
    if (busy) return;
    if (status === 'rejected' && !reason.trim()) { setError('Add a reason to show the applicant.'); return; }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { vendor } = await vendorReviewApi.review(id, status, reason.trim());
      detail.update(current => ({ ...current, vendor }));
      setReason('');
      setMessage('Application status updated.');
      onChanged();
    } catch (failure) {
      setError(errorMessage(failure, 'Unable to update the application'));
    } finally {
      setBusy(false);
    }
  }
  const vendor = detail.data?.vendor;
  const contact = detail.data?.administration;
  return <Panel>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Application details</h2>
        <button className={`${ui.button} ${ui.ghost}`} type="button" onClick={onClose}>Close details</button></div>
      {detail.loading ? <p role="status">Loading application…</p> : detail.error ? (
        <><p role="alert">{detail.error}</p><button type="button" onClick={detail.reload} className="underline">Try again</button></>
      ) : vendor && <>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="font-semibold">Business</dt><dd>{vendor.name}</dd></div>
          <div><dt className="font-semibold">Status</dt><dd>{sellerStatusLabel[vendor.status]}</dd></div>
          <div><dt className="font-semibold">Trusted seller</dt><dd>{vendor.trustedSeller ? 'Yes, listings skip review' : 'No'}</dd></div>
          <div><dt className="font-semibold">Location</dt><dd>{vendor.location || '—'}</dd></div>
          <div><dt className="font-semibold">Category</dt><dd>{vendor.businessCategory || '—'}</dd></div>
          <div><dt className="font-semibold">Contact email</dt><dd>{contact?.email || '—'}</dd></div>
          <div><dt className="font-semibold">Contact phone</dt><dd>{contact?.phone || '—'}</dd></div>
          {contact?.registrationNumber && <div><dt className="font-semibold">Registration</dt><dd>{contact.registrationNumber} {contact.registrationCountry}</dd></div>}
          {vendor.reviewReason && <div><dt className="font-semibold">Previous review note</dt><dd>{vendor.reviewReason}</dd></div>}
        </dl>
        {canManage && <>{vendor.status === 'approved' && <p>Suspension stops new orders and listing changes. Use Orders and Delivery Assignments to handle work already in progress.</p>}
        <label className="block space-y-1">
          <span>Note for the seller {vendor.status === 'pending' ? '(required for rejection)' : '(optional)'}</span>
          <textarea value={reason} onChange={event => setReason(event.target.value)} rows={3} maxLength={500} className="block w-full rounded-lg border border-current/20 bg-transparent p-2" />
        </label>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <div className="flex flex-wrap gap-3">{actions[vendor.status].map(action => (
          <button key={action.status} type="button" disabled={busy} className={`${ui.button} ${action.status === 'approved' ? ui.primary : ui.ghost}`}
            onClick={() => void decide(action.status)}>{action.label}</button>
        ))}</div>
        {vendor.status === 'approved' && <TrustSeller vendorId={vendor._id} trusted={vendor.trustedSeller === true}
          onChanged={trustedSeller => detail.update(current => ({ ...current, vendor: { ...current.vendor, trustedSeller } }))} />}</>}
      </>}
    </div>
  </Panel>;
}

export default function AdminVendors() {
  const [params, setParams] = useSearchParams();
  const status = filters.find(filter => filter === params.get('status')) ?? 'pending';
  const id = params.get('review');
  const before = params.get('before') || undefined;
  const queue = useResource(`vendor-queue:${status}:${before ?? ''}`, () => vendorReviewApi.list(status, before));
  function updateParam(key: string, value?: string) {
    setParams(current => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value); else next.delete(key);
      if (key === 'status') next.delete('before');
      return next;
    });
  }
  return <>
    <PageHeader title="Seller applications" description="Review businesses applying to sell on GreenFarm." />
    <div className="space-y-4">
      <Panel>
        <div className="space-y-3">
          <label className="flex flex-wrap items-center gap-3">Application status
            <select className={ui.input} value={status} onChange={event => updateParam('status', event.target.value)}>
              {filters.map(filter => <option key={filter} value={filter}>{filter === 'all' ? 'All applications' : sellerStatusLabel[filter]}</option>)}
            </select>
          </label>
          {queue.loading ? <p role="status">Loading applications…</p> : queue.error ? (
            <><p role="alert">{queue.error}</p><button type="button" className="underline" onClick={queue.reload}>Try again</button></>
          ) : queue.data?.vendors.length ? <ul className="space-y-2">{queue.data.vendors.map(row => (
            <li key={row._id} className="flex flex-wrap items-center justify-between gap-2 border-b border-current/10 py-2">
              <div><strong>{row.name}</strong><p>{row.location || 'Location unavailable'} · {sellerStatusLabel[row.status]}</p></div>
              <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => updateParam('review', row._id)}>Review {row.name}</button>
            </li>
          ))}</ul> : <p>No applications on this page.</p>}
          <div className="flex gap-4">
            {before && <button type="button" className="underline" onClick={() => updateParam('before')}>First page</button>}
            {!queue.loading && !queue.error && queue.data?.nextCursor && <button type="button" className="underline" onClick={() => updateParam('before', queue.data!.nextCursor!)}>Next page</button>}
          </div>
        </div>
      </Panel>
      {id && <Review key={id} id={id} onChanged={queue.reload} onClose={() => updateParam('review')} />}
    </div>
  </>;
}
