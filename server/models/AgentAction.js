import mongoose from 'mongoose';

/**
 * What the agent API (server/utils/agentApi.js) did, plus its per-application
 * decision locks. One small collection for both, because both are keyed by a
 * Gomry application id and neither is read by anything else.
 *
 *  - kind 'decision': one row per approve/reject request — the audit trail, and
 *    the window the hourly rate limit counts. Carries ids, verdicts and flags
 *    only: never an email, phone, LinkedIn URL, photo or the API key.
 *  - kind 'lock': held while one decision talks to Gomry, so a client retrying a
 *    slow request cannot approve the same person twice (and have Gomry mail them
 *    twice). Expires on its own if a function dies holding it.
 *  - kind 'photo-link': one row per photo link handed out. The link redirects
 *    to the applicant's LinkedIn profile, so each one is a disclosure worth
 *    recording; the row itself holds only the application id.
 *
 * Guarded registration so the Vercel function can import it next to its own
 * inline schemas without a double-registration error.
 */
const schema = new mongoose.Schema({
  kind: { type: String, enum: ['decision', 'lock', 'photo-link'], required: true },
  applicationId: { type: String, required: true },
  action: { type: String, enum: ['approve', 'reject', null], default: null },
  result: { type: String, default: null },
  httpStatus: { type: Number, default: null },
  notifyApplicant: { type: Boolean, default: null },
  photo: { type: String, enum: ['bytes', 'url', 'drop', null], default: null },
  durationMs: { type: Number, default: null },
  // The decision finished after the caller was told 504; result is its real end.
  late: { type: Boolean, default: null },
  token: { type: String, default: null },
  lockedUntil: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
}, { timestamps: true, collection: 'agent_actions' });

schema.index({ kind: 1, applicationId: 1 }, { unique: true, partialFilterExpression: { kind: 'lock' } });
schema.index({ kind: 1, createdAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.AgentAction || mongoose.model('AgentAction', schema);

/**
 * One row per application the agent API moved to Accepted (or found accepted
 * with no member yet): what the agent asked for, so a retry can finish the
 * steps a slow or killed request left undone without guessing.
 *
 *  - notifyApplicant: whether the member gets the welcome email. false also
 *    keeps the Gomry webhook and `sync:gomry --notify` from mailing them.
 *  - profileId: the member profile this approval made or completed. A retry
 *    that finds it deleted leaves it deleted (an admin removed it).
 *  - alreadyMember: the applicant was a member before this application, so it
 *    was accepted silently and nothing else was done.
 *
 * Written before Gomry is called, so it exists even if the request dies after
 * Gomry moved the application. Never holds contact details.
 */
const approvalSchema = new mongoose.Schema({
  applicationId: { type: String, required: true, unique: true },
  notifyApplicant: { type: Boolean, required: true },
  profileId: { type: mongoose.Schema.Types.ObjectId, default: null },
  alreadyMember: { type: Boolean, default: false },
}, { timestamps: true, collection: 'agent_approvals' });

approvalSchema.index({ notifyApplicant: 1 });

export const AgentApproval = mongoose.models.AgentApproval || mongoose.model('AgentApproval', approvalSchema);

/**
 * A LinkedIn photo handed over by the agent's browser (POST
 * /api/agent/applications/:id/photo-link, then /agent-photo.html). The
 * token is the only credential the browser side has: one application, one
 * photo, 30 minutes. Only its hash is stored.
 *
 *  - slug: the applicant's LinkedIn profile, so a photo taken from someone
 *    else's page is refused.
 *  - photo: the image (a data URL), once dropped. Kept a day, until approval
 *    uses it (appliedAt).
 *  - keyId: a fingerprint of the API key that made the link. Rotating the key
 *    voids the link and its photo.
 */
const photoDropSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true },
  applicationId: { type: String, default: null, index: true },
  profileId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  slug: { type: String, required: true },
  keyId: { type: String, required: true },
  photo: { type: String, default: null },
  droppedAt: { type: Date, default: null },
  appliedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true },
}, { timestamps: true, collection: 'agent_photo_drops' });

photoDropSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AgentPhotoDrop = mongoose.models.AgentPhotoDrop || mongoose.model('AgentPhotoDrop', photoDropSchema);
