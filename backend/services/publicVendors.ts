/** Public seller identity used by storefront pages, discovery filters and search metadata. */
import Vendor, { availableVendorStatus, vendorSlug } from '../models/Vendor.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';

export const sellerCardProjection = {
  _id: 0, slug: 1, name: 1,
  verified: { $eq: [{ $ifNull: ['$administration.verificationStatus', ''] }, 'verified'] },
} as const;

const directoryProjection = {
  ...sellerCardProjection,
  description: 1, logo: 1, location: 1, businessCategory: 1,
} as const;

export interface PublicVendor {
  slug: string;
  name: string;
  verified: boolean;
  description?: string;
  logo?: string;
  coverImage?: string;
  location?: string;
  businessCategory?: string;
}

/** Turns bounded visitor text into a literal match for public business names and locations. */
export const publicVendorText = (value: string) =>
  new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

export async function publicVendorProfile(slug: string) {
  if (slug.length > 60 || !vendorSlug.test(slug)) return undefined;
  const [vendor] = await Vendor.aggregate<PublicVendor>([
    { $match: { slug, ...availableVendorStatus } },
    { $project: { ...directoryProjection, coverImage: 1 } },
  ]);
  return vendor;
}

/** Bounded seller directory. One extra row indicates whether another page exists. */
export async function browsePublicVendors({ name, independent, page, limit }: {
  name?: string; independent?: boolean; page: number; limit: number;
}) {
  const vendors = await Vendor.aggregate<PublicVendor>([
    { $match: {
      ...availableVendorStatus,
      ...(name && { name: publicVendorText(name) }),
      ...(independent && { _id: { $ne: GREENFARM_VENDOR_ID } }),
    } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $skip: (page - 1) * limit }, { $limit: limit + 1 },
    { $project: directoryProjection },
  ]);
  return { vendors: vendors.slice(0, limit), hasNext: vendors.length > limit };
}
