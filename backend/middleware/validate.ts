import { HttpError } from "./errors.js";
import { fieldName, thingName } from "./fieldName.js";
import { regions } from "../config/regions.js";
import { MAX_GALLERY_PHOTOS, categorySlug } from "../models/Product.js";
import { slugify } from "../models/Category.js";
import {
  AVAILABILITY,
  ID_TYPES,
  MOTORISED,
  TRANSPORT_TYPES,
} from "../models/DeliveryPartner.js";
import { orderLimits } from "../config/orderLimits.js";
import { MEASUREMENT_UNITS } from "../config/sellingUnits.js";
import { MAX_ITEMS, MAX_OPTIONS, MAX_OPTION_LABEL, skuPattern } from "../models/productOptions.js";
import { SIZE_NAMES } from "../config/productTypes.js";
import { AVAILABILITIES, dayEnd } from "../models/preorderOptions.js";
import { preorderPolicy } from "../config/preorderPolicy.js";
import type { OptionInput } from "../services/variants.js";
import type { PreorderInput } from "../services/preorders.js";
import cloudinary from "../config/cloudinary.js";
type Body = Record<string, unknown>;
export function bodyObject(body: unknown): asserts body is Body {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new HttpError(
      400,
      "We couldn\x27t read that request. Please refresh the page and try again.",
    );
}
export function text(
  body: Body,
  key: string,
  { required = false, max = 100, fallback = "" } = {},
) {
  const raw = body[key];
  if (raw === undefined || raw === null) {
    if (required) throw new HttpError(400, `${fieldName(key)} is required`);
    if (raw === undefined) return fallback;
  }
  if (typeof raw !== "string")
    throw new HttpError(400, `${fieldName(key)} isn't valid`);
  const value = raw.trim();
  if (required && !value)
    throw new HttpError(400, `${fieldName(key)} is required`);
  if (value.length > max)
    throw new HttpError(
      400,
      `${fieldName(key)} can be at most ${max} characters`,
    );
  return value;
}
export function phone(body: Body, required = false, key = "phone") {
  const value = text(body, key, { required, max: 25 });
  const digits = value.replace(/\D/g, "").length;
  if (value && (!/^[+\d\s().-]+$/.test(value) || digits < 7 || digits > 15))
    throw new HttpError(400, "Please enter a valid phone number");
  return value;
}
export function email(body: Body) {
  const value = text(body, "email", { required: true, max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
    throw new HttpError(400, "Please enter a valid email address");
  return value;
}
export function password(body: Body, key = "password", isNew = true) {
  const value = body[key];
  if (typeof value !== "string" || !value)
    throw new HttpError(
      400,
      `Please enter your ${fieldName(key).toLowerCase()}`,
    );
  if (isNew && value.length < 8)
    throw new HttpError(
      400,
      `${fieldName(key)} must be at least 8 characters long`,
    );
  // 72 bytes is bcrypt's limit: about 72 plain letters, fewer with accents or emoji.
  if (Buffer.byteLength(value) > 72)
    throw new HttpError(
      400,
      `${fieldName(key)} is too long. Please use a shorter one.`,
    );
  return value;
}
// linkedAvatar: the admin's own profile, where any HTTPS image may be pasted (only the admin sees it).
export function profile(
  body: unknown,
  partial = false,
  { linkedAvatar = false } = {},
) {
  bodyObject(body);
  const fields: { fullName?: string; phone?: string; avatar?: string } = {};
  if (!partial || body.fullName !== undefined)
    fields.fullName = text(body, "fullName", { required: true });
  if (!partial || body.phone !== undefined) fields.phone = phone(body);
  if (body.avatar !== undefined) {
    fields.avatar = text(body, "avatar", { max: 2048 });
    if (fields.avatar && linkedAvatar) {
      let url: URL;
      try {
        url = new URL(fields.avatar);
      } catch {
        throw new HttpError(400, "Avatar must be an HTTPS image URL");
      }
      if (url.protocol !== "https:" || url.username || url.password)
        throw new HttpError(400, "Avatar must be an HTTPS image URL");
    }
    // Customers: only a photo uploaded to this store's own Cloudinary account (what the photo upload saves). Any other
    // address would load from someone else's server wherever the avatar is shown, including the admin's customer list.
    else if (fields.avatar && !ownCloudinaryImage(fields.avatar))
      throw new HttpError(
        400,
        "Upload a profile photo instead of linking to one",
      );
  }
  return fields;
}
/** True for a picture on this store's own Cloudinary account (what every upload endpoint returns). */
export function ownCloudinaryImage(value: string) {
  const cloud = cloudinary.config().cloud_name;
  if (!cloud) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname === "res.cloudinary.com" &&
      !url.username &&
      !url.password &&
      url.pathname.startsWith(`/${cloud}/image/upload/`)
    );
  } catch {
    return false;
  }
}
/**
 * True when a (parsed, so already normalised) Cloudinary address is a plain upload in this business's folder:
 * /<cloud>/image/upload/[v123/]greenfarm/vendors/<vendorId>/..., with no transformations that could pull in another file.
 */
