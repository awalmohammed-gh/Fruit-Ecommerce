/**
 * The customer's server cart (/api/cart). Every answer is the whole cart: its lines and (Phase 11) the lines grouped
 * by seller with server-priced totals per seller and for the cart. X-Cart-Owner makes the server refuse a request
 * meant for an account that has since signed out.
 */
import { apiRequest } from './client';
import type { CartItem } from '../types';
import type { CartGroup, SellerTotals } from '../utils/sellerGroups';

export interface CartResponse { ownerId: string; items: CartItem[]; groups?: CartGroup[]; totals?: SellerTotals }
const request = (ownerId: string, method = 'GET', body?: object): RequestInit => ({
  method, headers: { 'X-Cart-Owner': ownerId }, ...(body && { body: JSON.stringify(body) }),
});
export const cartApi = {
  list: (ownerId: string) => apiRequest<CartResponse>('/cart', request(ownerId)),
  add: (ownerId: string, productId: string, quantity: number) =>
    apiRequest<CartResponse>('/cart', request(ownerId, 'POST', { productId, quantity })),
  update: (ownerId: string, productId: string, quantity: number) =>
    apiRequest<CartResponse>(`/cart/${encodeURIComponent(productId)}`, request(ownerId, 'PATCH', { quantity })),
  remove: (ownerId: string, productId: string) =>
    apiRequest<CartResponse>(`/cart/${encodeURIComponent(productId)}`, request(ownerId, 'DELETE')),
  clear: (ownerId: string) => apiRequest<CartResponse>('/cart', request(ownerId, 'DELETE')),
};
