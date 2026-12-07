import mongoose from 'mongoose';

/**
 * One collection for the free Render WhatsApp sender.
 *
 * It holds three kinds of documents:
 * - job:     one queued group-invite DM per approved member
 * - auth:    Baileys credentials and signal keys, so the sender can sleep on
 *            Render's free tier and reconnect without a new QR scan
 * - pairing: short-lived pairing state shown by the sender's /pair page
 *
 * Keeping auth and jobs together is deliberate: the sender is a tiny separate
 * service, and one collection is enough for it to wake, reconnect, drain the
 * queue, and go back to sleep.
 */
const whatsAppSenderSchema = new mongoose.Schema({
  kind: {
    type: String,
    enum: ['job', 'auth', 'pairing'],
    required: true,
    index: true,
  },
  // Auth documents only: "creds" or "<signal-type>-<id>".
  key: {
    type: String,
    default: null,
  },
  // Auth/pairing payload. Auth values are BufferJSON strings; never log them.
  value: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  // Job documents only.
  profileId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'CommunityProfile',
    default: null,
  },
  email: {
    type: String,
    lowercase: true,
    trim: true,
    default: null,
  },
  firstName: {
    type: String,
    trim: true,
    default: '',
  },
  // Digits only, full international format. Validated before enqueueing.
  phone: {
    type: String,
    default: null,
  },
  text: {
    type: String,
    default: null,
  },
  status: {
    type: String,
    enum: ['pending', 'sending', 'sent', 'failed', 'skipped'],
    default: 'pending',
  },
  attempts: {
    type: Number,
    default: 0,
  },
  lastError: {
    type: String,
    default: null,
  },
  lockedAt: {
    type: Date,
    default: null,
  },
  nextAttemptAt: {
    type: Date,
    default: null,
  },
  sentAt: {
    type: Date,
    default: null,
  },
  expiresAt: {
    type: Date,
    default: null,
  },
}, {
  timestamps: true,
  collection: 'whatsapp_sender',
});

whatsAppSenderSchema.index(
  { kind: 1, key: 1 },
  { unique: true, partialFilterExpression: { key: { $type: 'string' } } },
);
whatsAppSenderSchema.index(
  { kind: 1, profileId: 1 },
  { unique: true, partialFilterExpression: { kind: 'job', profileId: { $type: 'objectId' } } },
);
whatsAppSenderSchema.index({ kind: 1, status: 1, createdAt: 1 });

const WhatsAppSender = mongoose.models.WhatsAppSender
  || mongoose.model('WhatsAppSender', whatsAppSenderSchema);

export default WhatsAppSender;