function vendorUpload(url: URL, vendorId: string) {
  const cloud = cloudinary.config().cloud_name;
  const escaped = vendorId.replace(/[^a-f\d]/gi, "");
  return (
    escaped === vendorId &&
    new RegExp(
      `^/${cloud}/image/upload/(?:v\\d+/)?greenfarm/vendors/${escaped}/[\\w-]+/[\\w.-]+$`,
    ).test(url.pathname)
  );
}
export function address(body: unknown, partial = false) {
  bodyObject(body);
  const lengths = {
    label: 60,
    fullName: 100,
    addressLine1: 200,
    addressLine2: 200,
    city: 100,
    region: 100,
    digitalAddress: 40,
    landmark: 200,
    country: 100,
  };
  const required = ["label", "fullName", "addressLine1", "city", "region"];
  const fields: Record<string, string> = {};
  for (const [key, max] of Object.entries(lengths)) {
    if (partial && body[key] === undefined) continue;
    fields[key] = text(body, key, {
      required: required.includes(key),
      max,
      fallback: key === "country" ? "Ghana" : "",
    });
  }
  if (!partial || body.phone !== undefined) fields.phone = phone(body, true);
  if (fields.region !== undefined && !regions.includes(fields.region))
    throw new HttpError(400, "Select a valid Ghana region");
  if (fields.country === "") throw new HttpError(400, "Country is required");
  if (body.isDefault !== undefined && typeof body.isDefault !== "boolean")
    throw new HttpError(400, "Choose whether this is your default address");
  return { fields, makeDefault: body.isDefault === true };
}
// Accepts numbers or numeric strings (HTML number inputs submit strings).
function amount(
  body: Body,
  key: string,
  { required = false, integer = false } = {},
) {
  let raw = body[key];
  if (raw === undefined || raw === null || raw === "") {
    if (required) throw new HttpError(400, `${fieldName(key)} is required`);
    return undefined;
  }
  if (typeof raw === "string" && raw.trim()) raw = Number(raw);
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0)
    throw new HttpError(
      400,
      `${fieldName(key)} must be a number of zero or more`,
    );
  if (integer && !Number.isInteger(raw))
    throw new HttpError(400, `${fieldName(key)} must be a whole number`);
  return raw;
}
const cents = (value: number) => Math.round(value * 100) / 100;
export interface ProductFields {
  name?: string;
  description?: string;
  unit?: string;
  category?: string;
  /** A product type's code; null clears it. Whether it exists and suits the category: services/productTypes.ts. */
  productType?: string | null;
  image?: string;
  price?: number;
  originalPrice?: number | null;
  stock?: number;
  /** The stock the form was opened with; a save over stock that has changed since is refused. */
  expectedStock?: number;
  /** The selling options; when given, unit, price, originalPrice and stock are theirs and are not read. */
  variants?: OptionInput[];
  isOrganic?: boolean;
  seoTitle?: string;
  seoDescription?: string;
  gallery?: string[];
  storage?: string;
}
/**
 * A calendar day from a form ("2027-01-12") as the start of that day. Ghana's time is UTC all year.
 * @param label how the message names it, e.g. "the closing date". @returns null for an empty field.
 */
