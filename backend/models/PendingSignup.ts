import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';

/**
 * A sign-up waiting for its email code. The customer account (User) is only created once the code from the email
 * is entered, so every account belongs to someone who can read mail at its address.
 *
 * One record per address: signing up again, or asking for a new code, replaces the code (and the details). The
 * password is stored already hashed (bcrypt) and the code only as a keyed hash (services/signUpVerification.ts).
 * A code expires after expiresAt and allows a few wrong tries (attempts). MongoDB removes records a day after they
 * expire, so an abandoned sign-up leaves nothing behind.
 */
const schema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  fullName: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, trim: true, default: '', maxlength: 25 },
  passwordHash: { type: String, required: true, select: false },
  codeHash: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true },
  attempts: { type: Number, default: 0 },
  // When the latest code was emailed, for the wait before another can be sent.
  sentAt: { type: Date, required: true },
}, { timestamps: true });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export type PendingSignupDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('PendingSignup', schema);
