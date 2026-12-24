/**
 * The pages of the customer's account, listed once for both places that show them (feature: customer account):
 * - sidebarLinks: the side menu on tablets and computers (layout/CustomerAccountLayout.tsx);
 * - shoppingLinks and settingsLinks: the two groups on the phone's Account page (pages/AccountHome.tsx).
 */
import { BellIcon, ContactIcon, HeartIcon, HistoryIcon, InboxIcon, KeyRoundIcon, LifeBuoyIcon, MapPinIcon, Package2Icon, SlidersHorizontalIcon, StoreIcon, UserIcon, type LucideIcon } from 'lucide-react';
import { settingsSections } from '../../utils/customerAccountRoutes.ts';

export interface AccountLink { to: string; label: string; icon: LucideIcon }

const icons = {
  profile: UserIcon, account: ContactIcon, security: KeyRoundIcon,
  preferences: SlidersHorizontalIcon, notifications: BellIcon, help: LifeBuoyIcon,
};
const sections = settingsSections.map(({ key, label }) => ({ to: `/account/${key}`, label, icon: icons[key] }));
const settings: AccountLink[] = sections.filter(({ to }) => to !== '/account/help');

const orders: AccountLink = { to: '/my-orders', label: 'My orders', icon: Package2Icon };
const addresses: AccountLink = { to: '/my-address', label: 'Saved addresses', icon: MapPinIcon };
const activity: AccountLink[] = [
  { to: '/notifications', label: 'Your notifications', icon: InboxIcon },
  { to: '/wishlist', label: 'Wishlist', icon: HeartIcon },
  { to: '/following', label: 'Stores you follow', icon: StoreIcon },
  { to: '/recently-viewed', label: 'Recently viewed', icon: HistoryIcon },
];

export const helpLink: AccountLink = sections.find(({ to }) => to === '/account/help')!;
export const sidebarLinks: AccountLink[] = [...settings, orders, addresses, ...activity, helpLink];

export const shoppingLinks: AccountLink[] = [orders, ...activity];
export const settingsLinks: AccountLink[] = [addresses, ...settings];
