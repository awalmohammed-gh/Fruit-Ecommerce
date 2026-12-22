/**
 * Customer accounts, the one marketplace identity for shoppers and seller staff. Module: customer accounts.
 * A seller's owner or staff member is an ordinary User. Their access to a vendor comes from VendorMembership,
 * not from a field here, so one person can shop and work for several vendors with a single sign-in.
 * Fields: email is unique and stored lower-case; password is hashed in pre-save and never selected unless asked
 * for; tokenVersion is increased to end every session (password change, suspension); addressRevision is
 * increased on address changes so two concurrent requests can't both set a default address.
 * The "admin" role value is legacy and grants nothing: admin access uses AdminSettings and its own cookie
 * (middleware/auth.ts). safeUser() is the only shape of a user that is sent to the browser.
 * Seller onboarding redesign: emailVerifiedAt is when the account proved it can read mail at its address, either by
 * the sign-up code (controllers/signUpController.ts) or by the code the seller application sends to older accounts
 * (controllers/sellerApplicationController.ts). It is never set from a request body.
 */
import mongoose, {
  type HydratedDocument,
  type InferSchemaType,
} from "mongoose";
import bcrypt from "bcryptjs";
const notifications = new mongoose.Schema(
  {
    order: { type: Boolean, default: true },
    account: { type: Boolean, default: true },
    promotion: { type: Boolean, default: true },
    system: { type: Boolean, default: true },
    // New products from stores the customer follows (services/followers.ts). Off until the customer turns it on.
    followedStores: { type: Boolean, default: false },
  },
  { _id: false },
);
const preferences = new mongoose.Schema(
  {
    productSort: {
      type: String,
      enum: ["newest", "rating", "price_asc", "price_desc", "name"],
      default: "newest",
    },
    notifications: { type: notifications, default: () => ({}) },
  },
  { _id: false },
);
const schema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    phone: { type: String, trim: true, default: "", maxlength: 25 },
    emailVerifiedAt: Date,
    password: { type: String, required: true, select: false },
    avatar: { type: String, default: "", maxlength: 2048 },
    preferences: { type: preferences, default: () => ({}) },
    role: { type: String, enum: ["user", "admin"], default: "user" },
    isActive: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0, select: false },
    defaultAddress: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Address",
      default: null,
    },
    addressRevision: { type: Number, default: 0, select: false },
  },
  { timestamps: true, optimisticConcurrency: true },
);
// $locals.passwordHashed: the password is already a bcrypt hash (a sign-up confirmed by email keeps only the hash).
schema.pre("save", async function () {
  if (this.isModified("password") && !this.$locals.passwordHashed)
    this.password = await bcrypt.hash(this.password, 12);
});
export type UserDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export function safeUser(user: UserDocument) {
  return {
    _id: user._id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    avatar: user.avatar,
    role: user.role,
    isActive: user.isActive,
    preferences: user.preferences,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
export default mongoose.model("User", schema);