export function day(value: unknown, label: string) {
  if (value === undefined || value === null || value === "") return null;
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  // "2027-02-31" would otherwise quietly become 3 March.
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    throw new HttpError(400, `Check ${label}: it isn't a date`);
  return date;
}
/** Reads a pre-order's fields. Whether the dates and numbers fit together is checked by services/preorders.ts. */
function preorderFields(value: unknown, shown: string): PreorderInput {
  bodyObject(value);
  const body = value;
  const fields: PreorderInput = {};
  const required = (key: "expectedFrom" | "closesAt", label: string) => {
    if (body[key] === undefined) return undefined;
    const date = day(body[key], `${label} of ${shown}`);
    if (!date) throw new HttpError(400, `Enter ${label} of ${shown}`);
    return date;
  };
  const from = required("expectedFrom", "the expected date");
  if (from) fields.expectedFrom = from;
  // Pre-orders stay open for the whole closing day.
  const closes = required("closesAt", "the closing date");
  if (closes) fields.closesAt = dayEnd(closes);
  if (body.expectedTo !== undefined) fields.expectedTo = day(body.expectedTo, `the end of the expected period of ${shown}`);
  if (body.opensAt !== undefined) fields.opensAt = day(body.opensAt, `the opening date of ${shown}`);
  for (const [key, label, max] of [
    ["limit", "How many can be pre-ordered", preorderPolicy.maxLimit],
    ["perCustomer", "How many one customer can pre-order", preorderPolicy.maxPerCustomer],
  ] as const) {
    if (body[key] === undefined) continue;
    const number = body[key] === "" || body[key] === null ? NaN : Number(body[key]);
    if (!Number.isInteger(number) || number < 1 || number > max)
      throw new HttpError(400, `${label} of ${shown} must be a whole number from 1 to ${max.toLocaleString("en")}`);
    fields[key] = number;
  }
  if (body.price !== undefined) {
    const price = amount(body, "price");
    if (price === 0) throw new HttpError(400, `Enter a pre-order price above zero for ${shown}, or leave it empty`);
    fields.price = price === undefined ? null : cents(price);
  }
  if (body.note !== undefined) fields.note = body.note === null ? null : text(body, "note", { max: preorderPolicy.maxNote }) || null;
  if (body.paused !== undefined) {
    if (typeof body.paused !== "boolean") throw new HttpError(400, `Choose whether ${shown} takes new pre-orders`);
    fields.paused = body.paused;
  }
  return fields;
}
/**
 * Reads the selling options of a product form. An entry with `_id` changes that option (only the fields sent); one without
 * adds an option. Whether a unit exists and the options differ is checked by services/variants.ts (applyOptions).
 * @throws 400 naming the option and what to fix.
 */
