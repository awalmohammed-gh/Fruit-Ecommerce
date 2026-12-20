/**
 * The customer's server cart (/api/cart). Every answer is the whole cart: its lines and (Phase 11) the lines grouped
 * by seller with server-priced totals per seller and for the cart. X-Cart-Owner makes the server refuse a request
 * meant for an account that has since signed out.
 * A line is a product and the selling option chosen, so two sizes of one product are two lines.
 */
import { apiRequest } from './client';
import type { CartItem } from '../types';
import type { CartGroup, SellerTotals } from '../utils/sellerGroups';
import type { LineRef } from '../utils/sellingOptions';

/** items: each line's `variant` comes as the option's record; CartContext keeps only its ID (cartLines). */
export interface CartResponse { ownerId: string; items: (Omit<CartItem, 'variant'> & { variant?: string | { _id: string } })[]; groups?: CartGroup[]; totals?: SellerTotals }
const request = (ownerId: string, method = 'GET', body?: object): RequestInit => ({
  method, headers: { 'X-Cart-Owner': ownerId }, ...(body && { body: JSON.stringify(body) }),
});
const linePath = ({ product, variant }: LineRef) => `/cart/${encodeURIComponent(product._id)}${variant ? `/${encodeURIComponent(variant)}` : ''}`;
export const cartApi = {
  list: (ownerId: string) => apiRequest<CartResponse>('/cart', request(ownerId)),
  /** Without variantId the server adds the product's only option, and refuses when there are several. */
  add: (ownerId: string, productId: string, quantity: number, variantId?: string) =>
    apiRequest<CartResponse>('/cart', request(ownerId, 'POST', { productId, quantity, ...(variantId && { variantId }) })),
  update: (ownerId: string, line: LineRef, quantity: number) =>
    apiRequest<CartResponse>(linePath(line), request(ownerId, 'PATCH', { quantity })),
  remove: (ownerId: string, line: LineRef) =>
    apiRequest<CartResponse>(linePath(line), request(ownerId, 'DELETE')),
  clear: (ownerId: string) => apiRequest<CartResponse>('/cart', request(ownerId, 'DELETE')),
};
