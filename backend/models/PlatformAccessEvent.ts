/** Super-admin history for changes to privileged accounts. Records identifiers and actions without credentials. */
import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  actorEmail: { type: String, required: true },
  operatorId: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminSettings', required: true },
  action: { type: String, enum: ['created', 'changed', 'credentials-reset', 'sessions-revoked'], required: true },
}, { timestamps: { updatedAt: false }, versionKey: false });

export default mongoose.model('PlatformAccessEvent', schema);
