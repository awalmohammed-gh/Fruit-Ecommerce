/**
 * The phone's Account page (/account below 768px): every page of the customer's account as a list of rows, each opening
 * its own page. Feature: customer account. Opened by the Account tab at the bottom (components/navbar/MobileBottomNav.tsx).
 * Wider screens go straight to Profile, because the side menu beside it already lists the same pages (pages/MyAccount.tsx).
 *
 * Shows: a welcome with the customer's name and email, their shopping pages (with the number of new notifications and
 * saved products), their settings, selling and help, and Sign out. The rows come from components/settings/accountLinks.ts.
 * Data: AccountOutlet (the signed-in user, the selling link and Sign out, from layout/CustomerAccountLayout.tsx).
 */
import { ChevronRightIcon } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import UserAvatar from '../components/navbar/UserAvatar';
import { helpLink, settingsLinks, shoppingLinks, type AccountLink } from '../components/settings/accountLinks';
import { useWishlist } from '../context/WishlistContext';
import { noticeVersion, useNotifications } from '../hooks/useNotifications';
import type { AccountOutlet } from '../layout/CustomerAccountLayout';
import s from './accountHome.module.css';

/** What a row says at its right: `text` as written, and `said` for screen readers. */
type Notes = Record<string, { text: ReactNode; said: string; fresh?: boolean } | undefined>;

function Group({ title, links, notes = {}, plain = false }: { title: string; links: AccountLink[]; notes?: Notes; plain?: boolean }) {
  return <section className={s.group}>
    <h2>{title}</h2>
    <ul>
      {links.map(({ to, label, icon: Icon }) => {
        const note = notes[to];
        return <li key={to}>
          <Link to={to} className={s.row}>
            {!plain && <Icon className={s.icon} aria-hidden="true" />}
            <span className={s.label}>{label}{note && <span className="sr-only">, {note.said}</span>}</span>
            {note && <span className={note.fresh ? s.fresh : s.count} aria-hidden="true">{note.text}</span>}
            <ChevronRightIcon className={s.chevron} aria-hidden="true" />
          </Link>
        </li>;
      })}
    </ul>
  </section>;
}

const atMost99 = (count: number) => (count > 99 ? '99+' : count);

export default function AccountHome() {
  const { user, selling, signOut, signingOut } = useOutletContext<AccountOutlet>();
  const { count: saved } = useWishlist();
  const { unreadCount } = useNotifications('customer', user._id, noticeVersion(user.preferences));
  // Asks again whenever the page opens, so an application sent or approved since then shows up.
  const { link: { path, name, icon }, refresh } = selling;
  useEffect(() => { refresh(); }, [refresh]);

  return <div className={s.home}>
    <header className={s.welcome}>
      <UserAvatar name={user.fullName} avatar={user.avatar} className="size-12 text-ui-card" />
      <div>
        <h1>Welcome, {user.fullName.trim().split(/\s+/)[0]}!</h1>
        <p>{user.email}</p>
      </div>
    </header>
    <Group title="My GreenFarm account" links={shoppingLinks} notes={{
      '/notifications': unreadCount ? { text: `${atMost99(unreadCount)} new`, said: `${unreadCount} new`, fresh: true } : undefined,
      '/wishlist': saved ? { text: atMost99(saved), said: `${saved} saved` } : undefined,
    }} />
    <Group title="My settings" links={settingsLinks} plain />
    <Group title="Selling and help" links={[{ to: path, label: name, icon }, helpLink]} />
    <button type="button" className={s.signOut} disabled={signingOut} onClick={() => void signOut()}>
      {signingOut ? 'Signing out…' : 'Sign out'}
    </button>
  </div>;
}