function productOptions(value: unknown): OptionInput[] {
  if (!Array.isArray(value) || !value.length)
    throw new HttpError(400, "Add at least one selling option");
  if (value.length > MAX_OPTIONS)
    throw new HttpError(400, `A product can have up to ${MAX_OPTIONS} selling options`);
  const seen = new Set<string>();
  return value.map((entry: unknown, index) => {
    bodyObject(entry);
    const shown = `option ${index + 1}`;
    const option: OptionInput = {};
    if (entry._id !== undefined) {
      option._id = id(entry._id, "Selling option").toLowerCase();
      if (seen.has(option._id))
        throw new HttpError(400, "The same selling option was sent twice");
      seen.add(option._id);
    }
    // An empty label asks for the suggested one.
    if (entry.label !== undefined)
      option.label = text(entry, "label", { max: MAX_OPTION_LABEL });
    if (entry.sellingUnit !== undefined)
      option.sellingUnit = text(entry, "sellingUnit", { required: true, max: 40 }).toLowerCase();
    if (entry.packageQuantity !== undefined) {
      const size = entry.packageQuantity === null || entry.packageQuantity === "" ? null : Number(entry.packageQuantity);
      if (size !== null && (!Number.isFinite(size) || size <= 0 || size > 1_000_000 || Math.abs(Math.round(size * 1000) - size * 1000) > 1e-6))
        throw new HttpError(400, `The package size of ${shown} must be more than zero, with at most three decimals`);
      option.packageQuantity = size;
    }
    if (entry.measurementUnit !== undefined) {
      const unit = entry.measurementUnit === null || entry.measurementUnit === "" ? null : MEASUREMENT_UNITS.find((name) => name === entry.measurementUnit);
      if (unit === undefined)
        throw new HttpError(400, `Choose kg, g, litres, ml or pieces for the size of ${shown}`);
      option.measurementUnit = unit;
    }
    // A pack's contents: "12" and "bottle". Empty means it isn't a pack of separate things.
    if (entry.itemCount !== undefined) {
      const count = entry.itemCount === null || entry.itemCount === "" ? null : Number(entry.itemCount);
      if (count !== null && (!Number.isInteger(count) || count < 2 || count > MAX_ITEMS))
        throw new HttpError(400, `The number of items in ${shown} must be a whole number from 2 to ${MAX_ITEMS.toLocaleString("en")}`);
      option.itemCount = count;
    }
    if (entry.itemUnit !== undefined)
      option.itemUnit = entry.itemUnit === null ? null : text(entry, "itemUnit", { max: 40 }).toLowerCase() || null;
    if (entry.sizeName !== undefined) {
      const name = entry.sizeName === null || entry.sizeName === "" ? null : SIZE_NAMES.find((size) => size === entry.sizeName);
      if (name === undefined) throw new HttpError(400, `Choose small, medium or large for ${shown}`);
      option.sizeName = name;
    }
    for (const key of ["approximate", "isActive"] as const) {
      const value = entry[key];
      if (value === undefined) continue;
      if (typeof value !== "boolean")
        throw new HttpError(400, key === "isActive" ? `Choose whether ${shown} is available to shoppers` : `Choose whether the size of ${shown} is approximate`);
      option[key] = value;
    }
    if (entry.availability !== undefined) {
      const availability = AVAILABILITIES.find((name) => name === entry.availability);
      if (!availability) throw new HttpError(400, `Choose whether ${shown} is in stock, on pre-order or unavailable`);
      option.availability = availability;
    }
    if (entry.preorder !== undefined && entry.preorder !== null) option.preorder = preorderFields(entry.preorder, shown);
    if (entry.price !== undefined) {
      option.price = cents(amount(entry, "price", { required: true })!);
      if (!option.price) throw new HttpError(400, `Enter a price above zero for ${shown}`);
    }
    if (entry.originalPrice !== undefined) {
      const was = amount(entry, "originalPrice");
      option.originalPrice = was === undefined ? null : cents(was);
    }
    if (entry.stock !== undefined)
      option.stock = amount(entry, "stock", { required: true, integer: true })!;
    if (entry.expectedStock !== undefined)
      option.expectedStock = amount(entry, "expectedStock", { required: true, integer: true })!;
    if (entry.sku !== undefined) {
      // null (as the product forms send an empty field) and "" both mean no SKU.
      const sku = entry.sku === null ? "" : text(entry, "sku", { max: 40 });
      if (sku && !skuPattern.test(sku))
        throw new HttpError(400, `The SKU of ${shown} can use letters, numbers, spaces, dots, dashes, slashes and underscores`);
      option.sku = sku || null;
    }
    return option;
  });
}
// rating, reviewCount, discount and timestamps are deliberately not read from the body.
export function product(body: unknown, partial = false) {
  bodyObject(body);
  const fields: ProductFields = {};
  if (body.variants !== undefined) fields.variants = productOptions(body.variants);
  // Price, unit and stock belong to the options when there are any.
  const priced = fields.variants === undefined;
  const has = (key: string) => !partial || body[key] !== undefined;
  if (has("name"))
    fields.name = text(body, "name", { required: true, max: 120 });
  if (has("description"))
    fields.description = text(body, "description", { max: 1000 });
  if (priced && has("unit"))
    fields.unit = text(body, "unit", { required: true, max: 30 });
  if (has("category")) {
    fields.category = text(body, "category", {
      required: true,
      max: 60,
    }).toLowerCase();
    if (!categorySlug.test(fields.category))
      throw new HttpError(400, "Choose a valid category");
  }
  // Optional even on a new product: pages opened before product types existed don't send it.
  if (body.productType !== undefined)
    fields.productType = body.productType === null ? null : text(body, "productType", { max: 60 }).toLowerCase() || null;
  if (has("image")) fields.image = imageUrl(body, "image", true);
  if (priced && has("price"))
    fields.price = cents(amount(body, "price", { required: true })!);
  // null or '' clears the sale price; it then falls back to the selling price.
  if (priced && body.originalPrice !== undefined) {
    const value = amount(body, "originalPrice");
    fields.originalPrice = value === undefined ? null : cents(value);
  }
  // Stock defaults to 0 on create, but an update can't blank it.
  if (priced && has("stock"))
    fields.stock =
      amount(body, "stock", { required: partial, integer: true }) ?? 0;
  if (priced && body.expectedStock !== undefined)
    fields.expectedStock = amount(body, "expectedStock", { required: true, integer: true })!;
  if (body.isOrganic !== undefined) {
    if (typeof body.isOrganic !== "boolean")
      throw new HttpError(400, "Choose whether the product is organic");
    fields.isOrganic = body.isOrganic;
  }
  // Optional search-engine overrides (empty = use the name and description).
  if (body.seoTitle !== undefined)
    fields.seoTitle = text(body, "seoTitle", { max: 70 });
  if (body.seoDescription !== undefined)
    fields.seoDescription = text(body, "seoDescription", { max: 160 });
  // Product page extras: more photos, and storage instructions (empty hides that panel).
  if (body.gallery !== undefined) fields.gallery = gallery(body.gallery);
  if (body.storage !== undefined)
    fields.storage = text(body, "storage", { max: 600 });
  return fields;
}
// A list of up to MAX_GALLERY_PHOTOS image URLs, in the order they're shown. Blanks and repeats are dropped.
function gallery(value: unknown) {
  if (!Array.isArray(value))
    throw new HttpError(400, "Extra photos must be a list of image addresses");
  const photos = [
    ...new Set(
      value
        .map((item, index) => {
          if (typeof item !== "string")
            throw new HttpError(
              400,
              "Extra photos must be a list of image addresses",
            );
          return checkImageUrl(item.trim(), `Extra photo ${index + 1}`);
        })
        .filter(Boolean),
    ),
  ];
  if (photos.length > MAX_GALLERY_PHOTOS)
    throw new HttpError(
      400,
      `A product can have up to ${MAX_GALLERY_PHOTOS} extra photos`,
    );
  return photos;
}
function imageUrl(body: Body, key: string, required: boolean) {
  return checkImageUrl(
    text(body, key, { required, max: 2048 }),
    fieldName(key),
  );
}
function checkImageUrl(value: string, label: string) {
  if (!value) return value;
  if (value.length > 2048)
    throw new HttpError(
      400,
      `The address for ${label.toLowerCase()} is too long`,
    );
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(400, `${label} must be a web address of an image`);
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new HttpError(400, `${label} must be a web address of an image`);
  return value;
}
/**
 * A picture a seller supplies (a listing's photos, the business logo and cover). Shoppers' browsers load it, so a
 * picture on a server the seller runs would tell the seller who opened the page and when, with their address and
 * browser. It must be HTTPS and, once this store's Cloudinary account is configured (always in production), a picture
 * uploaded through the seller workspace. Without Cloudinary nothing can be uploaded (local development), so any HTTPS
 * address is accepted there.
 * @param label how the form names the field, e.g. "The main photo".
 * @param kept the addresses already saved on the record: one sent back unchanged is accepted, so an older listing that
 *   links elsewhere can still have its price or stock edited.
 * @param vendorId the business the picture is for: a new picture must be one uploaded for that business (its
 *   Cloudinary folder is named after the vendor ID by the server), so one seller can't use another seller's uploads.
 * @throws 400 for an HTTP address, a picture hosted anywhere else, or another business's picture.
 */
