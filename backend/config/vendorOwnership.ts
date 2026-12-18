/**
 * Shared ownership rules for marketplace listings and orders. The reserved ID binds legacy
 * GreenFarm data to one vendor while older documents are still missing an ownership field.
 */
import { Schema, Types } from 'mongoose';

export const GREENFARM_VENDOR_ID = new Types.ObjectId('000000000000000000000001');

export const vendorOwnerField = () => ({
  type: Schema.Types.ObjectId,
  ref: 'Vendor',
  // Legacy records can still be saved before the ownership backfill. New documents require a seller.
  required(this: { isNew: boolean }) { return this.isNew; },
  immutable: true,
} as const);

/**
 * Matches explicit ownership. Only the reserved GreenFarm vendor may also match older documents
 * without an owner. Use a validated ObjectId, including in aggregation pipelines where Mongoose
 * does not cast filter values.
 */
export function ownedByVendor(vendorId: Types.ObjectId) {
  if (!(vendorId instanceof Types.ObjectId)) throw new TypeError('A vendor ObjectId is required');
  return {
    vendorId: vendorId.equals(GREENFARM_VENDOR_ID)
      ? { $in: [GREENFARM_VENDOR_ID, null] }
      : vendorId,
  };
}

/** Binds filters and inserts to a server-resolved vendor. Legacy fallback is for products and orders only. */
export function vendorData(vendorId: Types.ObjectId) {
  const ownership = ownedByVendor(vendorId);
  return Object.freeze({
    where<const Filter extends object>(filter: Filter, legacy = false) {
      return { ...filter, ...(legacy ? ownership : { vendorId }) };
    },
    insert<Fields extends object>(fields: Fields) {
      return { ...fields, vendorId };
    },
  });
}

// Checkout still fulfils GreenFarm listings and accepts legacy records.
export const greenFarmOwnership = ownedByVendor(GREENFARM_VENDOR_ID);
