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

/** What a package size is given in. */
export type MeasurementUnit = "kg" | "g" | "l" | "ml" | "pieces";

/**
 * An option's pre-order as shoppers see it (services/publicCatalogue.ts). "closed" also covers one the seller or
 * GreenFarm stopped. placesLeft is only sent when few are left.
 */
export interface PreorderInfo {
    state: "open" | "upcoming" | "closed" | "full";
    expectedFrom: string;
    expectedTo?: string | null;
    opensAt?: string | null;
    closesAt: string;
    perCustomer: number;
    note?: string | null;
    placesLeft?: number;
    /** Only sent to the seller's team and GreenFarm staff. */
    limit?: number;
    price?: number | null;
    paused?: boolean;
    reserved?: number;
    allocated?: number;
    held?: number;
}
/** Missing means in stock (as every option saved before pre-orders existed). */
export type Availability = "in-stock" | "pre-order" | "unavailable";

/** One way a product is sold (a 5kg bag, one olonka), with its own price and stock. */
export type SizeName = "small" | "medium" | "large";
export interface ProductVariant {
    _id: string;
    /** What shoppers read: "5kg bag". */
    label: string;
    /** The selling unit's code; empty for a product saved before selling options existed. */
    sellingUnit: string;
    packageQuantity?: number | null;
    measurementUnit?: MeasurementUnit | null;
    /** The size is "about": market containers are rarely exact. */
    approximate?: boolean;
    /** A pack of separate things: 12 and "bottle". packageQuantity is then the size of each one. */
    itemCount?: number | null;
    itemUnit?: string | null;
    /** For a container with no standard size. */
    sizeName?: SizeName | null;
    price: number;
    originalPrice?: number | null;
    discount?: number;
    stock: number;
    /** Only sent to the seller's team and GreenFarm staff. */
    sku?: string | null;
    isActive?: boolean;
    availability?: Availability;
    preorder?: PreorderInfo | undefined;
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
    /** On a card with nothing in stock, or of the option chosen: its pre-order. */
    preorder?: PreorderInfo | undefined;
    /** False while a seller can't take online orders yet (browsing only). */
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
    /** How many options are on sale, and whether their prices differ (cards then say "From"). */
    optionCount?: number;
    priceVaries?: boolean;
    /** Cards: the stock of the option whose price and unit they show (`stock` is every option together). */
    unitStock?: number;
    /** The options themselves: on the product page (those on sale) and in management lists (all of them). */
    variants?: ProductVariant[];
    /** What it is ("rice", "eggs"). Only sent to management pages; products from before types existed have none. */
    productType?: string;
    createdAt: string;
    updatedAt?: string;
}

export interface CartItem {
    /** Carries the chosen option's price, unit, discount and stock. */
    product: Product;
    /** The chosen option's ID. */
    variant?: string;
    /** From the server: bought now, or pre-ordered. Answers from before pre-orders existed have none (now). */
    mode?: "now" | "preorder";
    quantity: number;
    /** From the server's cart: the most of this line that can be bought now (the real stock, up to the per-order limit). */
    maxQuantity?: number;
    /** From the server's cart: price x quantity. */
    lineTotal?: number;
}

