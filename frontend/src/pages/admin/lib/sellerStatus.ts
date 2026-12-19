/**
 * Badge colours for a seller's status in the admin (Phase 14): approved green, suspended red, pending amber,
 * rejected grey. Used by the Vendors list and the seller page. Pure, no React.
 */
import type { Tone } from "../../../components/admin/Badge";
import type { SellerStatus } from "../../../frontApisRoute/vendors";

export const SELLER_TONE: Record<SellerStatus, Tone> = { approved: "success", suspended: "danger", pending: "warning", rejected: "neutral" };
