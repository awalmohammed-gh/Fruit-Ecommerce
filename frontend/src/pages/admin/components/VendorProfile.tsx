/**
 * One seller's profile panel for the admin (Phase 14: the Profile tab of /admin/vendors/:vendorId, moved here from
 * AdminVendors.tsx unchanged in behaviour): business details and private contact details, verification documents
 * (five-minute viewing links, vendors:manage only, every opening recorded), the status decisions (approve, reject,
 * suspend, reinstate, reopen; a rejection or suspension needs a reason, and a suspension asks what happens to the
 * orders still at the shop), the trusted-seller switch and the pre-orders switch (each needs a reason).
 * The backend enforces vendors:manage for every change, records it in the seller's activity log and emails the
 * seller; these checks only hide controls. Not reusable outside the admin seller page.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import Panel from '../../../components/admin/Panel';
import { errorMessage } from '../../../components/toast/toast';
import { confirmUnscanned, sellerStatusLabel, vendorReviewApi, type DocumentCheck, type SellerReview, type SellerReviewDocument, type SellerStatus, type SuspendedOrders } from '../../../frontApisRoute/vendors';
import { adminPreorders, type PreordersSuspended } from '../../../frontApisRoute/preorders';
import { fileSize } from '../../../utils/sellerApplicationForm';
import type { useResource } from '../../../hooks/useResource';
import { useAdminAuth } from '../../../context/AdminAuthContext';
import { adminCan } from '../../../frontApisRoute/auth';
import ui from '../../../components/admin/ui.module.css';

export type VendorDetailResource = ReturnType<typeof useResource<SellerReview>>;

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
      ? 'New listings and content edits from this seller go live without review, except a change that would lower GreenFarm\'s percentage. GreenFarm can still remove any listing.'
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

/**
 * Pre-orders switch: stops a seller's new pre-orders, or allows them again. Those already placed go on either way.
 * Props: vendorId, suspended (why and since when, or nothing), onChanged(next) to update the parent. State: reason, busy,
 * error, message. Calls adminPreorders.suspend; the server checks vendors:manage, logs it and tells the seller why.
 */
function SellerPreorderSwitch({ vendorId, suspended, onChanged }: { vendorId: string; suspended: PreordersSuspended | null | undefined; onChanged: (suspended: PreordersSuspended | null) => void }) {
  const { admin } = useAdminAuth();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function change() {
    if (busy) return;
    if (!reason.trim()) { setError('Give a reason for this change. The seller is told.'); return; }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const answer = await adminPreorders.suspend(vendorId, !suspended, reason.trim());
      setReason('');
      setMessage(`${answer.message}.`);
      onChanged(answer.preordersSuspended);
    } catch (failure) {
      setError(errorMessage(failure, 'Unable to change this'));
    } finally {
      setBusy(false);
    }
  }
  return <section className="space-y-3 border-t border-current/10 pt-4" aria-labelledby="seller-preorders-heading">
    <h3 id="seller-preorders-heading" className="font-semibold">Pre-orders: {suspended ? 'New ones stopped' : 'Allowed'}</h3>
    <p>{suspended
      ? `Stopped ${dateTime(suspended.at)}: ${suspended.reason}`
      : 'If this seller keeps letting customers down, you can stop their new pre-orders. Everything else they sell stays open.'} {adminCan(admin, 'orders:read', 'orders:write') && <Link to={`/admin/preorders?vendor=${vendorId}`} className="underline">See their pre-orders</Link>}</p>
    <label className="block space-y-1">
      <span>Reason (required, shown to the seller)</span>
      <textarea value={reason} onChange={event => setReason(event.target.value)} rows={2} maxLength={500} className="block w-full rounded-lg border border-current/20 bg-transparent p-2" />
    </label>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <button type="button" disabled={busy} className={`${ui.button} ${suspended ? ui.primary : ui.ghost}`} onClick={() => void change()}>
      {suspended ? 'Allow pre-orders again' : 'Stop new pre-orders'}
    </button>
  </section>;
}