export interface OrderItem {
    product: string;
    /** The option bought and its details, as they were when the order was placed. Older orders have none. */
    variant?: string;
    sellingUnit?: string;
    packageQuantity?: number;
    measurementUnit?: MeasurementUnit;
    approximate?: boolean;
    /** Admin view only. */
    sku?: string;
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
// Pre-ordered waits for goods that haven't come; recording them confirms the order.
export type OrderStatus = "Pre-ordered" | "Order Placed" | "Confirmed" | "Packed" | "Assigned" | "Out for Delivery" | "Delivered" | "Cancelled";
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
export interface PickupPoint { name: string; logo: string; /** GreenFarm checked this seller. */ verified: boolean; phone: string; address: string; city: string; region: string; digitalAddress: string; directions: string }

/** What a pre-order's customer agreed to, what is expected now, and what changed since. Kept after it is confirmed. */
export interface OrderPreorder {
    agreedFrom: string;
    agreedTo?: string | null;
    expectedFrom: string;
    expectedTo?: string | null;
    acceptedAt?: string;
    /** When all its goods had come and the order was confirmed. */
    readyAt: string | null;
    lines?: { product: string; variant: string; quantity: number; expectedFrom: string; expectedTo?: string | null; readyAt: string | null }[];
    changes?: { at: string; name: string; from: string; to?: string | null; reason?: string }[];
}

/**
 * The parts of one checkout that one rider brings together (backend/services/trips.ts): the checkout's number, each
 * part (its seller, status, whether it is paid, total and items), the total of the parts not cancelled, and what is
 * still to pay for them. The customer gives one code and pays `due` once.
 */
export interface TripSummary {
    number: string;
    checkout: string | null;
    parts: { _id: string; number: string; seller: string; status: OrderStatus; deliveryStatus: string | null; isPaid: boolean; total: number;
        items: { name: string; unit: string; quantity: number }[] }[];
    total: number;
    due: number;
}

export interface Order {
    _id: string;
    number: string;
    preorder?: OrderPreorder;
    /** Who cancelled it. Orders cancelled before pre-orders existed only have the reason. */
    cancelCode?: "customer" | "seller" | "greenfarm" | "automatic";
    /** The checkout this order was placed in (Phase 11); orders placed before then have none. */
    parentOrderId?: string | null;
    /**
     * One checkout for several sellers (since 2026-12-22): the trip this order travels in with other sellers' parts of
     * the same checkout. One rider brings them together, with one code and one payment. None: it travels alone.
     */
    trip?: string | null;
    /** The customer's order page, and the office while the rider is out: the parts travelling together, and what is still to pay for all of them. */
    tripSummary?: TripSummary;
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
    /**
     * How a GreenFarm rider was paid at the door. The customer gets the method, amount and transaction ID; only staff
     * get the office's check, the hand-in and why there was no code. Missing on orders from before this was recorded.
     */
    payment?: {
        method: "cash" | "mobile-money"; amount: number; at: string; reference?: string;
        /** Staff only. "paystack": the customer paid on their order page and Paystack confirmed it. */
        provider?: "paystack";
        /** Customer only. checking: mobile money GreenFarm hasn't found yet, so there is no receipt. */
        state?: "received" | "checking" | "confirmed";
        check?: { state: "pending" | "confirmed" | "problem"; note: string }; handIn?: string | null; withoutCode?: { reason: string; by: string };
    };
    /** Customer only, once the money is certain (backend/services/receipts.ts). */
    receipt?: { number: string; paidBy: string };
    /** While a rider has the order (customer, and the admin's order window): GreenFarm's mobile money account to pay to. */
    payTo?: { network: string; number: string; name: string };
    /** When the rider said they are at the door; null before that and after a change of rider. */
    riderArrivedAt?: string | null;
    /**
     * Customer only, while a rider has the unpaid order: mobile money at the door through Paystack. Nothing is paid on
     * the order page. online: the rider can send a request to the customer's phone; pending: a request is waiting for
     * their approval; request: its number (masked, 024•••••67), network (mtn, vod, atl) and whether a one-time code
     * comes first.
     */
    momo?: { online: boolean; pending: boolean; request: { phone: string; network: string; needsCode: boolean } | null };
    /** Phase 12, from the server: unpaid, paid (cash collected) or void (cancelled before any payment). */
    paymentStatus?: "unpaid" | "paid" | "void";
    /** Admin order detail only (Phase 12): the current status and the steps staff may choose next, from the server. */
    statusOptions?: OrderStatus[];
    subtotal: number;
    deliveryFee: number;
    tax: number;
    total: number;
    /** Money given back so far (customer and staff). The total stays what was paid. */
    refunded?: number;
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
