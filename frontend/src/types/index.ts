/**
 * Shapes returned by the GreenFarm API, shared across the storefront, account, seller, rider and admin screens.
 * Module: shared types (no runtime code). Phase 12: orders carry paymentStatus, and the admin order detail carries
 * statusOptions (the steps staff may choose next). Both are worked out by the server.
 */

export interface Category {
    slug: string;
    name: string;
    image: string;
}

export interface Product {
    _id: string;
    name: string;
    description: string;
    price: number;
    originalPrice: number;
    image: string;
    category: string;
    unit: string;
    stock: number;
    /** Browsing-only sellers expose stock availability as zero or one. */
    checkoutAvailable?: boolean;
    seller?: { name: string; slug: string; verified?: boolean };
    isOrganic: boolean;
    rating: number;
    reviewCount: number;
    discount: number;
    /** Readable address: /products/cheese-200g. Older saved carts may not have it yet. */
    slug?: string;
    seoTitle?: string;
    seoDescription?: string;
    /** More photos for the product page, after the main image. Not sent with product cards. */
    gallery?: string[];
    /** Storage instructions for the product page; empty when the admin hasn't written any. */
    storage?: string;
    createdAt: string;
    updatedAt?: string;
}

export interface CartItem {
    product: Product;
    quantity: number;
    /** From the server's cart: the most of this line that can be bought now (the real stock, up to the per-order limit). */
    maxQuantity?: number;
    /** From the server's cart: price x quantity. */
    lineTotal?: number;
}

export interface OrderItem {
    product: string;
    name: string;
    image: string;
    unit: string;
    price: number;
    quantity: number;
}

// A copy of the customer's saved address, taken when the order was placed.
export interface OrderAddress {
    label: string;
    fullName: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    region: string;
    digitalAddress?: string;
    landmark?: string;
    country?: string;
}

// Packed means ready for delivery; from Assigned on, the status follows the delivery partner.
export type OrderStatus = "Order Placed" | "Confirmed" | "Packed" | "Assigned" | "Out for Delivery" | "Delivered" | "Cancelled";
export type DeliveryStatus = "Assigned" | "Accepted" | "Picked Up" | "On The Way" | "Delivered" | "Failed Delivery" | "Declined" | "Reassigned" | "Cancelled";
export type TransportType = "motorbike" | "bicycle" | "car" | "van" | "other";

export interface DeliveryHistoryEntry { status: DeliveryStatus; note: string; by: "management" | "partner"; at: string }

// One partner's attempt at delivering an order (admin view of an order).
export interface OrderAssignment {
    _id: string;
    status: DeliveryStatus;
    active: boolean;
    assignedAt: string;
    completedAt: string | null;
    notes: string;
    failureReason: string;
    history: DeliveryHistoryEntry[];
    deliveryPartner: { _id: string; fullName: string; phone: string } | null;
}

/** Where a rider collects an independent seller's order (admin view; the rider's current delivery). */
export interface PickupPoint { name: string; phone: string; address: string; city: string; region: string; digitalAddress: string; directions: string }

export interface Order {
    _id: string;
    number: string;
    /** The checkout this order was placed in (Phase 11); orders placed before then have none. */
    parentOrderId?: string | null;
    /** The seller who sold this order, as it was when the order was placed (Phase 11). None means GreenFarm. */
    vendorSnapshot?: { name: string; slug: string } | null;
    /** Admin view only: where a rider collects an independent seller's order; null for GreenFarm's own. */
    pickupFrom?: PickupPoint | null;
    customer: { name: string; email: string; phone: string };
    items: OrderItem[];
    shippingAddress: OrderAddress;
    deliveryInstructions?: string;
    paymentMethod: "cash";
    isPaid: boolean;
    paidAt: string | null;
    /** Phase 12, from the server: unpaid, paid (cash collected) or void (cancelled before any payment). */
    paymentStatus?: "unpaid" | "paid" | "void";
    /** Admin order detail only (Phase 12): the current status and the steps staff may choose next, from the server. */
    statusOptions?: OrderStatus[];
    subtotal: number;
    deliveryFee: number;
    tax: number;
    total: number;
    status: OrderStatus;
    statusHistory: { status: OrderStatus; timestamp: string; note: string }[];
    cancelReason: string;
    deliveryPartner: { _id: string; fullName: string; phone: string; transportType: TransportType } | null;
    // Latest delivery attempt; separate from payment (isPaid) and the order status.
    deliveryStatus: DeliveryStatus | null;
    // Admin only: every delivery attempt, oldest first.
    assignments?: OrderAssignment[];
    // "pickup": the customer's own rider collects it at the store, giving the order number and the code.
    fulfilment: "delivery" | "pickup";
    pickup: { riderName: string; riderPhone: string; requestedAt: string } | null;
    // GreenFarm told the customer no rider is free yet. Cleared once a rider is assigned.
    riderNotice: { note: string; at: string } | null;
    // Only present for the customer: while a partner is on the way, or while their own rider is due to collect.
    deliveryOtp?: string;
    liveLocation?: { lat: number; lng: number; updatedAt: string };
    createdAt: string;
    updatedAt: string;
}
