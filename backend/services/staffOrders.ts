/**
 * What each duty sees of an order, and which orders are delivery's work. Module: platform administration.
 * Staff work apart from each other: the Orders person sees the order, Delivery what a rider needs, Finance the money.
 * The Super Admin sees all of it. Used by every admin answer that carries an order.
 */
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import { READY_FOR_DELIVERY, type OrderDocument, type OrderStatus } from '../models/Order.js';
import type { AdminProfile } from '../middleware/auth.js';
import { operatorCan } from './platformOverview.js';

interface StaffView {
  status: string;
  customer?: { name?: string | null; email?: string | null; phone?: string | null } | null;
  payment?: { method: string; amount?: number; at?: Date; reference?: string | null; withoutCode?: unknown } | null;
  refunded?: number; statusOptions?: OrderStatus[]; assignments?: Record<string, unknown>[];
}

/** An order as one staff member may see it. Pass the admin view (present(order, 'admin') and anything added to it). */
export function forStaff<T extends object>(order: T, admin: AdminProfile): T {
  const view = order as T & StaffView;
  const orders = operatorCan(admin, 'orders:read', 'orders:write'), delivery = operatorCan(admin, 'delivery:read', 'delivery:write');
  const finance = operatorCan(admin, 'finance:read', 'finance:write');
  const { payment, refunded, assignments, statusOptions, ...rest } = view;
  return {
    ...rest,
    // A rider needs the name and the phone, never the email.
    ...(!orders && view.customer && { customer: { name: view.customer.name ?? '', phone: view.customer.phone ?? '', email: '' } }),
    ...((orders || finance) && refunded && { refunded }),
    // Who holds the cash, and what the office found for a mobile money payment, is Finance's alone.
    ...(payment && { payment: finance ? payment : {
      method: payment.method, amount: payment.amount, at: payment.at, ...(payment.reference && { reference: payment.reference }),
      ...(delivery && payment.withoutCode ? { withoutCode: payment.withoutCode } : {}),
    } }),
    // Orders sees who carried it and when, not which colleague arranged it or their notes to the rider.
    ...(assignments && { assignments: delivery ? assignments : assignments.map(({ assignedBy: _by, notes: _notes, history: _history, ...attempt }) => attempt) }),
    ...(statusOptions && { statusOptions: operatorCan(admin, 'orders:write') ? statusOptions : [view.status] }),
  } as unknown as T;
}

/** Orders waiting for a rider: confirmed, and nobody carries them (never given to a rider, or the last attempt failed). */
export const NEEDS_RIDER = { status: { $in: READY_FOR_DELIVERY }, deliveryPartner: null };

/** Whether an order is, or was, delivery's work. Delivery staff can open no other order. */
export async function isDeliveryWork(order: OrderDocument) {
  return READY_FOR_DELIVERY.includes(order.status as OrderStatus) || (order.fulfilment === 'pickup' && order.status === 'Delivered') ||
    !!await DeliveryAssignment.exists({ order: order._id });
}
