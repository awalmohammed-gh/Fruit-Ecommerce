/**
 * CustomerAccountLayout: the customer account area (feature: customer account): a side menu (My orders, Addresses,
 * the Account settings sections, Help, Sign out) beside the page, which opens through an Outlet with
 * AccountOutlet { user, onState, revision }. Module: layout; mounted inside CustomerRoute.
 * Leaving a settings section with unsaved changes asks first (PortalDialog). AccountDashboard is keyed by the user's
 * ID, so another account never sees this one's unsaved form.
 */
import { Suspense, useCallback, useEffect, useState } from 'react';
import { matchPath, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BellIcon, ChevronDownIcon, ContactIcon, HeartIcon, KeyRoundIcon, LifeBuoyIcon, LogOutIcon, InboxIcon, MapPinIcon, Package2Icon, SlidersHorizontalIcon, StoreIcon, UserIcon } from 'lucide-react';
import { useCustomerAuth } from '../context/CustomerAuthContext';
import type { AuthUser } from '../frontApisRoute/auth';
import type { FormState } from '../hooks/useSettingsForm';
import PortalDialog from '../components/Delivery/PortalDialog';
import Loading from '../components/card/Loading';
import toast, { errorMessage } from '../components/toast/toast';
import UserAvatar from '../components/navbar/UserAvatar';
import { settingsSections } from '../utils/customerAccountRoutes';
import s from '../components/settings/settings.module.css';

const icons = {
  profile: UserIcon, account: ContactIcon, security: KeyRoundIcon,
  preferences: SlidersHorizontalIcon, notifications: BellIcon, help: LifeBuoyIcon,
};
const links = [
  ...settingsSections.filter(({ key }) => key !== 'help').map(({ key, label }) => ({
    to: `/account/${key}`, label, icon: icons[key],
  })),
  { to: '/my-orders', label: 'My orders', icon: Package2Icon },
  { to: '/my-address', label: 'Saved addresses', icon: MapPinIcon },
  { to: '/notifications', label: 'Your notifications', icon: InboxIcon },
  { to: '/wishlist', label: 'Wishlist', icon: HeartIcon },
  { to: '/following', label: 'Stores you follow', icon: StoreIcon },
  { to: '/account/help', label: 'Help & support', icon: icons.help },
];

export type AccountOutlet = { user: AuthUser; onState: FormState; revision: number };

function AccountDashboard({ user }: { user: AuthUser }) {
  const { logout } = useCustomerAuth();
  const { key, pathname } = useLocation();
  const navigate = useNavigate();
  const [form, setForm] = useState({ key, dirty: false, busy: false });
  const [pending, setPending] = useState<{ key: string; action: 'logout' | { path: string } } | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [revision, setRevision] = useState(0);
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const menuOpen = menuKey === key;
  const dirty = form.key === key && form.dirty;
  const busy = form.key === key && form.busy;
  const current = links.find(({ to }) => matchPath({ path: to, end: to !== '/my-orders' }, pathname));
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
        <button type="button" className={s.menuButton} aria-controls="customer-account-nav" aria-expanded={menuOpen}
          onClick={() => setMenuKey(menuOpen ? null : key)}>
          <span>{current?.label ?? 'My account'}</span><ChevronDownIcon size={18} aria-hidden="true" />
        </button>
        <nav id="customer-account-nav" className={s.nav} data-open={menuOpen} aria-label="My account">
          {links.map(({ to, label, icon: Icon }) => <NavLink key={to} end={to !== '/my-orders'} to={to}
            className={to === '/my-orders' ? s.navDivider : undefined}
            onClick={(event) => { if (!event.defaultPrevented && current?.to === to) setMenuKey(null); }}>
            <Icon size={18} aria-hidden="true" />{label}
          </NavLink>)}
          <button type="button" className={s.navDivider} disabled={busy || signingOut}
            onClick={() => { if (dirty) setPending({ key, action: 'logout' }); else void signOut(); }}>
            <LogOutIcon size={18} aria-hidden="true" />{signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </nav>
      </aside>
      <div className={s.content}>
        <Suspense fallback={<Loading label="Loading your account page" />}>
          <Outlet context={{ user, onState, revision } satisfies AccountOutlet} />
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