export function sellerImage(
  value: string | undefined,
  label: string,
  kept: readonly (string | null | undefined)[] = [],
  vendorId?: string,
) {
  if (!value || kept.includes(value)) return value;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(400, `${label} must be a web address of an image`);
  }
  if (url.protocol !== "https:" || url.username || url.password)
    throw new HttpError(400, `${label} must be an HTTPS address`);
  if (cloudinary.config().cloud_name && !ownCloudinaryImage(value))
    throw new HttpError(
      400,
      `${label} must be uploaded here instead of linked from another website`,
    );
  if (
    cloudinary.config().cloud_name &&
    vendorId &&
    !vendorUpload(url, vendorId)
  )
    throw new HttpError(
      400,
      `${label} must be a picture uploaded for this business`,
    );
  return value;
}
/** A picture staff uploaded here (never one linked from another website), or "" when there is none. */
export function platformPicture(body: Body, key: string, label: string) {
  return sellerImage(text(body, key, { max: 2048 }), label) ?? "";
}
// The slug is derived from the name unless one is supplied; updates can't change it.
export function category(body: unknown, partial = false) {
  bodyObject(body);
  const fields: {
    name?: string;
    slug?: string;
    image?: string;
    description?: string;
    isActive?: boolean;
    seoTitle?: string;
    seoDescription?: string;
    seoImage?: string;
  } = {};
  if (!partial || body.name !== undefined)
    fields.name = text(body, "name", { required: true, max: 60 });
  if (body.image !== undefined) fields.image = imageUrl(body, "image", false);
  if (body.description !== undefined)
    fields.description = text(body, "description", { max: 300 });
  if (body.seoTitle !== undefined)
    fields.seoTitle = text(body, "seoTitle", { max: 70 });
  if (body.seoDescription !== undefined)
    fields.seoDescription = text(body, "seoDescription", { max: 160 });
  if (body.seoImage !== undefined)
    fields.seoImage = imageUrl(body, "seoImage", false);
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean")
      throw new HttpError(
        400,
        "Choose whether the category is shown in the store",
      );
    fields.isActive = body.isActive;
  }
  if (!partial) {
    const supplied = text(body, "slug", { max: 60 }).toLowerCase();
    fields.slug = supplied || slugify(fields.name!);
    if (!categorySlug.test(fields.slug))
      throw new HttpError(
        400,
        "The web address name can use only lowercase letters, numbers and hyphens, such as dairy-eggs",
      );
  }
  return fields;
}
const objectId = /^[a-f\d]{24}$/i;
/**
 * A database ID from an address or a form, always in small letters: MongoDB reads "AB" and "ab" as the same ID, so
 * anything counted or compared by ID must see one spelling.
 */
