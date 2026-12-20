/**
 * Global product categories. Module: catalogue.
 * Categories belong to the whole marketplace and have no vendorId: every vendor lists into the same set, so
 * customers browse one set of departments. Only platform admins with the categories:manage permission can
 * change them (routes/categoryRoutes.ts); the storefront reads the public list.
 * Products refer to a category by its slug, which is why the slug can't change after creation.
 * `subcategories` holds only what administrators added or changed; the built-in ones are in config/productTypes.ts and
 * services/productTypes.ts lays these over them.
 * The SEO fields, when set, replace the name, description and image in search results and sharing previews.
 */
import mongoose, {
  type HydratedDocument,
  type InferSchemaType,
} from "mongoose";
import { categorySlug, slugify } from "./Product.js";

export { slugify };

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    // Products reference categories by slug, so it never changes after creation.
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 60,
      match: categorySlug,
      immutable: true,
    },
    image: { type: String, trim: true, default: "", maxlength: 2048 },
    description: { type: String, trim: true, default: "", maxlength: 300 },
    isActive: { type: Boolean, default: true },
    // Subcategory codes are permanent, because product types refer to them. Never removed, only switched off.
    subcategories: {
      type: [new mongoose.Schema({
        code: { type: String, required: true, maxlength: 60, match: categorySlug },
        name: { type: String, required: true, trim: true, maxlength: 60 },
        isActive: { type: Boolean, default: true },
        sortOrder: { type: Number, default: 0, min: 0, max: 100_000 },
      }, { _id: false })],
      default: undefined,
    },
    // Optional search-engine and sharing overrides; empty means the name, description and image are used.
    seoTitle: { type: String, trim: true, default: "", maxlength: 70 },
    seoDescription: { type: String, trim: true, default: "", maxlength: 160 },
    seoImage: { type: String, trim: true, default: "", maxlength: 2048 },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

export type CategoryDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model("Category", schema);
