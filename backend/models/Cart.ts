/**
 * A customer's cart: which selling option of which product, and how many. One line per option, so a 5kg bag and a 25kg
 * bag of the same rice are separate lines. A line from before options existed has no `variant`: it means the product's
 * first option, whose ID is the product's own (models/productOptions.ts).
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { orderLimits } from '../config/orderLimits.js';

const line = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  variant: { type: mongoose.Schema.Types.ObjectId },
  quantity: { type: Number, required: true, min: 1, max: orderLimits.maxPerProduct, validate: Number.isInteger },
}, { _id: false });

// Persist only ownership, product and option references and quantities. Prices always come from Product.
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  items: { type: [line], default: [], validate: (items: unknown[]) => items.length <= 50 },
}, { timestamps: true, optimisticConcurrency: true });

export type CartDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('Cart', schema);
