/**
 * A customer's saved delivery addresses. Module: customer accounts and checkout.
 * Each address belongs to one User through `user` (indexed), and every query in addressController filters by
 * the signed-in user, so customers never see each other's addresses.
 * Addresses are customer-owned, not vendor-owned. At checkout the address is copied into the order, so later
 * edits don't change past orders. Delivery partners and platform admins see that copy; the vendor order
 * view leaves it out.
 * safeAddress() removes the owner reference and adds isDefault (from User.defaultAddress) for API responses.
 */
import mongoose, {
  type HydratedDocument,
  type InferSchemaType,
} from "mongoose";
import { regions } from "../config/regions.js";
const schema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    label: { type: String, required: true, trim: true, maxlength: 60 },
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 25 },
    addressLine1: { type: String, required: true, trim: true, maxlength: 200 },
    addressLine2: { type: String, trim: true, default: "", maxlength: 200 },
    city: { type: String, required: true, trim: true, maxlength: 100 },
    region: { type: String, required: true, enum: regions },
    digitalAddress: { type: String, trim: true, default: "", maxlength: 40 },
    landmark: { type: String, trim: true, default: "", maxlength: 200 },
    country: { type: String, trim: true, default: "Ghana", maxlength: 100 },
  },
  { timestamps: true },
);
export type AddressDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export function safeAddress(
  address: AddressDocument,
  defaultAddress: mongoose.Types.ObjectId | null | undefined,
) {
  const { user: _owner, __v: _version, ...fields } = address.toObject();
  return {
    ...fields,
    isDefault: String(address._id) === String(defaultAddress),
  };
}
export default mongoose.model("Address", schema);