export function id(value: unknown, label: string) {
  // A malformed ID almost always comes from an old or mistyped link, so say what the person would see.
  if (typeof value !== "string" || !objectId.test(value))
    throw new HttpError(400, `We couldn't find that ${thingName(label)}`);
  return value.toLowerCase();
}
/**
 * Cart lines: one per selling option, duplicates merged, prices never read from the client. A line without a variantId
 * (a page from before options existed) means the product's first option, whose ID is the product's own.
 */
export function cartItems(body: unknown) {
  bodyObject(body);
  if (!Array.isArray(body.items) || body.items.length === 0)
    throw new HttpError(400, "Your cart is empty");
  if (body.items.length > 50)
    throw new HttpError(
      400,
      "An order can contain at most 50 different products",
    );
  const lines = new Map<string, { productId: string; variantId: string; quantity: number }>();
  for (const line of body.items) {
    if (!line || typeof line !== "object")
      throw new HttpError(400, "Each item needs a product and a quantity");
    const { productId: product, variantId: variant, quantity } = line as Body;
    const productId = id(product, "productId").toLowerCase();
    const variantId = variant === undefined ? productId : id(variant, "Selling option").toLowerCase();
    if (
      typeof quantity !== "number" ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 999
    )
      throw new HttpError(
        400,
        "Quantities must be whole numbers from 1 to 999",
      );
    const merged = lines.get(`${productId}:${variantId}`) ?? { productId, variantId, quantity: 0 };
    merged.quantity += quantity;
    lines.set(`${productId}:${variantId}`, merged);
  }
  if (
    [...lines.values()].some(
      ({ quantity }) => quantity > orderLimits.maxPerProduct,
    )
  )
    throw new HttpError(
      400,
      `You can order up to ${orderLimits.maxPerProduct} of each product`,
    );
  return [...lines.values()];
}
// The storefront's random ID for one checkout attempt (the Idempotency-Key header). Optional.
export function checkoutKey(value: unknown) {
  if (value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^[\w-]{16,100}$/.test(value))
    throw new HttpError(
      400,
      "We couldn\x27t place this order. Please refresh the page and try again.",
    );
  return value;
}
export function newOrder(body: unknown) {
  const items = cartItems(body);
  const input = body as Body;
  const addressId = id(input.addressId, "Delivery address");
  if (input.paymentMethod !== "cash")
    throw new HttpError(
      400,
      "Payment on delivery is the only payment method available right now",
    );
  return {
    items,
    addressId,
    paymentMethod: "cash" as const,
    deliveryInstructions: text(input, "deliveryInstructions", { max: 500 }),
  };
}
type Choice<T extends readonly string[]> = T[number];
function choice<T extends readonly string[]>(
  body: Body,
  key: string,
  options: T,
  message: string,
): Choice<T> {
  const value = body[key];
  if (typeof value !== "string" || !options.includes(value))
    throw new HttpError(400, message);
  return value as Choice<T>;
}
function region(body: Body) {
  const value = text(body, "region", { required: true });
  if (!regions.includes(value))
    throw new HttpError(400, "Select a valid Ghana region");
  return value;
}
// Applicants must be adults; the upper bound only catches typos in the year.
function dateOfBirth(body: Body) {
  const raw = text(body, "dateOfBirth", { required: true, max: 10 });
  const value = new Date(`${raw}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(value.getTime()))
    throw new HttpError(400, "Please enter a valid date of birth");
  const today = new Date();
  const age =
    today.getUTCFullYear() -
    value.getUTCFullYear() -
    (today <
    new Date(
      Date.UTC(today.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
    )
      ? 1
      : 0);
  if (age < 18)
    throw new HttpError(400, "Delivery partners must be at least 18 years old");
  if (age > 80) throw new HttpError(400, "Please check the date of birth");
  return value;
}
/** The same number however it was typed: 055 123 4567 is +233551234567 (the last nine digits are the same). */
const samePhone = (one: string, other: string) =>
  one.replace(/\D/g, "").slice(-9) === other.replace(/\D/g, "").slice(-9);
/** Someone else must be reachable when the rider isn't. */
export function contactIsSomeoneElse(ownPhone: string, contactPhone: string) {
  if (samePhone(ownPhone, contactPhone))
    throw new HttpError(
      400,
      "The emergency contact needs a different phone number from yours",
    );
}
function emergencyContact(body: Body) {
  const name = text(body, "emergencyContactName", { required: true });
  const contactPhone = phone(body, true, "emergencyContactPhone");
  return { name, phone: contactPhone };
}
// Everything an applicant fills in. Status, approval and review fields are never read from the body.
export function deliveryApplication(body: unknown) {
  bodyObject(body);
  const transportType = choice(
    body,
    "transportType",
    TRANSPORT_TYPES,
    "Choose a means of transport",
  );
  const motorised = MOTORISED.includes(transportType);
  const ownPhone = phone(body, true);
  const fields = {
    fullName: text(body, "fullName", { required: true }),
    email: email(body),
    phone: ownPhone,
    dateOfBirth: dateOfBirth(body),
    region: region(body),
    city: text(body, "city", { required: true }),
    address: text(body, "address", { required: true, max: 200 }),
    digitalAddress: text(body, "digitalAddress", { max: 40 }).toUpperCase(),
    transportType,
    vehicleType: text(body, "vehicleType", { required: motorised, max: 80 }),
    vehicleRegistration: text(body, "vehicleRegistration", {
      required: motorised,
      max: 30,
    }).toUpperCase(),
    licenseNumber: text(body, "licenseNumber", {
      required: motorised,
      max: 40,
    }).toUpperCase(),
    idType: choice(body, "idType", ID_TYPES, "Choose an ID type"),
    idNumber: text(body, "idNumber", { required: true, max: 40 }).toUpperCase(),
    emergencyContact: emergencyContact(body),
    availability: choice(
      body,
      "availability",
      AVAILABILITY,
      "Choose when you are available",
    ),
    notes: text(body, "notes", { max: 500 }),
  };
  contactIsSomeoneElse(ownPhone, fields.emergencyContact.phone);
  return fields;
}
// What an approved partner may change themselves. Identity, vehicle and status stay with management.
export function partnerProfile(body: unknown) {
  bodyObject(body);
  const fields: Record<string, unknown> = {};
  if (body.phone !== undefined) fields.phone = phone(body, true);
  if (body.region !== undefined) fields.region = region(body);
  if (body.city !== undefined)
    fields.city = text(body, "city", { required: true });
  if (body.address !== undefined)
    fields.address = text(body, "address", { required: true, max: 200 });
  if (body.digitalAddress !== undefined)
    fields.digitalAddress = text(body, "digitalAddress", {
      max: 40,
    }).toUpperCase();
  if (body.availability !== undefined)
    fields.availability = choice(
      body,
      "availability",
      AVAILABILITY,
      "Choose when you are available",
    );
  if (
    body.emergencyContactName !== undefined ||
    body.emergencyContactPhone !== undefined
  )
    fields.emergencyContact = emergencyContact(body);
  if (!Object.keys(fields).length)
    throw new HttpError(400, "There are no changes to save");
  return fields;
}
export function review(body: unknown) {
  bodyObject(body);
  const rating = body.rating;
  if (
    typeof rating !== "number" ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5
  )
    throw new HttpError(400, "Choose a rating from 1 to 5 stars");
  return { rating, comment: text(body, "comment", { max: 1000 }) };
}
export function location(body: unknown) {
  bodyObject(body);
  const { lat, lng } = body;
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  )
    throw new HttpError(
      400,
      "We couldn\x27t read your location. Please try again.",
    );
  return { lat, lng };
}
