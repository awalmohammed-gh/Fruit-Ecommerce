/**
 * The kinds of notice a person can turn off for push on one device, per account. Module: push notifications; read by
 * controllers/pushController.ts (the choices shown) and services/pushDelivery.ts (what is sent).
 *
 * Each category lists the Notification types it covers for that account type (the same type means different things
 * to a customer and a rider: "order" is a customer's order update and a rider's delivery). A notice whose type is in
 * no category is always pushed: those are important operational notices. Turning a category off here changes only
 * push on that device; the in-app bell keeps every notice, and the account's own bell switches (customers' and
 * administrators') also stop the push for what they hide.
 *
 * group: where the choice is shown. A seller's team works from a customer account, so a customer account has both
 * "shopping" (My Account) and "business" (the seller workspace) choices on the same device.
 * optIn: never pushed until the device says yes (offers and promotions).
 */
import type { AccountType } from '../models/Session.js';

export interface PushCategory {
  key: string; account: AccountType; group: 'shopping' | 'business' | 'delivery' | 'admin';
  label: string; description: string; types: readonly string[]; optIn?: true;
}

export const PUSH_CATEGORIES: readonly PushCategory[] = [
  { key: 'orders', account: 'customer', group: 'shopping', label: 'Orders and deliveries', types: ['order', 'payment'],
    description: 'Order received, rider assigned, payment confirmed, delivered, cancelled, pre-order dates.' },
  { key: 'account', account: 'customer', group: 'shopping', label: 'Account and seller application', types: ['account', 'vendor-application'],
    description: 'Changes to your account, and decisions on an application to sell.' },
  { key: 'news', account: 'customer', group: 'shopping', label: 'GreenFarm news', types: ['system'],
    description: 'Service announcements from GreenFarm.' },
  { key: 'promotions', account: 'customer', group: 'shopping', label: 'Offers and promotions', types: ['promotion'], optIn: true,
    description: 'Deals and offers. Off until you turn it on.' },
  // Sent only to customers who turned on "New products from stores you follow" in their notification settings.
  { key: 'followed-stores', account: 'customer', group: 'shopping', label: 'Stores you follow', types: ['followed-store'],
    description: 'New products from stores you follow, when you have turned that on.' },
  { key: 'seller-orders', account: 'customer', group: 'business', label: 'Orders', types: ['vendor-order'],
    description: 'New orders and pre-orders, cancellations and deliveries.' },
  { key: 'seller-stock', account: 'customer', group: 'business', label: 'Stock', types: ['vendor-stock'],
    description: 'A product running low or selling out.' },
  { key: 'seller-listings', account: 'customer', group: 'business', label: 'Listing reviews', types: ['vendor-listing'],
    description: 'Products approved or sent back by GreenFarm.' },
  { key: 'seller-money', account: 'customer', group: 'business', label: 'Payouts', types: ['vendor-money'],
    description: 'Money GreenFarm sent you.' },
  { key: 'seller-promotions', account: 'customer', group: 'business', label: 'Promotions and boosts', types: ['vendor-promotion'],
    description: 'Your product promotions starting, ending or reviewed, and your boosts starting, ending or stopped.' },
  { key: 'deliveries', account: 'partner', group: 'delivery', label: 'Deliveries', types: ['order'],
    description: 'New deliveries, deliveries moved to another rider or cancelled.' },
  { key: 'payments', account: 'partner', group: 'delivery', label: 'Payments and cash', types: ['payment'],
    description: 'Mobile money confirmed at the door, cash hand-ins and anything to sort out.' },
  { key: 'new-orders', account: 'admin', group: 'admin', label: 'New orders', types: ['new-order'],
    description: 'Every new order and pre-order.' },
  { key: 'order-updates', account: 'admin', group: 'admin', label: 'Order updates', types: ['order'],
    description: 'Status changes on orders.' },
  { key: 'failed-deliveries', account: 'admin', group: 'admin', label: 'Failed or declined deliveries', types: ['delivery-failed'],
    description: 'A delivery that needs another rider or another attempt.' },
  { key: 'applications', account: 'admin', group: 'admin', label: 'Applications', types: ['delivery-application', 'vendor-application'],
    description: 'New rider and seller applications.' },
  { key: 'stock', account: 'admin', group: 'admin', label: 'Low stock', types: ['low-stock'],
    description: "GreenFarm's own products running low or selling out." },
  { key: 'alerts', account: 'admin', group: 'admin', label: 'Payment and system alerts', types: ['system-alert', 'payment'],
    description: 'Payment problems, cash differences and automatic actions.' },
];

export const categoriesFor = (account: AccountType) => PUSH_CATEGORIES.filter((category) => category.account === account);

/** The category keys an account type can turn off, to check what a device sends. */
export const categoryKeys = (account: AccountType) => new Set(categoriesFor(account).map(({ key }) => key));

/** The category a notice of `type` falls under for `account`, if any. */
export const categoryOf = (account: AccountType, type: string) =>
  PUSH_CATEGORIES.find((category) => category.account === account && category.types.includes(type));
