/**
 * CustomerAccountLayout: the customer account area (feature: customer account): a side menu (components/settings/
 * accountLinks.ts, and Sign out) beside the page, which opens through an Outlet with AccountOutlet. Phones have no side
 * menu: the Account page (pages/AccountHome.tsx) lists the same pages, and each of them has a link back to it on top.
 * Module: layout; mounted inside CustomerRoute.
 * Leaving a settings section with unsaved changes asks first (PortalDialog). AccountDashboard is keyed by the user's
 * ID, so another account never sees this one's unsaved form.
 */
import { Suspense, useCallback, useEffect, useState } from 'react';
import { Link, matchPath, NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { ChevronLeftIcon, LogOutIcon } from 'lucide-react';
import { useCustomerAuth } from '../context/CustomerAuthContext';
import type { AuthUser } from '../frontApisRoute/auth';
import type { FormState } from '../hooks/useSettingsForm';
import PortalDialog from '../components/Delivery/PortalDialog';
import Loading from '../components/card/Loading';
import toast, { errorMessage } from '../components/toast/toast';
import UserAvatar from '../components/navbar/UserAvatar';
import type { Selling } from '../components/navbar/useSellerLink';
import { sidebarLinks } from '../components/settings/accountLinks';
import s from '../components/settings/settings.module.css';

/** What every account page gets: the user; onState and revision for the settings forms; the rest for the Account page. */
export type AccountOutlet = { user: AuthUser; onState: FormState; revision: number; selling: Selling; signOut: () => Promise<void>; signingOut: boolean };

function AccountDashboard({ user }: { user: AuthUser }) {
  const selling = useOutletContext<Selling>();
  const { logout } = useCustomerAuth();
  const { key, pathname } = useLocation();
  const navigate = useNavigate();
  const [form, setForm] = useState({ key, dirty: false, busy: false });
  const [pending, setPending] = useState<{ key: string; action: 'logout' | { path: string } } | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [revision, setRevision] = useState(0);
  const dirty = form.key === key && form.dirty;
  const busy = form.key === key && form.busy;
  // An order's own page already has a link back to the orders.
  const inList = sidebarLinks.some(({ to }) => matchPath(to, pathname));
  const onState = useCallback<FormState>((dirty, busy) => setForm({ key, dirty, busy }), [key]);

  useEffect(() => {
    if (!dirty && !busy) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const anchor = event.target.closest('a');
      if (!anchor || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return;
      const url = new URL(anchor.href);
      if (url.origin !== location.origin || url.href === location.href) return;
      event.preventDefault();
      event.stopPropagation();
      if (busy) toast.info('Please wait for your changes to finish saving.');
      else setPending({ key, action: { path: `${url.pathname}${url.search}${url.hash}` } });
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', click, true);
    };
  }, [dirty, busy, key]);

  async function signOut() {
    setSigningOut(true);
    try { await logout(); }
    catch (failure) { toast.error(errorMessage(failure, 'Unable to sign out.')); }
    finally { setSigningOut(false); }
  }

  return <div className={s.page}>
    <div className={s.layout}>
      <aside className={s.sidebar}>
        <div className={s.identity}>
          <UserAvatar name={user.fullName} avatar={user.avatar} className="size-10 shrink-0" />
          <div><strong>{user.fullName}</strong><span>My account</span></div>
        </div>
        <nav className={s.nav} aria-label="My account">
          {sidebarLinks.map(({ to, label, icon: Icon }) => <NavLink key={to} end={to !== '/my-orders'} to={to}
            className={to === '/my-orders' ? s.navDivider : undefined}>
            <Icon size={18} aria-hidden="true" />{label}
          </NavLink>)}
          <button type="button" className={s.navDivider} disabled={busy || signingOut}
            onClick={() => { if (dirty) setPending({ key, action: 'logout' }); else void signOut(); }}>
            <LogOutIcon size={18} aria-hidden="true" />{signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </nav>
      </aside>
      <div className={s.content}>
        {inList && <Link to="/account" className={s.back}><ChevronLeftIcon size={20} aria-hidden="true" />Account</Link>}
        <Suspense fallback={<Loading label="Loading your account page" />}>
          <Outlet context={{ user, onState, revision, selling, signOut, signingOut } satisfies AccountOutlet} />
        </Suspense>
      </div>
    </div>
    {pending?.key === key && <PortalDialog title="Discard unsaved changes?"
      description="Your unsaved details or selected photo will be discarded." confirmLabel="Discard changes" busy={false}
      onClose={() => setPending(null)} onConfirm={() => {
        setPending(null);
        if (pending.action === 'logout') {
          setForm({ key, dirty: false, busy: false });
          setRevision((value) => value + 1);
          void signOut();
        } else navigate(pending.action.path);
      }} />}
  </div>;
}

export default function CustomerAccountLayout() {
  const { user } = useCustomerAuth();
  return user ? <AccountDashboard key={user._id} user={user} /> : null;
}
