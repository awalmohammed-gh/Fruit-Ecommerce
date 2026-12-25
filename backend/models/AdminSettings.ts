/** Platform operator accounts and personal preferences. The environment-backed super admin retains its legacy record. */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { platformPermissions } from '../config/platformPermissions.js';

// Which admin notices appear in the bell (services/notifications.ts ADMIN_ALERTS). All on unless turned off.
export const ADMIN_ALERT_KEYS = ['newOrders', 'lowStock', 'deliveryApplications', 'failedDeliveries', 'systemAlerts'] as const;
export type AdminAlertKey = typeof ADMIN_ALERT_KEYS[number];
export const DEFAULT_LOW_STOCK = 10;
export const MAX_LOW_STOCK = 100_000;
const notifications = new mongoose.Schema(
  Object.fromEntries(ADMIN_ALERT_KEYS.map((key) => [key, { type: Boolean, default: true }])) as Record<AdminAlertKey, { type: BooleanConstructor; default: true }>,
  { _id: false },
);

// Personal settings belong to the configured admin, never to the storefront content document.
const preferences = new mongoose.Schema({
  appearance: { type: String, enum: ['light', 'dark', 'system'], default: 'light' },
  sidebar: { type: String, enum: ['expanded', 'collapsed'], default: 'expanded' },
  tableDensity: { type: String, enum: ['comfortable', 'compact'], default: 'comfortable' },
  pageSize: { type: Number, enum: [10, 20, 50, 100], default: 20 },
  dateFormat: { type: String, enum: ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'], default: 'DD/MM/YYYY' },
  timeFormat: { type: String, enum: ['12-hour', '24-hour'], default: '24-hour' },
  currencyDisplay: { type: String, enum: ['symbol', 'code'], default: 'symbol' },
  // Products with fewer units count as low stock, on every screen and for low-stock notices.
  lowStockThreshold: { type: Number, default: DEFAULT_LOW_STOCK, min: 1, max: MAX_LOW_STOCK, validate: Number.isInteger },
  notifications: { type: notifications, default: () => ({}) },
}, { _id: false });
const schema = new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  fullName: { type: String, default: 'GreenFarm Admin', maxlength: 100 },
  phone: { type: String, default: '', maxlength: 25 },
  avatar: { type: String, default: '', maxlength: 2048 },
  isActive: { type: Boolean, default: true },
  lastLoginAt: { type: Date, default: null },
  passwordHash: { type: String, default: '', select: false },
  bootstrapVersion: { type: String, required: true },
  // Only the super-admin provisioning path sets this marker. Old settings rows cannot sign in on their own.
  managed: { type: new mongoose.Schema({
    permissions: { type: [{ type: String, enum: platformPermissions }], default: [] },
    tokenVersion: { type: Number, default: 0, required: true },
    mustChangePassword: { type: Boolean, default: true, required: true },
  }, { _id: false }) },
  // The second sign-in step (services/twoStep.ts says what each field is). Missing until an administrator starts it.
  twoStep: { type: new mongoose.Schema({
    secret: { type: String, required: true },
    boundTo: { type: String, required: true },
    enabledAt: { type: Date, default: null },
    lastStep: { type: Number, default: 0 },
    backupCodes: { type: [String], default: [] },
    noticedFor: { type: String, default: null },
  }, { _id: false }), select: false },
  preferences: { type: preferences, default: () => ({}) },
}, { timestamps: true, optimisticConcurrency: true });
export type AdminSettingsData = InferSchemaType<typeof schema>;
export type AdminSettingsDocument = HydratedDocument<AdminSettingsData>;
export default mongoose.model('AdminSettings', schema);