const documentLabels: Record<SellerReviewDocument['kind'], string> = {
  'ghana-card': 'Ghana Card',
  'business-certificate': 'Business registration certificate',
  'id-front': 'ID (front)',
  'id-back': 'ID (back)',
  other: 'Other supporting document',
};
const dateTime = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/**
 * The application's verification documents (Seller Center Phase C). Props: vendorId, documents (kind and file
 * details), canOpen (vendors:manage). State: per-kind links with their expiry, the kind being fetched, an error.
 * "Get viewing link" calls vendorReviewApi.documentLink; the link then opens in a new tab and stops working after
 * five minutes. Empty state: documents are optional. Not reusable outside the review panel.
 */
function ApplicationDocuments({ vendorId, documents, canOpen }: { vendorId: string; documents: SellerReviewDocument[]; canOpen: boolean }) {
  const [links, setLinks] = useState<Partial<Record<SellerReviewDocument['kind'], { url: string; expiresAt: string }>>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function getLink(kind: SellerReviewDocument['kind'], check?: DocumentCheck) {
    if (busy) return;
    const acceptUnscanned = check === 'pending';
    if (acceptUnscanned && !confirmUnscanned()) return;
    setBusy(kind);
    setError('');
    try {
      const link = await vendorReviewApi.documentLink(vendorId, kind, acceptUnscanned);
      setLinks(current => ({ ...current, [kind]: link }));
    } catch (failure) {
      setError(errorMessage(failure, 'Unable to open this document'));
    } finally {
      setBusy('');
    }
  }
  return <section className="space-y-2 border-t border-current/10 pt-4" aria-labelledby="application-documents-heading">
    <h3 id="application-documents-heading" className="font-semibold">Verification documents</h3>
    {documents.length ? <ul className="space-y-2">{documents.map(document => {
      const link = links[document.kind];
      return <li key={document.kind} className="flex flex-wrap items-center justify-between gap-2">
        <span><strong>{documentLabels[document.kind]}</strong>: {document.name || 'Unnamed file'} ({document.format.toUpperCase()}, {fileSize(document.bytes)}), uploaded {dateTime(document.uploadedAt)}
          {document.check === 'pending' && <span className="block text-sm opacity-75">Not scanned for malware yet. Opening it asks you to confirm.</span>}
          {document.check === 'rejected' && <span className="block text-sm opacity-75">Failed the security scan and was removed. Ask the seller to upload it again.</span>}</span>
        {canOpen && document.check !== 'rejected' && (link
          ? <span><a className="underline" href={link.url} target="_blank" rel="noopener noreferrer">Open {documentLabels[document.kind]}</a> <span className="opacity-75">(link works until {new Date(link.expiresAt).toLocaleTimeString(undefined, { timeStyle: 'short' })})</span></span>
          : <button type="button" className={`${ui.button} ${ui.ghost}`} disabled={Boolean(busy)} onClick={() => void getLink(document.kind, document.check)}>
            {busy === document.kind ? 'Getting link…' : 'Get viewing link'}
          </button>)}
      </li>;
    })}</ul> : <p>No documents were added. They are optional.</p>}
    {canOpen && documents.length > 0 && <p className="text-sm opacity-75">Documents are private. Each link works for five minutes, and every opening is recorded in the seller's activity.</p>}
    {!canOpen && documents.length > 0 && <p className="text-sm opacity-75">Only operators who manage sellers can open documents.</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;

/**
 * Before a suspension: how many orders are still at the shop, and the choice of what happens to them (only asked
 * when there are some). Orders already out for delivery, or paid, carry on either way.
 * Props: open (the detail's openOrders counts), choice, onChoice. Not reusable outside the seller profile.
 */
function SuspensionOrders({ open, choice, onChoice }: { open: SellerReview['openOrders']; choice: SuspendedOrders | ''; onChoice: (next: SuspendedOrders) => void }) {
  const atSeller = open?.atSeller ?? 0;
  const later = (open?.open ?? 0) - atSeller;
  const onTheWay = later > 0 ? ` ${count(later, 'order')} already out for delivery ${later === 1 ? 'carries' : 'carry'} on.` : '';
  if (!atSeller) return <p>Suspension stops new orders and listing changes. This seller has no orders waiting at their shop.{onTheWay}</p>;
  return <fieldset className="space-y-2 rounded-lg border border-current/20 p-3">
    <legend className="px-1 font-semibold">If you suspend: {count(atSeller, 'open order')} still at their shop</legend>
    <p>The seller can't prepare or hand over orders once suspended.{onTheWay}</p>
    <label className="flex items-start gap-2">
      <input type="radio" name="suspension-orders" className="mt-1" checked={choice === 'cancel'} onChange={() => onChoice('cancel')} />
      <span>Cancel {atSeller === 1 ? 'it' : 'them'}. Each customer is told the seller can't fulfil orders right now, and the stock goes back on sale. A paid order stays open for a refund.</span>
    </label>
    <label className="flex items-start gap-2">
      <input type="radio" name="suspension-orders" className="mt-1" checked={choice === 'keep'} onChange={() => onChoice('keep')} />
      <span>Keep {atSeller === 1 ? 'it' : 'them'}. GreenFarm staff finish {atSeller === 1 ? 'it' : 'them'} from the Orders tab.</span>
    </label>
  </fieldset>;
}

/**
 * The seller's business details, verification documents and the decisions an operator with vendors:manage can take
 * (approve, reject, suspend, reinstate, reopen; trusted seller). Props: id, detail (the page's loaded
 * vendorReviewApi.detail resource, so the private details are fetched and recorded once), onChanged.
 */
export default function VendorProfile({ id, detail, onChanged }: { id: string; detail: VendorDetailResource; onChanged: () => void }) {
  const { admin } = useAdminAuth();
  const canManage = adminCan(admin, 'vendors:manage');
  const [reason, setReason] = useState('');
  const [orders, setOrders] = useState<SuspendedOrders | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function decide(status: SellerStatus) {
    if (busy) return;
    if (status === 'rejected' && !reason.trim()) { setError('Add a reason to show the applicant.'); return; }
    const suspending = status === 'suspended';
    if (suspending && !reason.trim()) { setError('Add a reason for the suspension. The seller sees it.'); return; }
    if (suspending && (detail.data?.openOrders?.atSeller ?? 0) > 0 && !orders) { setError('Choose what happens to the open orders first.'); return; }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { vendor, openOrders } = await vendorReviewApi.review(id, status, reason.trim(), suspending && orders ? orders : undefined);
      detail.update(current => ({ ...current, vendor }));
      setReason('');
      setOrders('');
      setMessage(openOrders ? ['Seller suspended.', openOrders.cancelled ? `${count(openOrders.cancelled, 'order')} cancelled and the customers told.` : '',
        openOrders.open ? `${count(openOrders.open, 'order')} still open: finish them on the Orders tab.` : ''].filter(Boolean).join(' ') : 'Seller status updated.');
      onChanged();
    } catch (failure) {
      setError(errorMessage(failure, 'Unable to update this seller'));
      // An order may have come in since the page loaded: fresh counts show the choice the server asks for.
      if (suspending) detail.reload();
    } finally {
      setBusy(false);
    }
  }
  const vendor = detail.data?.vendor;
  const contact = detail.data?.administration;
  return <Panel>
    <div className="space-y-4">
      <h2 className="text-xl font-semibold">Business details</h2>
      {detail.loading ? <p role="status">Loading the seller…</p> : detail.error ? (
        <><p role="alert">{detail.error}</p><button type="button" onClick={detail.reload} className="underline">Try again</button></>
      ) : vendor && <>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="font-semibold">Business</dt><dd className="flex items-center gap-2">
            {vendor.logo && <img src={vendor.logo} alt="" className="h-10 w-10 rounded-lg object-cover" />}{vendor.name}</dd></div>
          <div><dt className="font-semibold">Status</dt><dd>{sellerStatusLabel[vendor.status]}</dd></div>
          <div><dt className="font-semibold">Shop address</dt><dd>/vendors/{vendor.slug}</dd></div>
          <div><dt className="font-semibold">Trusted seller</dt><dd>{vendor.trustedSeller ? "Yes, listings skip review unless they lower GreenFarm's percentage" : 'No'}</dd></div>
          <div><dt className="font-semibold">Category</dt><dd>{vendor.businessCategory || '—'}</dd></div>
          <div><dt className="font-semibold">Public location</dt><dd>{vendor.location || '—'}</dd></div>
          {vendor.description && <div className="sm:col-span-2"><dt className="font-semibold">About the business</dt><dd className="whitespace-pre-line">{vendor.description}</dd></div>}
          <div><dt className="font-semibold">Contact email</dt><dd>{contact?.email || '—'}</dd></div>
          <div><dt className="font-semibold">Business phone</dt><dd>{contact?.phone || '—'}</dd></div>
          <div><dt className="font-semibold">WhatsApp</dt><dd>{contact?.whatsapp || '—'}</dd></div>
          <div><dt className="font-semibold">Registration number</dt><dd>{contact?.registrationNumber ? `${contact.registrationNumber} ${contact.registrationCountry ?? ''}` : '—'}</dd></div>
          <div><dt className="font-semibold">Region and city</dt><dd>{contact?.region ? `${contact.city || '—'}, ${contact.region}` : '—'}</dd></div>
          <div><dt className="font-semibold">Business address (private)</dt><dd>{contact?.address || '—'}{contact?.digitalAddress ? ` · ${contact.digitalAddress}` : ''}</dd></div>
          {contact?.pickupNotes && <div className="sm:col-span-2"><dt className="font-semibold">Pickup directions</dt><dd>{contact.pickupNotes}</dd></div>}
          <div><dt className="font-semibold">Seller terms</dt><dd>{contact?.termsAcceptedAt ? `Accepted ${dateTime(contact.termsAcceptedAt)} (version ${contact.termsVersion ?? '—'})` : 'Not recorded (applied before the terms page)'}</dd></div>
          {vendor.reviewReason && <div><dt className="font-semibold">Previous review note</dt><dd>{vendor.reviewReason}</dd></div>}
        </dl>
        <ApplicationDocuments vendorId={vendor._id} documents={contact?.documents ?? []} canOpen={canManage} />
        {canManage && <>{vendor.status === 'approved' && <SuspensionOrders open={detail.data?.openOrders} choice={orders} onChoice={setOrders} />}
        <label className="block space-y-1">
          <span>Note for the seller {vendor.status === 'pending' ? '(required for rejection)' : vendor.status === 'approved' ? '(required for suspension)' : '(optional)'}. It is included in the email and notification they receive.</span>
          <textarea value={reason} onChange={event => setReason(event.target.value)} rows={3} maxLength={500} className="block w-full rounded-lg border border-current/20 bg-transparent p-2" />
        </label>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <div className="flex flex-wrap gap-3">{actions[vendor.status].map(action => (
          <button key={action.status} type="button" disabled={busy} className={`${ui.button} ${action.status === 'approved' ? ui.primary : ui.ghost}`}
            onClick={() => void decide(action.status)}>{action.label}</button>
        ))}</div>
        {vendor.status === 'approved' && <TrustSeller vendorId={vendor._id} trusted={vendor.trustedSeller === true}
          onChanged={trustedSeller => detail.update(current => ({ ...current, vendor: { ...current.vendor, trustedSeller } }))} />}
        {vendor.status === 'approved' && <SellerPreorderSwitch vendorId={vendor._id} suspended={vendor.preordersSuspended}
          onChanged={preordersSuspended => detail.update(current => ({ ...current, vendor: { ...current.vendor, preordersSuspended } }))} />}</>}
      </>}
    </div>
  </Panel>;
}
