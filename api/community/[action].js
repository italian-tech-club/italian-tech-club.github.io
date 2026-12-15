import mongoose from 'mongoose';
import crypto from 'crypto';
import MarketingDelivery from '../../server/models/MarketingDelivery.js';
import AgentAction, { AgentApproval, AgentPhotoDrop } from '../../server/models/AgentAction.js';
import { recordConversion, recordCampaignUnsubscribe } from '../../server/utils/marketingAnalytics.js';
// Pure fetch/mapping helpers — no mongoose, so importing them here cannot
// collide with this file's own model registrations.
import {
  profileFromApplication,
  isNycApplication,
  getApplication,
  addContactsToNycList,
  acceptedApplicationForContact,
  normalizeApplicationDelivery,
  normalizeContactDelivery,
  APPROVED_LIST_ID,
  listApplications,
  reviewFromApplication,
  setOneApplicationStatus,
  APPLICATION_STATUSES,
  NYC_HUB,
  plainAnswer,
} from '../../server/utils/gomry.js';
import { resolveProfilePhoto, photoUpdate } from '../../server/utils/profilePhoto.js';
import { sendMemberWelcome } from '../../server/utils/memberWelcome.js';
import { queueGroupInviteDm, startInviteSender } from '../../server/utils/whatsapp.js';
import { createAgentApi } from '../../server/utils/agentApi.js';
import { createJobsApi } from '../../server/utils/jobsApi.js';
// Registers only the Job and JobAsk models, which this file doesn't declare.
import Job, { JobAsk } from '../../server/models/Job.js';
import {
  pickCampaignFields, audienceCounts, campaignFacts, renderForRecipient,
  sendCampaign, sendCampaignTest, PREVIEW_RECIPIENT,
} from '../../server/utils/marketingCampaign.js';

/**
 * Consolidated community API. Vercel Hobby caps a deployment at 12 serverless
 * functions, so all community endpoints share this one dynamic route:
 *   GET    /api/community/profiles          (gated: full for members, teaser for visitors)
 *   POST   /api/community/submit
 *   GET|POST|PUT|DELETE /api/community/manage
 *   GET|DELETE /api/community/session       (member session check / sign-out)
 *   GET|POST /api/community/connect         (double-opt-in member intros)
 *   POST   /api/community/view              (profile view tracking, member only)
 *   GET    /api/community/card              (public: shareable member card)
 *   POST   /api/community/claim-request
 *   GET|POST /api/community/unsubscribe     (public; per-member token in ?u=)
 *   GET|POST /api/community/admin           (admin session required)
 *   GET|POST /api/community/marketing       (admin session required; broadcast campaigns)
 *   GET|POST /api/community/gomry-admin     (admin session required; Gomry application queue)
 *   POST   /api/community/gomry-webhook     (Gomry deliveries; shared secret in ?secret=)
 *   GET|POST /api/community/agent           (the agent API; vercel.json rewrites /api/agent/applications/* here)
 *   GET|POST|PUT /api/community/jobs        (the job board; ?id= and ?op= pick the operation)
 * The segment after /community/ arrives as req.query.action.
 * (Mirror of server/routes/community.js used by the local express server.)
 */

// MongoDB connection caching for serverless
let cachedConnection = null;

async function connectDB() {
  if (cachedConnection) {
    return cachedConnection;
  }

  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is not defined');
  }

  cachedConnection = await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
  });

  return cachedConnection;
}

// Schema definitions (must match server/models/*)
const ROLE_OPTIONS = ['founder', 'engineer', 'investor', 'innovator', 'tech-enthusiast', 'researcher'];
const LOOKING_FOR_OPTIONS = ['cofounder', 'hiring', 'job', 'investors', 'beta-users', 'mentor'];

const communityProfileSchema = new mongoose.Schema({
  firstName: { type: String, required: true, trim: true, maxlength: 50 },
  lastName: { type: String, required: true, trim: true, maxlength: 50 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  linkedIn: { type: String, trim: true, default: '' },
  profilePic: { type: String, default: null },
  profession: { type: String, required: true, trim: true, maxlength: 100 },
  company: { type: String, trim: true, maxlength: 100, default: '' },
  bio: { type: String, maxlength: 500, default: '' },
  roles: { type: [String], enum: ROLE_OPTIONS, default: [] },
  lookingFor: { type: [String], enum: LOOKING_FOR_OPTIONS, default: [] },
  openToConnect: { type: Boolean, default: true },
  memberNumber: { type: Number, default: null },
  viewCount: { type: Number, default: 0 },
  inviteCode: { type: String, default: null },
  cardSlug: { type: String, default: null },
  cardImage: { type: String, default: null },
  cardImageKey: { type: String, default: null },
  referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'CommunityProfile', default: null },
  status: { type: String, enum: ['unclaimed', 'pending', 'approved', 'inactive'], default: 'pending' },
  emailVerified: { type: Boolean, default: false },
  isFounder: { type: Boolean, default: false },
  seeded: { type: Boolean, default: false },
  claimed: { type: Boolean, default: false },
  claimedAt: { type: Date, default: null },
  lastClaimEmailAt: { type: Date, default: null },
  claimEmailCount: { type: Number, default: 0 },
  gdprConsent: { type: Boolean, default: false },
  marketingOptOut: { type: Boolean, default: false },
  marketingOptOutAt: { type: Date, default: null },
  unsubscribeToken: { type: String, default: null },
  lastMarketingEmailAt: { type: Date, default: null },
  marketingEmailCount: { type: Number, default: 0 },
  gomryApplicationId: { type: String, default: null },
  gomryContactId: { type: String, default: null },
  manageTokenHash: { type: String, default: null },
  manageTokenExpiry: { type: Date, default: null },
  pendingEmail: { type: String, lowercase: true, trim: true, default: null },
  pendingEmailTokenHash: { type: String, default: null },
  pendingEmailTokenExpiry: { type: Date, default: null },
}, {
  timestamps: true,
  collection: 'community_profiles',
});
communityProfileSchema.index({ memberNumber: 1 }, { unique: true, partialFilterExpression: { memberNumber: { $type: 'number' } } });
communityProfileSchema.index({ inviteCode: 1 }, { unique: true, partialFilterExpression: { inviteCode: { $type: 'string' } } });
communityProfileSchema.index({ cardSlug: 1 }, { unique: true, partialFilterExpression: { cardSlug: { $type: 'string' } } });
communityProfileSchema.index({ gomryApplicationId: 1 }, { unique: true, partialFilterExpression: { gomryApplicationId: { $type: 'string' } } });
communityProfileSchema.index({ unsubscribeToken: 1 }, { unique: true, partialFilterExpression: { unsubscribeToken: { $type: 'string' } } });

const emailClaimRequestSchema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 120 },
  currentEmail: { type: String, lowercase: true, trim: true, default: '' },
  requestedEmail: { type: String, required: true, lowercase: true, trim: true },
  message: { type: String, maxlength: 1000, default: '' },
  candidateProfileId: { type: mongoose.Schema.Types.ObjectId, ref: 'CommunityProfile', default: null },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  resolvedAt: { type: Date, default: null },
}, {
  timestamps: true,
  collection: 'email_claim_requests',
});

const adminSessionSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true },
  email: { type: String, required: true, lowercase: true },
  expiresAt: { type: Date, required: true },
}, {
  timestamps: true,
  collection: 'admin_sessions',
});
adminSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const memberSessionSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true },
  profileId: { type: mongoose.Schema.Types.ObjectId, ref: 'CommunityProfile', required: true },
  email: { type: String, required: true, lowercase: true },
  expiresAt: { type: Date, required: true },
}, {
  timestamps: true,
  collection: 'member_sessions',
});
memberSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
memberSessionSchema.index({ profileId: 1 });

const connectRequestSchema = new mongoose.Schema({
  fromProfileId: { type: mongoose.Schema.Types.ObjectId, ref: 'CommunityProfile', required: true },
  toProfileId: { type: mongoose.Schema.Types.ObjectId, ref: 'CommunityProfile', required: true },
  message: { type: String, maxlength: 500, default: '' },
  status: { type: String, enum: ['pending', 'accepted', 'declined'], default: 'pending' },
  decisionTokenHash: { type: String, default: null },
  decisionTokenExpiry: { type: Date, default: null },
  resolvedAt: { type: Date, default: null },
}, {
  timestamps: true,
  collection: 'connect_requests',
});
connectRequestSchema.index({ fromProfileId: 1, status: 1 });
connectRequestSchema.index({ toProfileId: 1, status: 1 });

const profileViewSchema = new mongoose.Schema({
  profileId: { type: mongoose.Schema.Types.ObjectId, ref: 'CommunityProfile', required: true },
  viewerProfileId: { type: mongoose.Schema.Types.ObjectId, ref: 'CommunityProfile', required: true },
  day: { type: String, required: true }, // YYYY-MM-DD
  viewedAt: { type: Date, default: Date.now },
}, {
  collection: 'profile_views',
});
profileViewSchema.index({ profileId: 1, viewerProfileId: 1, day: 1 }, { unique: true });
profileViewSchema.index({ profileId: 1, viewedAt: 1 });

const counterSchema = new mongoose.Schema({
  _id: { type: String },
  seq: { type: Number, default: 0 },
}, {
  collection: 'counters',
});

const gomryWebhookEventSchema = new mongoose.Schema({
  channel: { type: String, enum: ['application', 'contact', 'unknown'], default: 'unknown', index: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  headers: { type: mongoose.Schema.Types.Mixed, default: {} },
  applicationId: { type: String, default: null, index: true },
  contactId: { type: String, default: null, index: true },
  status: { type: String, default: null },
  processedAt: { type: Date, default: null },
  processError: { type: String, default: null },
}, {
  timestamps: true,
  collection: 'gomry_webhook_events',
});
gomryWebhookEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

// Marketing campaigns (must match server/models/MarketingCampaign.js).
const marketingCampaignSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  subject: { type: String, required: true, trim: true, maxlength: 200 },
  preheader: { type: String, trim: true, maxlength: 200, default: '' },
  eyebrow: { type: String, trim: true, maxlength: 60, default: '' },
  headline: { type: String, trim: true, maxlength: 140, default: '' },
  body: { type: String, default: '' },
  signoff: { type: String, maxlength: 300, default: '' },
  ctaLabel: { type: String, trim: true, maxlength: 60, default: '' },
  ctaUrl: { type: String, trim: true, maxlength: 500, default: '' },
  eventId: { type: mongoose.Schema.Types.ObjectId, default: null },
  promoTitle: { type: String, trim: true, maxlength: 80, default: '' },
  promoCode: { type: String, trim: true, maxlength: 60, default: '' },
  promoNote: { type: String, trim: true, maxlength: 200, default: '' },
  audience: { type: String, enum: ['all', 'claimed', 'unclaimed', 'approved'], default: 'all' },
  conversionGoal: { type: String, enum: ['none', 'registration', 'profile_claim'], default: 'none' },
  status: { type: String, enum: ['draft', 'sent'], default: 'draft' },
  lastSentAt: { type: Date, default: null },
  analyticsSyncedAt: { type: Date, default: null },
  sentCount: { type: Number, default: 0 },
  failedCount: { type: Number, default: 0 },
  recipients: {
    type: [new mongoose.Schema({
      profileId: { type: mongoose.Schema.Types.ObjectId, required: true },
      email: { type: String, required: true, lowercase: true },
      sentAt: { type: Date, default: Date.now },
    }, { _id: false })],
    default: [],
  },
}, {
  timestamps: true,
  collection: 'marketing_campaigns',
});

// Read-only mirror of server/models/Event.js: a campaign borrows an event's
// poster and facts, and never writes one back.
const marketingEventSchema = new mongoose.Schema({
  title: String,
  date: String,
  time: String,
  location: String,
  link: String,
  poster: String,
}, { collection: 'events', strict: false });

// Mirror of server/models/WhatsAppSender.js: one collection for queued invite
// DMs and the sender's Baileys auth state.
const whatsAppSenderSchema = new mongoose.Schema({
  kind: { type: String, enum: ['job', 'auth', 'pairing'], required: true, index: true },
  key: { type: String, default: null },
  value: { type: mongoose.Schema.Types.Mixed, default: null },
  profileId: { type: mongoose.Schema.Types.ObjectId, default: null },
  email: { type: String, lowercase: true, trim: true, default: null },
  firstName: { type: String, trim: true, default: '' },
  phone: { type: String, default: null },
  text: { type: String, default: null },
  status: { type: String, enum: ['pending', 'sending', 'sent', 'failed', 'skipped'], default: 'pending' },
  attempts: { type: Number, default: 0 },
  lastError: { type: String, default: null },
  lockedAt: { type: Date, default: null },
  nextAttemptAt: { type: Date, default: null },
  sentAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
}, { timestamps: true, collection: 'whatsapp_sender' });
whatsAppSenderSchema.index({ kind: 1, key: 1 }, { unique: true, partialFilterExpression: { key: { $type: 'string' } } });
whatsAppSenderSchema.index({ kind: 1, profileId: 1 }, { unique: true, partialFilterExpression: { kind: 'job', profileId: { $type: 'objectId' } } });
whatsAppSenderSchema.index({ kind: 1, status: 1, createdAt: 1 });

const CommunityProfile = mongoose.models.CommunityProfile || mongoose.model('CommunityProfile', communityProfileSchema);
const MarketingCampaign = mongoose.models.MarketingCampaign || mongoose.model('MarketingCampaign', marketingCampaignSchema);
const Event = mongoose.models.Event || mongoose.model('Event', marketingEventSchema);
const EmailClaimRequest = mongoose.models.EmailClaimRequest || mongoose.model('EmailClaimRequest', emailClaimRequestSchema);
const AdminSession = mongoose.models.AdminSession || mongoose.model('AdminSession', adminSessionSchema);
const MemberSession = mongoose.models.MemberSession || mongoose.model('MemberSession', memberSessionSchema);
const ConnectRequest = mongoose.models.ConnectRequest || mongoose.model('ConnectRequest', connectRequestSchema);
const ProfileView = mongoose.models.ProfileView || mongoose.model('ProfileView', profileViewSchema);
const Counter = mongoose.models.Counter || mongoose.model('Counter', counterSchema);
const GomryWebhookEvent = mongoose.models.GomryWebhookEvent || mongoose.model('GomryWebhookEvent', gomryWebhookEventSchema);
const WhatsAppSender = mongoose.models.WhatsAppSender || mongoose.model('WhatsAppSender', whatsAppSenderSchema);

const MANAGE_TOKEN_TTL_MS = 60 * 60 * 1000; // 60 minutes
const EMAIL_CHANGE_TTL_MS = 60 * 60 * 1000; // 60 minutes
const APPROVAL_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days — sign-in link in the acceptance email
const MEMBER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const CONNECT_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_PENDING_CONNECTS = 3; // outgoing pending requests per member
const SITE_URL = process.env.SITE_URL || 'https://italiantechclubnyc.com';
const FROM_EMAIL = process.env.SPONSOR_FROM_EMAIL || 'ITC Website <onboarding@resend.dev>';
// Where new-application notifications are sent (the club's shared inbox).
const ADMIN_NOTIFY_EMAIL = process.env.ADMIN_NOTIFY_EMAIL || 'ciao@italiantechclubnyc.com';
const EDITABLE_FIELDS = ['firstName', 'lastName', 'linkedIn', 'profilePic', 'profession', 'company', 'bio', 'roles', 'lookingFor', 'openToConnect', 'cardImage', 'cardImageKey'];
const MEMBER_VIEW_FIELDS = 'firstName lastName linkedIn profilePic profession company bio isFounder roles lookingFor openToConnect memberNumber createdAt';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Defaults for the admin claim-email campaign (editable per-send in the UI).
const CLAIM_BUTTON_LABEL = 'Claim & Sign In';
const CLAIM_EMAIL_BATCH_SIZE = 100; // Resend batch endpoint hard limit
const DEFAULT_CLAIM_SUBJECT = 'Claim your Italian Tech Club profile 🇮🇹';
const DEFAULT_CLAIM_BODY = `Ciao {{firstName}}!

Your Italian Tech Club NYC profile is ready. We've set it up from our community roster — claim it to make it live, browse fellow members, and start connecting.

Click below to sign in and claim your profile. The link expires in 7 days.`;

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

// Split an array into chunks of at most `size`.
const chunk = (arr, size) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

async function nextSequence(name) {
  const doc = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { new: true, upsert: true },
  );
  return doc.seq;
}

async function sendMail(to, subject, { heading, intro, link, buttonLabel, replyTo }) {
  if (!process.env.RESEND_API_KEY) {
    console.warn('RESEND_API_KEY not set — email not sent:', subject);
    return false;
  }
  const html = `
    <h2>${heading}</h2>
    <p>${intro}</p>
    <p><a href="${link}" style="display:inline-block;padding:12px 24px;background:#0f172a;color:#ffffff;border-radius:9999px;text-decoration:none;font-weight:bold;">${buttonLabel}</a></p>
    <p style="color:#64748b;font-size:12px;">If the button doesn't work, copy this URL: ${link}</p>
    <p style="color:#64748b;font-size:12px;">If you didn't request this, you can safely ignore this email.</p>
  `;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM_EMAIL, to: [to], subject, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!response.ok) {
    console.error('Resend API error:', response.status, await response.text());
    return false;
  }
  return true;
}

// Send a fully-rendered HTML email (custom body, no fixed template). Used by the
// admin claim campaign. Never throws.
async function sendRawEmail(to, subject, html) {
  if (!process.env.RESEND_API_KEY) {
    console.warn('RESEND_API_KEY not set — email not sent:', subject);
    return false;
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM_EMAIL, to: [to], subject, html }),
    });
    if (!response.ok) {
      console.error('Resend API error:', response.status, await response.text());
      return false;
    }
    return true;
  } catch (e) {
    console.error('Resend exception:', e);
    return false;
  }
}

// Send many distinct emails in one Resend batch call (<=100 per request). Never
// throws; returns per-recipient ok flags.
async function sendEmailBatch(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return { ok: true, results: [] };
  if (!process.env.RESEND_API_KEY) {
    console.warn('RESEND_API_KEY not set — batch not sent:', messages.length);
    return { ok: false, results: messages.map((m) => ({ to: m.to, ok: false })) };
  }
  const payload = messages.map((m) => ({ from: FROM_EMAIL, to: [m.to], subject: m.subject, html: m.html }));
  try {
    const response = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      console.error('Resend batch API error:', response.status, await response.text());
      return { ok: false, results: messages.map((m) => ({ to: m.to, ok: false })) };
    }
    return { ok: true, results: messages.map((m) => ({ to: m.to, ok: true })) };
  } catch (e) {
    console.error('Resend batch exception:', e);
    return { ok: false, results: messages.map((m) => ({ to: m.to, ok: false })) };
  }
}

// Substitute campaign placeholders: {{firstName}}, {{lastName}}, {{link}}.
function fillTemplate(str, { firstName = '', lastName = '', link = '' } = {}) {
  return String(str ?? '')
    .split('{{firstName}}').join(firstName)
    .split('{{lastName}}').join(lastName)
    .split('{{link}}').join(link);
}

// Wrap an admin-authored body (plain text w/ newlines) + always append a claim button.
function campaignHtml({ bodyHtml, link, buttonLabel }) {
  const body = String(bodyHtml ?? '').replace(/\n/g, '<br/>');
  return `
    <div style="font-size:15px;line-height:1.6;">${body}</div>
    <p style="margin-top:24px;"><a href="${link}" style="display:inline-block;padding:12px 24px;background:#0f172a;color:#ffffff;border-radius:9999px;text-decoration:none;font-weight:bold;">${buttonLabel}</a></p>
    <p style="color:#64748b;font-size:12px;">If the button doesn't work, copy this URL: ${link}</p>
  `;
}

async function findProfileByToken(token) {
  if (!token) return null;
  return CommunityProfile.findOne({
    manageTokenHash: sha256(token),
    manageTokenExpiry: { $gt: new Date() },
  });
}

// Unsubscribe links are long-lived and land in inboxes, so the token is matched
// as stored rather than hashed — losing one costs an opt-out, not an account.
async function findByUnsubscribeToken(token) {
  const value = String(token || '').trim();
  if (!value || value === 'preview') return null;
  return CommunityProfile.findOne({ unsubscribeToken: value });
}

// g*******@gmail.com — enough for the unsubscribe page to say which address it
// is about, without printing the address to whoever opened the link.
function maskEmail(email) {
  const [user, domain] = String(email || '').split('@');
  if (!user || !domain) return '';
  return `${user[0]}${'*'.repeat(Math.max(user.length - 1, 3))}@${domain}`;
}

// Verify + claim a profile accessed via a valid magic link. Seeded-but-
// unconsented profiles become approved (consent recorded); new self-submissions
// ('pending') stay pending until an admin approves.
async function applyClaim(profile) {
  const firstClaim = !profile.claimed;
  let changed = false;
  if (!profile.emailVerified) { profile.emailVerified = true; changed = true; }
  if (!profile.claimed) { profile.claimed = true; profile.claimedAt = new Date(); changed = true; }
  if (profile.status === 'unclaimed') {
    profile.status = 'approved';
    profile.gdprConsent = true;
    changed = true;
  }
  if (changed) await profile.save();
  if (firstClaim) {
    await recordConversion({ Delivery: MarketingDelivery, profileId: profile._id, goal: 'profile_claim',
      occurredAt: profile.claimedAt, source: 'profile_claim', reference: `claim:${profile._id}` }).catch((error) => {
      console.error('Marketing claim attribution failed:', error.message);
    });
  }
}

// Mirrors the allowlist in /api/admin/auth — a member session only carries
// admin rights if its email is on it.
const ADMIN_EMAILS = [
  'giuseppe.concialdi@gmail.com',
  'noemi.gozzi@gmail.com',
  'enrico.fontana1997@gmail.com',
  'michela@tarantino.email',
  'nicole.bizzini@gmail.com',
];

// Admin access from the Authorization header. Either session type counts: an
// admin magic-link session, or a member session whose email is on the allowlist
// — admins are members too, so one sign-in covers both panels.
async function resolveAdmin(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  const tokenHash = sha256(token);
  const now = new Date();

  const adminSession = await AdminSession.findOne({ tokenHash, expiresAt: { $gt: now } });
  if (adminSession) return { email: adminSession.email, via: 'admin' };

  const memberSession = await MemberSession.findOne({ tokenHash, expiresAt: { $gt: now } });
  if (memberSession && ADMIN_EMAILS.includes(memberSession.email)) {
    return { email: memberSession.email, via: 'member' };
  }
  return null;
}

async function isAuthorized(req) {
  return !!(await resolveAdmin(req));
}

// Resolve the member session from the Authorization header. Only approved
// profiles count as "inside" — a pending applicant's session (if any) doesn't
// unlock the directory. An admin session counts too: it resolves to that
// admin's own approved profile, so signing in to /admin also unlocks the
// directory.
async function findMemberSession(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  const session = await MemberSession.findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } });
  if (session) {
    const profile = await CommunityProfile.findById(session.profileId);
    if (!profile || profile.status !== 'approved') return null;
    return { session, profile };
  }

  const admin = await resolveAdmin(req);
  if (!admin) return null;
  const profile = await CommunityProfile.findOne({ email: admin.email, status: 'approved' });
  return profile ? { session: null, profile } : null;
}

// Approved members get a sequential member number and an invite code, assigned
// once (on approval, claim, or first sign-in after this feature shipped).
// "Giuseppe D'Anno" -> "giuseppe-danno". Strips accents so Italian names keep
// their readable ASCII form in the URL.
function slugify(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

// The member number is already unique, so it is the natural tiebreaker for two
// members sharing a name.
async function assignCardSlug(profile) {
  const base = slugify(`${profile.firstName} ${profile.lastName}`);
  if (base) {
    const taken = await CommunityProfile.findOne({ cardSlug: base }).select('_id');
    if (!taken) return base;
    return `${base}-${profile.memberNumber}`;
  }
  return `member-${profile.memberNumber}`;
}

async function ensureMemberExtras(profile) {
  if (profile.status !== 'approved') return;
  let changed = false;
  if (profile.memberNumber == null) {
    profile.memberNumber = await nextSequence('memberNumber');
    changed = true;
  }
  if (!profile.inviteCode) {
    profile.inviteCode = crypto.randomBytes(6).toString('base64url');
    changed = true;
  }
  // Assigned once and kept forever: the member may already have shared the URL.
  if (!profile.cardSlug) {
    profile.cardSlug = await assignCardSlug(profile);
    changed = true;
  }
  if (changed) await profile.save();
}

async function createMemberSession(profile) {
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + MEMBER_SESSION_TTL_MS);
  await MemberSession.create({
    tokenHash: sha256(sessionToken),
    profileId: profile._id,
    email: profile.email,
    expiresAt,
  });
  return { sessionToken, expiresAt };
}

// Most-viewed profile of the day (🔥 badge). Falls back to yesterday while
// today has no views yet, so the badge is always someone's.
async function findHotProfileId() {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  for (const day of [today, yesterday]) {
    const top = await ProfileView.aggregate([
      { $match: { day } },
      { $group: { _id: '$profileId', views: { $sum: 1 } } },
      { $sort: { views: -1 } },
      { $limit: 1 },
    ]);
    if (top.length) return top[0]._id;
  }
  return null;
}

// Manage endpoints accept either a fresh magic-link token (claim/sign-in) or
// an existing member session (returning member editing later). Returns
// { profile, viaToken } or null.
async function resolveManageAuth(req) {
  if (req.query.token) {
    const profile = await findProfileByToken(req.query.token);
    return profile ? { profile, viaToken: true } : null;
  }
  const member = await findMemberSession(req);
  return member ? { profile: member.profile, viaToken: false } : null;
}

const memberSummary = (profile) => ({
  profileId: profile._id,
  firstName: profile.firstName,
  lastName: profile.lastName,
  profilePic: profile.profilePic,
  isFounder: profile.isFounder,
  memberNumber: profile.memberNumber,
});

// ---- GET /api/community/profiles ----
// Member session → full directory; anonymous → aggregate stats + anonymized
// teaser (founders stay visible as the public face).
async function handleProfiles(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ success: false, message: 'Method not allowed' });

  const member = await findMemberSession(req);

  if (member) {
    const [profiles, hotProfileId] = await Promise.all([
      CommunityProfile.find({ status: 'approved' })
        .select(MEMBER_VIEW_FIELDS)
        .sort({ createdAt: -1 }),
      findHotProfileId(),
    ]);
    return res.status(200).json({
      success: true,
      memberView: true,
      viewer: memberSummary(member.profile),
      hotProfileId,
      profiles,
      count: profiles.length,
    });
  }

  const profiles = await CommunityProfile.find({ status: 'approved' })
    .select('firstName lastName profilePic profession isFounder roles lookingFor createdAt')
    .sort({ createdAt: -1 })
    .lean();

  const stats = { total: profiles.length, founders: 0, roles: {}, lookingFor: {} };
  for (const p of profiles) {
    if (p.isFounder) stats.founders += 1;
    for (const r of p.roles || []) stats.roles[r] = (stats.roles[r] || 0) + 1;
    for (const l of p.lookingFor || []) stats.lookingFor[l] = (stats.lookingFor[l] || 0) + 1;
  }

  const teaser = profiles.map((p) => p.isFounder
    ? { firstName: p.firstName, lastName: p.lastName, profilePic: p.profilePic, profession: p.profession, isFounder: true, createdAt: p.createdAt }
    : { firstName: p.firstName, lastInitial: p.lastName?.[0] || '', profession: p.profession, lookingFor: p.lookingFor || [], isFounder: false, createdAt: p.createdAt });

  return res.status(200).json({ success: true, memberView: false, count: profiles.length, stats, teaser });
}

// ---- GET|DELETE /api/community/session ----
async function handleSession(req, res) {
  if (req.method === 'GET') {
    const member = await findMemberSession(req);
    if (!member) return res.status(401).json({ success: false, message: 'Not signed in' });
    return res.status(200).json({ success: true, member: memberSummary(member.profile) });
  }
  if (req.method === 'DELETE') {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (token) await MemberSession.deleteOne({ tokenHash: sha256(token) });
    return res.status(200).json({ success: true });
  }
  return res.status(405).json({ success: false, message: 'Method not allowed' });
}

// ---- GET|POST /api/community/connect ----
async function handleConnect(req, res) {
  // Decision page data (via emailed token)
  if (req.method === 'GET') {
    const request = await ConnectRequest.findOne({
      decisionTokenHash: sha256(req.query.token || ''),
      decisionTokenExpiry: { $gt: new Date() },
      status: 'pending',
    }).populate('fromProfileId', 'firstName lastName profilePic profession company bio isFounder roles');
    if (!request || !request.fromProfileId) {
      return res.status(401).json({ success: false, message: 'This link is invalid, expired, or already used.' });
    }
    const from = request.fromProfileId;
    return res.status(200).json({
      success: true,
      request: {
        message: request.message,
        createdAt: request.createdAt,
        from: {
          firstName: from.firstName,
          lastName: from.lastName,
          profilePic: from.profilePic,
          profession: from.profession,
          company: from.company,
          bio: from.bio,
          isFounder: from.isFounder,
          roles: from.roles,
        },
      },
    });
  }

  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  // Resolve a request via the emailed decision link
  if (req.query.token) {
    const request = await ConnectRequest.findOne({
      decisionTokenHash: sha256(req.query.token),
      decisionTokenExpiry: { $gt: new Date() },
      status: 'pending',
    });
    if (!request) {
      return res.status(401).json({ success: false, message: 'This link is invalid, expired, or already used.' });
    }

    const decision = req.body?.decision;
    if (decision !== 'accept' && decision !== 'decline') {
      return res.status(400).json({ success: false, message: 'Decision must be accept or decline.' });
    }

    const [from, to] = await Promise.all([
      CommunityProfile.findById(request.fromProfileId),
      CommunityProfile.findById(request.toProfileId),
    ]);

    request.status = decision === 'accept' ? 'accepted' : 'declined';
    request.resolvedAt = new Date();
    request.decisionTokenHash = null;
    request.decisionTokenExpiry = null;
    await request.save();

    if (decision === 'accept' && from && to) {
      // Intro both ways — this is the moment emails are revealed.
      try {
        await sendMail(from.email, `${to.firstName} accepted your connect request 🎉`, {
          heading: `You're connected with ${to.firstName} ${to.lastName}!`,
          intro: `Ciao ${from.firstName}! ${to.firstName} (${to.profession}${to.company ? ` at ${to.company}` : ''}) accepted your request. Reach out at ${to.email}${to.linkedIn ? ` or on LinkedIn: ${to.linkedIn}` : ''}.`,
          link: `mailto:${to.email}`,
          buttonLabel: `Email ${to.firstName}`,
          replyTo: to.email,
        });
        await sendMail(to.email, `You're now connected with ${from.firstName} ${from.lastName}`, {
          heading: `You're connected with ${from.firstName} ${from.lastName}!`,
          intro: `Ciao ${to.firstName}! You accepted ${from.firstName}'s request (${from.profession}${from.company ? ` at ${from.company}` : ''}). Reach out at ${from.email}${from.linkedIn ? ` or on LinkedIn: ${from.linkedIn}` : ''}.`,
          link: `mailto:${from.email}`,
          buttonLabel: `Email ${from.firstName}`,
          replyTo: from.email,
        });
      } catch (e) {
        console.error('intro email failed', e);
      }
    }

    return res.status(200).json({ success: true, decision: request.status });
  }

  // Create a new request (member session required)
  const member = await findMemberSession(req);
  if (!member) {
    return res.status(401).json({ success: false, message: 'Sign in via your manage link to connect with members.' });
  }

  const { toProfileId } = req.body || {};
  const message = (req.body?.message || '').trim().slice(0, 500);
  if (!toProfileId) {
    return res.status(400).json({ success: false, message: 'Missing target profile.' });
  }
  if (String(toProfileId) === String(member.profile._id)) {
    return res.status(400).json({ success: false, message: "That's you!" });
  }

  const target = await CommunityProfile.findById(toProfileId);
  if (!target || target.status !== 'approved') {
    return res.status(404).json({ success: false, message: 'Member not found.' });
  }
  if (!target.openToConnect) {
    return res.status(403).json({ success: false, message: 'This member is not accepting connect requests right now.' });
  }

  const pendingCount = await ConnectRequest.countDocuments({ fromProfileId: member.profile._id, status: 'pending' });
  if (pendingCount >= MAX_PENDING_CONNECTS) {
    return res.status(429).json({ success: false, message: `You can have up to ${MAX_PENDING_CONNECTS} pending requests. Wait for replies before sending more.` });
  }

  const existing = await ConnectRequest.findOne({
    fromProfileId: member.profile._id,
    toProfileId: target._id,
    status: { $in: ['pending', 'accepted'] },
  });
  if (existing) {
    const msg = existing.status === 'accepted'
      ? "You're already connected with this member."
      : 'You already have a pending request to this member.';
    return res.status(409).json({ success: false, message: msg });
  }

  const decisionToken = crypto.randomBytes(32).toString('hex');
  await ConnectRequest.create({
    fromProfileId: member.profile._id,
    toProfileId: target._id,
    message,
    decisionTokenHash: sha256(decisionToken),
    decisionTokenExpiry: new Date(Date.now() + CONNECT_TOKEN_TTL_MS),
  });

  const from = member.profile;
  try {
    await sendMail(target.email, `${from.firstName} ${from.lastName} wants to connect with you`, {
      heading: 'New connect request — Italian Tech Club NYC',
      intro: `Ciao ${target.firstName}! ${from.firstName} ${from.lastName} (${from.profession}${from.company ? ` at ${from.company}` : ''}) would like to connect.${message ? ` Their message: “${message}”` : ''} Accept and we'll introduce you by email — decline and they won't be notified. The link expires in 7 days.`,
      link: `${SITE_URL}/community/connect?token=${decisionToken}`,
      buttonLabel: 'View Request',
    });
  } catch (e) {
    console.error('connect email failed', e);
  }

  return res.status(201).json({ success: true, message: `Request sent! ${target.firstName} will get an email — if they accept, we'll introduce you.` });
}

// ---- POST /api/community/view ----
// Deduped per viewer per day; owners see aggregates only, never who.
async function handleView(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  const member = await findMemberSession(req);
  if (!member) return res.status(401).json({ success: false, message: 'Not signed in' });

  const { profileId } = req.body || {};
  if (!profileId || String(profileId) === String(member.profile._id)) {
    return res.status(200).json({ success: true, counted: false });
  }

  const day = new Date().toISOString().slice(0, 10);
  try {
    const result = await ProfileView.updateOne(
      { profileId, viewerProfileId: member.profile._id, day },
      { $setOnInsert: { viewedAt: new Date() } },
      { upsert: true },
    );
    if (result.upsertedCount) {
      await CommunityProfile.updateOne({ _id: profileId }, { $inc: { viewCount: 1 } });
    }
    return res.status(200).json({ success: true, counted: !!result.upsertedCount });
  } catch (error) {
    // Duplicate upsert race is fine — the view is already counted.
    if (error.code === 11000) return res.status(200).json({ success: true, counted: false });
    throw error;
  }
}

// ---- POST /api/community/submit ----
async function handleSubmit(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  const { firstName, lastName, email, linkedIn, profilePic, profession, company, bio, roles, lookingFor, ref } = req.body;
  if (!firstName || !lastName || !email || !linkedIn || !profilePic || !profession) {
    return res.status(400).json({ success: false, message: 'Missing required fields' });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ success: false, message: 'Please enter a valid email' });
  }

  const existingProfile = await CommunityProfile.findOne({ email: email.toLowerCase() });
  if (existingProfile) {
    return res.status(409).json({ success: false, message: 'A profile with this email already exists. Use the manage link to edit it.' });
  }

  // Referral: an invite link (/community/join?ref=<code>) ties the applicant
  // to the inviting member — surfaced to admins for faster approval.
  let referredBy = null;
  if (ref && typeof ref === 'string') {
    const inviter = await CommunityProfile.findOne({ inviteCode: ref.trim(), status: 'approved' }).select('_id');
    referredBy = inviter?._id || null;
  }

  const verifyToken = crypto.randomBytes(32).toString('hex');
  const profile = new CommunityProfile({
    firstName: firstName.trim(),
    lastName: lastName.trim(),
    email: email.toLowerCase().trim(),
    linkedIn: linkedIn.trim(),
    profilePic,
    profession: profession.trim(),
    company: company?.trim() || '',
    bio: bio?.trim() || '',
    roles: Array.isArray(roles) ? roles : [],
    lookingFor: Array.isArray(lookingFor) ? lookingFor : [],
    referredBy,
    status: 'pending',
    manageTokenHash: sha256(verifyToken),
    manageTokenExpiry: new Date(Date.now() + MANAGE_TOKEN_TTL_MS),
  });
  await profile.save();

  let emailSent = false;
  try {
    emailSent = await sendMail(profile.email, 'Verify your ITC community profile', {
      heading: 'Verify your profile — Italian Tech Club NYC',
      intro: `Ciao ${profile.firstName}! Click the link below to verify your email. Your profile will go live once our team approves it. The link expires in 60 minutes.`,
      link: `${SITE_URL}/community/manage?token=${verifyToken}`,
      buttonLabel: 'Verify My Email',
    });
  } catch (e) {
    console.error('Failed to send verification email:', e);
  }

  // Notify the club inbox so an admin can review + approve the new applicant.
  try {
    await sendMail(ADMIN_NOTIFY_EMAIL, `New community join request: ${profile.firstName} ${profile.lastName}`, {
      heading: 'New community join request',
      intro: `${profile.firstName} ${profile.lastName} (${profile.profession}${profile.company ? ` at ${profile.company}` : ''}) asked to join the community.<br/>Email: ${profile.email}<br/>LinkedIn: ${profile.linkedIn}${profile.bio ? `<br/>Bio: ${profile.bio}` : ''}<br/><br/>Review and approve them in the admin dashboard.`,
      link: `${SITE_URL}/admin`,
      buttonLabel: 'Review in Admin',
      replyTo: profile.email,
    });
  } catch (e) {
    console.error('Failed to send admin notification email:', e);
  }

  return res.status(201).json({
    success: true,
    message: emailSent
      ? 'Profile submitted! Verify your email, then our team will review and approve it.'
      : 'Profile submitted! It will appear once our team approves it.',
    emailSent,
    profileId: profile._id,
  });
}

// ---- GET|POST|PUT|DELETE /api/community/manage ----
async function handleManage(req, res) {
  if (req.method === 'POST') {
    // Primary-email change (manage token or member session)
    if (req.body?.action === 'change-email') {
      const auth = await resolveManageAuth(req);
      if (!auth) return res.status(401).json({ success: false, message: 'This link is invalid or has expired. Request a new one.' });
      const profile = auth.profile;

      const newEmail = (req.body.newEmail || '').toLowerCase().trim();
      if (!EMAIL_RE.test(newEmail)) return res.status(400).json({ success: false, message: 'Please enter a valid email.' });
      if (newEmail === profile.email) return res.status(400).json({ success: false, message: 'That is already your primary email.' });
      const taken = await CommunityProfile.findOne({ email: newEmail });
      if (taken) return res.status(409).json({ success: false, message: 'That email is already linked to another profile.' });

      const emailToken = crypto.randomBytes(32).toString('hex');
      profile.pendingEmail = newEmail;
      profile.pendingEmailTokenHash = sha256(emailToken);
      profile.pendingEmailTokenExpiry = new Date(Date.now() + EMAIL_CHANGE_TTL_MS);
      await profile.save();

      await sendMail(newEmail, 'Confirm your new ITC profile email', {
        heading: 'Confirm your new email — Italian Tech Club NYC',
        intro: `Ciao ${profile.firstName}! Click below to make this address the primary email for your community profile. The link expires in 60 minutes.`,
        link: `${SITE_URL}/community/manage?emailToken=${emailToken}`,
        buttonLabel: 'Confirm New Email',
      });

      return res.status(200).json({ success: true, message: `Check ${newEmail} to confirm the change.` });
    }

    // Request a manage link by email
    const email = (req.body?.email || '').toLowerCase().trim();
    const genericResponse = { success: true, message: 'If a profile with this email exists, a manage link is on its way.' };
    if (!email) return res.status(400).json({ success: false, message: 'Email is required' });

    const profile = await CommunityProfile.findOne({ email });
    if (!profile) return res.status(200).json(genericResponse);

    const token = crypto.randomBytes(32).toString('hex');
    profile.manageTokenHash = sha256(token);
    profile.manageTokenExpiry = new Date(Date.now() + MANAGE_TOKEN_TTL_MS);
    await profile.save();

    await sendMail(profile.email, 'Your ITC community sign-in link', {
      heading: 'Sign in — Italian Tech Club NYC',
      intro: `Ciao ${profile.firstName}! Click the link below to sign in to the community — browse members, connect, and edit your profile. The link expires in 60 minutes.`,
      link: `${SITE_URL}/community/manage?token=${token}`,
      buttonLabel: 'Sign In',
    });

    return res.status(200).json(genericResponse);
  }

  // Confirm a primary-email change
  if (req.method === 'GET' && req.query.emailToken) {
    const profile = await CommunityProfile.findOne({
      pendingEmailTokenHash: sha256(req.query.emailToken),
      pendingEmailTokenExpiry: { $gt: new Date() },
    });
    if (!profile) return res.status(401).json({ success: false, message: 'This confirmation link is invalid or has expired.' });

    const clash = await CommunityProfile.findOne({ email: profile.pendingEmail, _id: { $ne: profile._id } });
    if (clash) {
      profile.pendingEmail = null;
      profile.pendingEmailTokenHash = null;
      profile.pendingEmailTokenExpiry = null;
      await profile.save();
      return res.status(409).json({ success: false, message: 'That email is now linked to another profile.' });
    }

    profile.email = profile.pendingEmail;
    profile.emailVerified = true;
    profile.pendingEmail = null;
    profile.pendingEmailTokenHash = null;
    profile.pendingEmailTokenExpiry = null;
    await profile.save();

    return res.status(200).json({ success: true, emailChanged: true, email: profile.email });
  }

  // Everything below requires a manage token or a member session
  const auth = await resolveManageAuth(req);
  if (!auth) return res.status(401).json({ success: false, message: 'This link is invalid or has expired. Request a new one.' });
  const { profile, viaToken } = auth;

  if (req.method === 'GET') {
    if (viaToken) await applyClaim(profile);
    await ensureMemberExtras(profile);

    // A magic link doubles as sign-in: approved members get a browser session
    // so the directory unlocks. Session-based visits already have one.
    let session = null;
    if (viaToken && profile.status === 'approved') {
      session = await createMemberSession(profile);
    }

    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const viewsLast7Days = await ProfileView.countDocuments({ profileId: profile._id, viewedAt: { $gte: since } });

    return res.status(200).json({
      success: true,
      profile: {
        firstName: profile.firstName,
        lastName: profile.lastName,
        email: profile.email,
        linkedIn: profile.linkedIn,
        profilePic: profile.profilePic,
        profession: profile.profession,
        company: profile.company,
        bio: profile.bio,
        status: profile.status,
        isFounder: profile.isFounder,
        roles: profile.roles,
        lookingFor: profile.lookingFor,
        openToConnect: profile.openToConnect,
        memberNumber: profile.memberNumber,
        inviteCode: profile.inviteCode,
        cardSlug: profile.cardSlug,
        cardImageKey: profile.cardImageKey,
        memberSince: profile.createdAt ? new Date(profile.createdAt).getUTCFullYear() : null,
      },
      stats: { totalViews: profile.viewCount || 0, viewsLast7Days },
      ...(session ? {
        sessionToken: session.sessionToken,
        sessionExpiresAt: session.expiresAt,
        member: memberSummary(profile),
      } : {}),
    });
  }

  if (req.method === 'PUT') {
    for (const field of EDITABLE_FIELDS) {
      if (req.body[field] !== undefined) {
        profile[field] = typeof req.body[field] === 'string' ? req.body[field].trim() : req.body[field];
      }
    }
    if (viaToken) await applyClaim(profile);
    await profile.save();
    return res.status(200).json({ success: true, message: 'Profile updated!' });
  }

  if (req.method === 'DELETE') {
    if (profile.isFounder) return res.status(403).json({ success: false, message: 'Founder profiles cannot be deleted.' });
    await MemberSession.deleteMany({ profileId: profile._id });
    await profile.deleteOne();
    return res.status(200).json({ success: true, message: 'Profile deleted.' });
  }

  return res.status(405).json({ success: false, message: 'Method not allowed' });
}

// ---- GET /api/community/card?slug=<cardSlug> ----
// Public on purpose: this backs the shareable member card at /m/<slug>. Only
// fields the member agreed to publish are returned — never the email.
async function handleCard(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ success: false, message: 'Method not allowed' });

  const slug = String(req.query.slug || '').trim().toLowerCase();
  if (!slug) return res.status(400).json({ success: false, message: 'Missing slug' });

  // ?format=jpg streams the stored link-preview image. Rewritten to the tidy
  // /m/<slug>/card.jpg in vercel.json — that is the URL crawlers fetch.
  if (req.query.format === 'jpg') {
    const withImage = await CommunityProfile.findOne({ cardSlug: slug, status: 'approved' })
      .select('cardImage');
    const dataUrl = withImage?.cardImage || '';
    const prefix = 'data:image/jpeg;base64,';
    const base64 = dataUrl.startsWith(prefix) ? dataUrl.slice(prefix.length) : '';
    if (!base64) {
      // No render stored yet — fall back to the club banner so the share still
      // previews as something rather than a broken image.
      res.setHeader('Location', `${SITE_URL}/og-image.png`);
      return res.status(302).end();
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).send(Buffer.from(base64, 'base64'));
  }

  const profile = await CommunityProfile.findOne({ cardSlug: slug, status: 'approved' })
    .select('firstName lastName profession company profilePic roles linkedIn isFounder memberNumber cardSlug createdAt');

  if (!profile) return res.status(404).json({ success: false, message: 'No member record at this address.' });

  return res.status(200).json({ success: true, card: publicCard(profile) });
}

function publicCard(profile) {
  return {
    slug: profile.cardSlug,
    firstName: profile.firstName,
    lastName: profile.lastName,
    profession: profile.profession,
    company: profile.company || '',
    profilePic: profile.profilePic || null,
    roles: profile.roles || [],
    linkedIn: profile.linkedIn || '',
    isFounder: !!profile.isFounder,
    memberNumber: profile.memberNumber,
    memberSince: profile.createdAt ? new Date(profile.createdAt).getUTCFullYear() : null,
  };
}

// ---- POST /api/community/claim-request ----
async function handleClaimRequest(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  const fullName = (req.body?.fullName || '').trim();
  const currentEmail = (req.body?.currentEmail || '').toLowerCase().trim();
  const newEmail = (req.body?.newEmail || '').toLowerCase().trim();
  const message = (req.body?.message || '').trim();

  if (!fullName || !EMAIL_RE.test(newEmail)) {
    return res.status(400).json({ success: false, message: 'Your name and a valid new email are required.' });
  }

  const existing = await CommunityProfile.findOne({ email: newEmail });
  if (existing) {
    return res.status(409).json({ success: false, message: 'That email already has a profile — use the manage link to sign in instead.' });
  }

  // Best-effort auto-match the target profile
  let candidate = null;
  if (currentEmail && EMAIL_RE.test(currentEmail)) {
    candidate = await CommunityProfile.findOne({ email: currentEmail });
  }
  if (!candidate) {
    const parts = fullName.split(/\s+/).filter(Boolean).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (parts.length) {
      candidate = await CommunityProfile.findOne({
        firstName: new RegExp(`^${parts[0]}$`, 'i'),
        lastName: new RegExp(`^${parts.slice(1).join(' ') || parts[0]}$`, 'i'),
      });
    }
  }

  await EmailClaimRequest.create({
    fullName,
    currentEmail,
    requestedEmail: newEmail,
    message,
    candidateProfileId: candidate?._id || null,
  });

  return res.status(201).json({
    success: true,
    message: "Request received. An admin will review it and you'll get an email once approved.",
  });
}

// ---- GET|POST /api/community/admin (admin session required) ----
async function handleAdmin(req, res) {
  if (!(await isAuthorized(req))) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  if (req.method === 'GET') {
    const pendingProfiles = await CommunityProfile.find({ status: 'pending' })
      .select('firstName lastName email linkedIn profilePic profession company bio emailVerified roles lookingFor referredBy createdAt')
      .populate('referredBy', 'firstName lastName')
      .sort({ createdAt: -1 })
      .lean();

    const claimRequests = await EmailClaimRequest.find({ status: 'pending' })
      .populate('candidateProfileId', 'firstName lastName email status')
      .sort({ createdAt: -1 })
      .lean();

    // Full roster for the members dashboard + claim campaign. Small collection,
    // so we compute stats in JS from the same array (no extra round-trip).
    const members = await CommunityProfile.find({})
      .select('firstName lastName email linkedIn status seeded claimed emailVerified memberNumber viewCount lastClaimEmailAt claimEmailCount whatsappInviteSentAt createdAt')
      .sort({ createdAt: -1 })
      .lean();

    // Photos are megabytes of base64 apiece, so the roster reports only whether
    // one exists — selecting the field itself would put ~100MB on the wire to
    // render a column of ticks.
    const withPhoto = await CommunityProfile.find({ profilePic: { $nin: [null, ''] } }).select('_id').lean();
    const photoIds = new Set(withPhoto.map((p) => String(p._id)));
    for (const member of members) member.hasPhoto = photoIds.has(String(member._id));

    const stats = {
      total: members.length,
      claimed: members.filter((m) => m.claimed).length,
      unclaimed: members.filter((m) => !m.claimed).length,
      seeded: members.filter((m) => m.seeded).length,
      seededUnclaimed: members.filter((m) => m.seeded && !m.claimed).length,
      neverEmailed: members.filter((m) => !m.lastClaimEmailAt).length,
      dmPending: members.filter((m) => m.status === 'approved' && !m.whatsappInviteSentAt).length,
      noPhoto: members.filter((m) => !m.hasPhoto).length,
      byStatus: members.reduce((acc, m) => { acc[m.status] = (acc[m.status] || 0) + 1; return acc; }, {}),
    };

    return res.status(200).json({ success: true, pendingProfiles, claimRequests, members, stats });
  }

  if (req.method === 'POST') {
    const { action } = req.body || {};

    if (action === 'approve-profile') {
      const profile = await CommunityProfile.findById(req.body.profileId);
      if (!profile) return res.status(404).json({ success: false, message: 'Profile not found' });
      const alreadyApproved = profile.status === 'approved';
      profile.status = 'approved';
      // A fresh sign-in token makes the acceptance email one click into the
      // directory. Longer-lived than a normal magic link so it survives a day
      // or two in the inbox before they open it.
      const signInToken = crypto.randomBytes(32).toString('hex');
      profile.manageTokenHash = sha256(signInToken);
      profile.manageTokenExpiry = new Date(Date.now() + APPROVAL_TOKEN_TTL_MS);
      await profile.save();
      await ensureMemberExtras(profile);

      if (!alreadyApproved) {
        try {
          await sendMail(profile.email, "You're in! Welcome to the Italian Tech Club community 🎉", {
            heading: `Welcome to the community, ${profile.firstName}! 🇮🇹`,
            intro: `Ciao ${profile.firstName}! Your profile has been approved — you're now part of the Italian Tech Club NYC community. Click below to sign in, browse fellow members, and start connecting. This link expires in 7 days.`,
            link: `${SITE_URL}/community/manage?token=${signInToken}`,
            buttonLabel: 'Sign In to the Community',
          });
        } catch (e) {
          console.error('Failed to send approval email:', e);
        }
      }

      return res.status(200).json({ success: true, message: 'Profile approved.' });
    }

    if (action === 'reject-profile') {
      const profile = await CommunityProfile.findByIdAndDelete(req.body.profileId);
      if (!profile) return res.status(404).json({ success: false, message: 'Profile not found' });
      return res.status(200).json({ success: true, message: 'Profile rejected.' });
    }

    if (action === 'approve-claim') {
      const request = await EmailClaimRequest.findById(req.body.requestId);
      if (!request || request.status !== 'pending') {
        return res.status(404).json({ success: false, message: 'Claim request not found' });
      }

      const targetId = req.body.profileId || request.candidateProfileId;
      if (!targetId) {
        return res.status(400).json({ success: false, message: 'No target profile. Specify which profile to reassign.' });
      }

      const target = await CommunityProfile.findById(targetId);
      if (!target) return res.status(404).json({ success: false, message: 'Target profile not found' });

      const clash = await CommunityProfile.findOne({ email: request.requestedEmail, _id: { $ne: target._id } });
      if (clash) return res.status(409).json({ success: false, message: 'That email is already linked to another profile.' });

      target.email = request.requestedEmail;
      target.emailVerified = false;
      target.claimed = false;
      await target.save();

      request.status = 'approved';
      request.resolvedAt = new Date();
      request.candidateProfileId = target._id;
      await request.save();

      try {
        await sendMail(request.requestedEmail, 'Your ITC profile claim was approved', {
          heading: 'Claim approved — Italian Tech Club NYC',
          intro: `Ciao ${target.firstName}! Your request to use this email for your community profile was approved. Click below to sign in and manage your profile.`,
          link: `${SITE_URL}/community/manage`,
          buttonLabel: 'Sign in to My Profile',
        });
      } catch (e) {
        console.error('claim email failed', e);
      }

      return res.status(200).json({ success: true, message: 'Claim approved and email reassigned.' });
    }

    if (action === 'reject-claim') {
      const request = await EmailClaimRequest.findById(req.body.requestId);
      if (!request || request.status !== 'pending') {
        return res.status(404).json({ success: false, message: 'Claim request not found' });
      }
      request.status = 'rejected';
      request.resolvedAt = new Date();
      await request.save();
      return res.status(200).json({ success: true, message: 'Claim request rejected.' });
    }

    // Replace one member's photo with an image the admin has in hand — the
    // browser-side half of scripts/collect-linkedin-pics.js, for the members who
    // are already in and still showing initials.
    if (action === 'set-profile-photo') {
      let photo;
      try {
        photo = await resolveProfilePhoto(req.body);
      } catch (photoError) {
        return res.status(400).json({ success: false, message: photoError.message });
      }
      if (!photo) return res.status(400).json({ success: false, message: 'No image supplied.' });

      const profile = await CommunityProfile.findByIdAndUpdate(
        req.body.profileId,
        { $set: photoUpdate(photo) },
        { new: true },
      ).select('firstName lastName');
      if (!profile) return res.status(404).json({ success: false, message: 'Profile not found' });

      return res.status(200).json({ success: true, message: `Photo updated for ${profile.firstName} ${profile.lastName}.` });
    }

    // Batch claim/welcome email to selected members. Each recipient gets a fresh
    // 7-day magic link; opening it signs them in and flips `claimed: true`.
    if (action === 'send-claim-emails') {
      const { profileIds, subject, bodyHtml } = req.body || {};
      if (!Array.isArray(profileIds) || profileIds.length === 0) {
        return res.status(400).json({ success: false, message: 'Select at least one member.' });
      }
      const subj = (typeof subject === 'string' && subject.trim()) || DEFAULT_CLAIM_SUBJECT;
      const rawBody = (typeof bodyHtml === 'string' && bodyHtml.trim()) || DEFAULT_CLAIM_BODY;

      const profiles = await CommunityProfile.find({ _id: { $in: profileIds } });
      if (profiles.length === 0) {
        return res.status(404).json({ success: false, message: 'No matching profiles found.' });
      }

      const now = new Date();
      const expiry = new Date(now.getTime() + APPROVAL_TOKEN_TTL_MS);
      const tokenOps = [];
      const messages = [];
      const meta = [];

      for (const p of profiles) {
        const token = crypto.randomBytes(32).toString('hex');
        const link = `${SITE_URL}/community/manage?token=${token}`;
        const ctx = { firstName: p.firstName, lastName: p.lastName, link };
        tokenOps.push({
          updateOne: {
            filter: { _id: p._id },
            update: { $set: { manageTokenHash: sha256(token), manageTokenExpiry: expiry } },
          },
        });
        messages.push({
          to: p.email,
          subject: fillTemplate(subj, ctx),
          html: campaignHtml({ bodyHtml: fillTemplate(rawBody, ctx), link, buttonLabel: CLAIM_BUTTON_LABEL }),
        });
        meta.push({ profileId: p._id, email: p.email });
      }

      // Persist tokens first so the links are valid before any email lands.
      await CommunityProfile.bulkWrite(tokenOps);

      const sentOk = new Set();
      for (const group of chunk(messages, CLAIM_EMAIL_BATCH_SIZE)) {
        const { results } = await sendEmailBatch(group);
        for (const r of results) if (r.ok) sentOk.add(r.to);
      }

      const stampOps = meta
        .filter((m) => sentOk.has(m.email))
        .map((m) => ({
          updateOne: {
            filter: { _id: m.profileId },
            update: { $set: { lastClaimEmailAt: now }, $inc: { claimEmailCount: 1 } },
          },
        }));
      if (stampOps.length > 0) await CommunityProfile.bulkWrite(stampOps);

      const sent = sentOk.size;
      const failed = meta.length - sent;
      return res.status(200).json({
        success: true,
        sent,
        failed,
        message: `Sent ${sent} claim email${sent === 1 ? '' : 's'}${failed ? `, ${failed} failed` : ''}.`,
        results: meta.map((m) => ({ profileId: m.profileId, email: m.email, ok: sentOk.has(m.email) })),
      });
    }

    // One-off test send to any address. Mirrors production (real link if the
    // address matches a member) but does NOT record a claim-email send.
    if (action === 'send-test-email') {
      const email = (req.body?.toEmail || '').toLowerCase().trim();
      if (!EMAIL_RE.test(email)) {
        return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
      }
      const subj = (typeof req.body?.subject === 'string' && req.body.subject.trim()) || DEFAULT_CLAIM_SUBJECT;
      const rawBody = (typeof req.body?.bodyHtml === 'string' && req.body.bodyHtml.trim()) || DEFAULT_CLAIM_BODY;

      const match = await CommunityProfile.findOne({ email });
      let link = `${SITE_URL}/community/manage`;
      let firstName = 'there';
      let lastName = '';
      if (match) {
        const token = crypto.randomBytes(32).toString('hex');
        match.manageTokenHash = sha256(token);
        match.manageTokenExpiry = new Date(Date.now() + APPROVAL_TOKEN_TTL_MS);
        await match.save();
        link = `${SITE_URL}/community/manage?token=${token}`;
        firstName = match.firstName;
        lastName = match.lastName;
      }
      const ctx = { firstName, lastName, link };
      const ok = await sendRawEmail(
        email,
        fillTemplate(subj, ctx),
        campaignHtml({ bodyHtml: fillTemplate(rawBody, ctx), link, buttonLabel: CLAIM_BUTTON_LABEL }),
      );
      return res.status(200).json({
        success: ok,
        message: ok ? `Test email sent to ${email}.` : 'Send failed — check the email (Resend) configuration.',
      });
    }

    return res.status(400).json({ success: false, message: 'Unknown action' });
  }

  return res.status(405).json({ success: false, message: 'Method not allowed' });
}

// ---- GET|POST /api/community/marketing (admin session required) ----
// Saved campaigns, audience sizes, the opt-out list, and the events a campaign
// can borrow a poster from. (Mirror of the /marketing routes in server/routes.)
async function handleMarketing(req, res) {
  if (!(await isAuthorized(req))) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  if (req.method === 'GET') {
    const campaigns = await MarketingCampaign.find({})
      .select('-recipients')
      .sort({ updatedAt: -1 })
      .lean();

    const audience = await audienceCounts(CommunityProfile);

    const optedOut = await CommunityProfile.find({ marketingOptOut: true })
      .select('firstName lastName email marketingOptOutAt')
      .sort({ marketingOptOutAt: -1 })
      .lean();

    // Poster payloads are hundreds of KB apiece, so the picker reports only
    // whether one exists — the campaign renderer links to it, never inlines it.
    const events = await Event.aggregate([
      {
        $project: {
          title: 1, date: 1, time: 1, location: 1, link: 1,
          hasPoster: { $gt: [{ $strLenCP: { $ifNull: ['$poster', ''] } }, 0] },
        },
      },
      { $sort: { date: -1 } },
    ]);

    return res.status(200).json({ success: true, campaigns, audience, optedOut, events });
  }

  if (req.method === 'POST') {
    const { action, campaignId } = req.body || {};

    if (action === 'save') {
      const data = pickCampaignFields(req.body.campaign || {}, { validateGoal: true });
      if (!data.name?.trim() || !data.subject?.trim()) {
        return res.status(400).json({ success: false, message: 'A campaign needs a name and a subject.' });
      }
      const campaign = campaignId
        ? await MarketingCampaign.findByIdAndUpdate(campaignId, data, { new: true, runValidators: true })
        : await MarketingCampaign.create(data);
      if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
      return res.status(200).json({ success: true, campaign: campaign.toObject(), message: 'Saved.' });
    }

    if (action === 'delete') {
      const campaign = await MarketingCampaign.findByIdAndDelete(campaignId);
      if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
      await MarketingDelivery.deleteMany({ campaignId });
      return res.status(200).json({ success: true, message: 'Campaign deleted.' });
    }

    // Renders unsaved composer state, so the preview follows every keystroke
    // without leaving half-written drafts behind.
    if (action === 'preview') {
      const campaign = pickCampaignFields(req.body.campaign || {});
      const facts = await campaignFacts(campaign, Event, SITE_URL);
      const { subject, html } = renderForRecipient({ campaign, facts, profile: PREVIEW_RECIPIENT, siteUrl: SITE_URL });
      return res.status(200).json({ success: true, subject, html });
    }

    if (action === 'test' || action === 'send') {
      const campaign = await MarketingCampaign.findById(campaignId);
      if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });

      if (action === 'test') {
        const toEmail = String(req.body.toEmail || '').toLowerCase().trim();
        if (!EMAIL_RE.test(toEmail)) {
          return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
        }
        const ok = await sendCampaignTest({ campaign, toEmail, CommunityProfile, Event, siteUrl: SITE_URL });
        return res.status(200).json({
          success: ok,
          message: ok ? `Test sent to ${toEmail}.` : 'Send failed — check the email (Resend) configuration.',
        });
      }

      const result = await sendCampaign({
        campaign,
        CommunityProfile,
        Event,
        Delivery: MarketingDelivery,
        siteUrl: SITE_URL,
        skipAlreadySent: req.body.skipAlreadySent !== false,
      });
      return res.status(200).json({
        success: true,
        ...result,
        message: `Sent ${result.sent} email${result.sent === 1 ? '' : 's'}`
          + `${result.failed ? `, ${result.failed} failed` : ''}`
          + `${result.skipped ? `, ${result.skipped} skipped (already received it)` : ''}.`,
      });
    }

    return res.status(400).json({ success: false, message: 'Unknown action' });
  }

  return res.status(405).json({ success: false, message: 'Method not allowed' });
}

// ---- GET|POST /api/community/unsubscribe?u=<token> (public) ----
// GET reports where the address stands (so the page can say who it is about);
// POST flips the flag, and is what both the page's button and a mail client's
// one-click List-Unsubscribe call. A missing or unknown token is answered the
// same way as a valid one — this endpoint must never confirm whether an address
// is on the list to whoever is asking.
async function handleUnsubscribe(req, res) {
  const profile = await findByUnsubscribeToken(req.query.u);

  if (req.method === 'GET') {
    if (!profile) return res.status(200).json({ success: true, found: false });
    return res.status(200).json({
      success: true,
      found: true,
      email: maskEmail(profile.email),
      firstName: profile.firstName,
      optedOut: Boolean(profile.marketingOptOut),
    });
  }

  if (req.method === 'POST') {
    if (!profile) return res.status(200).json({ success: true, found: false });

    const optOut = req.body?.resubscribe !== true;
    profile.marketingOptOut = optOut;
    profile.marketingOptOutAt = optOut ? new Date() : null;
    await profile.save();
    await recordCampaignUnsubscribe({ Delivery: MarketingDelivery, profileId: profile._id, deliveryId: req.query.d, optOut });

    return res.status(200).json({ success: true, found: true, email: maskEmail(profile.email), optedOut: optOut });
  }

  return res.status(405).json({ success: false, message: 'Method not allowed' });
}

// How far back the review screen looks for already-decided applications. Long
// enough to undo last week's mistake or fix a new member's photo, short enough
// that the Accepted query stays one page of a 500-row collection.
const DECISION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** NY-hub applications for one status, newest first, flattened for review. */
async function nycApplications(status, options = {}) {
  const applications = await listApplications({ ...options, status });
  return applications
    .filter(isNycApplication)
    .map(reviewFromApplication)
    .sort((a, b) => new Date(b.submittedAt ?? 0) - new Date(a.submittedAt ?? 0));
}

/**
 * Whether each of these applicants already has a member profile, keyed by email.
 *
 * The review screen needs it twice over: to show that an approval landed, and to
 * know whether a pasted photo can be saved now or has to wait for the approval
 * that creates the profile.
 */
async function membersByEmail(reviews) {
  const emails = [...new Set(reviews.map((r) => r.email).filter(Boolean))];
  if (!emails.length) return {};

  const profiles = await CommunityProfile.find({ email: { $in: emails } })
    .select('email status memberNumber claimed profilePic')
    .lean();

  // The photo itself rides along, not just a flag: the whole point of the screen
  // is seeing that someone's avatar is a 200px Gomry thumbnail and replacing it.
  // Affordable only because these lists are NY-hub applications inside a 30-day
  // window — a handful of rows, not the 500-member roster.
  return Object.fromEntries(profiles.map((p) => [p.email, {
    id: String(p._id),
    status: p.status,
    memberNumber: p.memberNumber,
    claimed: Boolean(p.claimed),
    hasPhoto: Boolean(p.profilePic),
    profilePic: p.profilePic || null,
  }]));
}

/**
 * GET|POST /api/community/gomry-admin — the Gomry application queue (admin only).
 *
 * Scoped to the New York hub on purpose. The Gomry organisation is shared by
 * every ITC chapter — 162 submissions were pending across it when this was
 * written and exactly one of them was ours — so listing the rest here would put
 * Madrid's and San Francisco's applicants one click from a decision made by the
 * wrong desk. Their counts show as a tally and nothing more.
 *
 * Its own action rather than part of /admin because these are three round-trips
 * to an API that has taken 13 seconds to answer a single page, and the members
 * dashboard should not wait on that to render.
 *
 * (Mirror of the /gomry-admin routes in server/routes/community.js.)
 */
async function handleGomryAdmin(req, res) {
  if (!(await isAuthorized(req))) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  if (req.method === 'GET') {
    try {
      const decidedSince = new Date(Date.now() - DECISION_WINDOW_MS).toISOString();

      // In parallel: Gomry is slow enough that doing these in series risks the
      // serverless duration cap this function runs under.
      const [allPending, accepted, rejected] = await Promise.all([
        listApplications({ status: 'Pending' }),
        nycApplications('Accepted', { submittedAfter: decidedSince }),
        nycApplications('Rejected'),
      ]);

      const pending = allPending
        .filter(isNycApplication)
        .map(reviewFromApplication)
        .sort((a, b) => new Date(b.submittedAt ?? 0) - new Date(a.submittedAt ?? 0));

      const recent = [...accepted, ...rejected]
        .sort((a, b) => new Date(b.submittedAt ?? 0) - new Date(a.submittedAt ?? 0));

      const tally = new Map();
      for (const application of allPending) {
        const hub = String(reviewFromApplication(application).hub || '').trim();
        if (hub === NYC_HUB) continue;
        tally.set(hub || 'No hub given', (tally.get(hub || 'No hub given') || 0) + 1);
      }

      const members = await membersByEmail([...pending, ...recent]);

      return res.status(200).json({
        success: true,
        hub: NYC_HUB,
        pending,
        recent,
        members,
        otherHubs: [...tally].map(([hub, count]) => ({ hub, count })).sort((a, b) => b.count - a.count),
      });
    } catch (error) {
      console.error('❌ Gomry review fetch error:', error);
      return res.status(502).json({ success: false, message: `Could not reach Gomry: ${error.message}` });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  // Approve or reject one application. Gomry stays the source of truth: the
  // verdict is written there first, and only a confirmed write turns into a
  // member here. `notifyApplicant` is passed straight through and never
  // defaulted, matching the guarantee the Gomry tool makes — nobody gets mailed
  // because a field was left out.
  try {
    const { applicationId, decision, notifyApplicant } = req.body || {};

    if (!applicationId) return res.status(400).json({ success: false, message: 'Missing applicationId.' });
    if (!APPLICATION_STATUSES.includes(decision)) {
      return res.status(400).json({ success: false, message: `decision must be one of ${APPLICATION_STATUSES.join(', ')}.` });
    }
    if (typeof notifyApplicant !== 'boolean') {
      return res.status(400).json({ success: false, message: 'notifyApplicant must be true or false.' });
    }

    let photo;
    try {
      photo = await resolveProfilePhoto(req.body);
    } catch (photoError) {
      return res.status(400).json({ success: false, message: photoError.message });
    }

    // Re-read the application rather than trusting the id the browser sent: the
    // hub check below is the only thing keeping this desk off another chapter's
    // queue, and it has to run against Gomry's copy.
    const application = await getApplication(applicationId);
    if (!application?.id) return res.status(404).json({ success: false, message: 'No such application on Gomry.' });
    if (!isNycApplication(application)) {
      return res.status(403).json({ success: false, message: 'That application is for another chapter — decide it in Gomry.' });
    }

    const moved = await setOneApplicationStatus(applicationId, decision, { notifyApplicant });
    if (!moved.ok) {
      return res.status(502).json({ success: false, message: `Gomry would not move that application: ${moved.reason}` });
    }

    if (decision !== 'Accepted') {
      const mailed = notifyApplicant ? ' Applicant notified by Gomry.' : '';
      return res.status(200).json({ success: true, message: `Marked ${decision} on Gomry.${mailed}` });
    }

    // Approval normally reaches us as a contact webhook, which is bursty and can
    // lag; syncing inline means the member exists by the time this responds. A
    // later delivery for the same contact is deduped on gomryContactId, so the
    // two paths cannot both create a profile.
    const synced = await syncMemberFromApplication({ ...application, status: 'Accepted' });
    if (!synced) {
      return res.status(200).json({ success: true, message: 'Accepted on Gomry, but no member profile could be created — the application has no email.' });
    }

    if (photo) {
      await CommunityProfile.updateOne({ email: synced.email }, { $set: photoUpdate(photo) });
    }

    const created = synced.created ? 'Member profile created and welcomed.' : 'Member profile already existed.';
    return res.status(200).json({ success: true, message: `Accepted on Gomry. ${created}${photo ? ' Photo saved.' : ''}` });
  } catch (error) {
    console.error('❌ Gomry decision error:', error);
    // REST answers an unknown id with a 404, which restGet raises rather than
    // returning — so the "no such application" case arrives here, not above.
    if (/→ 404/.test(error.message)) {
      return res.status(404).json({ success: false, message: 'No such application on Gomry.' });
    }
    // The status write is MCP-only, and those tokens get revoked without notice.
    if (/Gomry MCP|GOMRY_MCP_TOKEN/.test(error.message)) {
      return res.status(502).json({
        success: false,
        message: `Gomry rejected the write — the MCP token may have been revoked. (${error.message})`,
      });
    }
    return res.status(502).json({ success: false, message: `Gomry call failed: ${error.message}` });
  }
}

/**
 * The agent API (server/utils/agentApi.js) — the same New York queue for an AI
 * agent with one bearer key. Served from this function because the Hobby plan's
 * 12-function cap is already reached: vercel.json rewrites
 * /api/agent/applications[/:id[/:op]] onto /api/community/agent?id=&op=.
 */
const handleAgent = createAgentApi({
  CommunityProfile,
  WhatsAppSender,
  AgentAction,
  AgentApproval,
  AgentPhotoDrop,
  syncMember: syncMemberFromApplication,
  siteUrl: SITE_URL,
});

/**
 * The job board (server/utils/jobsApi.js), served from this function for the
 * same 12-function reason as the agent API.
 */
const handleJobs = createJobsApi({
  Job,
  JobAsk,
  CommunityProfile,
  findMember: findMemberSession,
  resolveAdmin,
  siteUrl: SITE_URL,
  notifyEmail: ADMIN_NOTIFY_EMAIL,
});

const GOMRY_WEBHOOK_CHANNELS = new Set(['application', 'contact']);

/**
 * Receiver for Gomry's two webhook channels (Impostazioni Organizzazione →
 * Integrazioni): new/updated form applications, and contact updates.
 *
 * Gomry sends no signature and publishes no payload schema, so the registered
 * URL carries a shared secret and names its own channel:
 *   POST /api/community/gomry-webhook?secret=<GOMRY_WEBHOOK_SECRET>&channel=application
 *
 * The body is stored verbatim rather than mapped inline — a delivery we failed
 * to understand is worth more on disk than dropped, and the mapping can then be
 * written against real payloads and replayed. Answers 200 for anything that
 * authenticates, so an unfamiliar shape doesn't trigger endless redelivery.
 */
async function handleGomryWebhook(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const expected = process.env.GOMRY_WEBHOOK_SECRET;
  if (!expected) {
    console.error('GomryWebhook: GOMRY_WEBHOOK_SECRET is not set — refusing delivery');
    return res.status(503).json({ success: false, message: 'Not configured' });
  }

  // Length is compared first because timingSafeEqual throws on a mismatch.
  const provided = Buffer.from(typeof req.query.secret === 'string' ? req.query.secret : '');
  const secret = Buffer.from(expected);
  if (provided.length !== secret.length || !crypto.timingSafeEqual(provided, secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  const channel = GOMRY_WEBHOOK_CHANNELS.has(req.query.channel) ? req.query.channel : 'unknown';
  const payload = (req.body && typeof req.body === 'object') ? req.body : { raw: req.body ?? null };

  // Kept for a signing header Gomry may start sending; drop the credential-bearing ones.
  const headers = { ...req.headers };
  delete headers.cookie;
  delete headers.authorization;

  // Shape is unknown, so look through the wrappers Gomry plausibly uses.
  const root = payload.data || payload.application || payload.contact || payload;
  const pick = (...keys) => {
    for (const key of keys) {
      const value = root?.[key] ?? payload?.[key];
      if (typeof value === 'string' && value) return value;
    }
    return null;
  };
  const isContact = channel === 'contact';

  const event = await GomryWebhookEvent.create({
    channel,
    payload,
    headers,
    applicationId: isContact ? pick('application_id', 'applicationId') : pick('application_id', 'applicationId', 'id'),
    contactId: isContact ? pick('contact_id', 'contactId', 'id') : pick('contact_id', 'contactId'),
    status: pick('status'),
  });

  // Logged so the first deliveries are visible in Vercel logs without a DB round-trip.
  console.log(`GomryWebhook: stored ${channel} delivery ${event._id} (keys: ${Object.keys(payload).join(', ') || 'none'})`);

  // Best-effort: an approval should become a member immediately. Never allowed to
  // fail the response — Gomry redelivers on non-2xx, and `npm run sync:gomry`
  // reconciles anything this misses (a Gomry timeout inside Vercel's 10s cap,
  // an unfamiliar payload), so dropping one here costs latency, not data.
  try {
    const applied = channel === 'application' ? await applyApplicationDelivery(payload, event)
      : channel === 'contact' ? await applyContactDelivery(payload, event)
      : null;
    if (applied) console.log(`GomryWebhook: synced member ${applied.email}${applied.created ? ' (new)' : ''}`);
  } catch (error) {
    console.error('GomryWebhook: processing failed:', error.message);
    await GomryWebhookEvent.updateOne({ _id: event._id }, { $set: { processError: error.message } });
  }

  return res.status(200).json({ success: true });
}

/**
 * Sync one accepted application into an NYC member. Shared by both channels.
 *
 * Returns {email, created} when it acted, else null. `profileOnly` stops after
 * the profile upsert: the agent API runs the welcome, invite and chapter-list
 * steps itself, keyed on which of them have happened rather than on this insert.
 */
async function syncMemberFromApplication(application, { event = null, contact = null, profileOnly = false } = {}) {
  if (String(application.status || '').toLowerCase() !== 'accepted') return null;
  if (!isNycApplication(application)) return null;

  const doc = profileFromApplication(application, contact);
  if (!doc) return null;

  const { email, seeded, gomryApplicationId, gomryContactId, ...content } = doc;
  const result = await CommunityProfile.updateOne(
    { email },
    { $setOnInsert: content, $set: { seeded, gomryApplicationId, gomryContactId } },
    { upsert: true },
  );

  if (event) {
    await GomryWebhookEvent.updateOne({ _id: event._id }, { $set: { processedAt: new Date() } });
  }
  if (profileOnly) return { email, created: result.upsertedCount > 0 };

  // Gomry acceptance is the whole approval now, so the member has no idea a
  // profile exists until we say so. Only on a genuine insert, and the helper
  // refuses anyone already emailed. An agent approval with notifyApplicant=false
  // is recorded before Gomry is written, so its webhook delivery stays quiet too.
  const profile = await CommunityProfile.findOne({ email })
    .select('firstName lastName email claimEmailCount lastClaimEmailAt whatsappInviteSentAt')
    .lean();
  const silent = await AgentApproval.exists({ applicationId: application.id, notifyApplicant: false });
  if (!silent && result.upsertedCount > 0 && profile) {
    const outcome = await sendMemberWelcome({ profile, model: CommunityProfile });
    console.log(`GomryWebhook: welcome email for application ${application.id} -> ${outcome}`);
  }

  // The direct add almost never passes (privacy settings), and WhatsApp
  // itself falls back to DMing the invite link, so skip the add and queue the
  // link DM instead, and start the sender (whatsapp-sender/run.js, a GitHub
  // Action) so it goes out within a minute and stamps whatsappInviteSentAt.
  // Only on a genuine insert, like the welcome email: members who predate the
  // sender are already in the group, and Gomry re-sends their contact
  // deliveries on unrelated edits. The job is unique per profile, so webhook
  // bursts and the admin panel's inline sync cannot queue it twice.
  if (result.upsertedCount > 0 && profile && !profile.whatsappInviteSentAt) {
    const dm = await queueGroupInviteDm({
      phone: plainAnswer(application, 'whatsapp'),
      firstName: profile.firstName,
      profileId: profile._id,
      email,
      model: WhatsAppSender,
    });
    console.log(`GomryWebhook: whatsapp invite DM for application ${application.id} -> ${dm}`);
    if (dm === 'queued') console.log(`GomryWebhook: whatsapp sender -> ${await startInviteSender()}`);
  }
  // MCP-only and the one call that dies on a revoked token, so it goes last.
  if (application.contact_id) {
    try {
      await addContactsToNycList([application.contact_id]);
    } catch (error) {
      console.warn(`GomryWebhook: chapter-list add failed for application ${application.id}: ${error.message}`);
    }
  }

  return { email, created: result.upsertedCount > 0 };
}

/**
 * An application delivery. Gomry sends these on SUBMISSION (responseStatus
 * "Pending"), not on approval, so this path mostly declines — but it still
 * handles an accepted one correctly if Gomry ever emits it.
 *
 * The delivery's own answers are never read: `applicationAnswers` is keyed by
 * localised question text, so the application is re-fetched from REST where the
 * stable question_ids and `applicant.email` live.
 */
async function applyApplicationDelivery(payload, event) {
  const { applicationId, status } = normalizeApplicationDelivery(payload);
  if (!applicationId) return null;
  if (status && status.toLowerCase() !== 'accepted') return null;

  const application = await getApplication(applicationId);
  return syncMemberFromApplication(application, { event });
}

/**
 * A contact delivery — the real approval trigger.
 *
 * Accepting an applicant adds their contact to "All Members (Approved)" and
 * fires this, which is the only webhook an approval actually produces.
 */
async function applyContactDelivery(payload, event) {
  const { contactId, lists, img } = normalizeContactDelivery(payload);
  if (!contactId || !lists.includes(APPROVED_LIST_ID)) return null;

  // Contact deliveries arrive in bursts — one list-add produced seven for the
  // same person — so skip the REST round-trip for a contact already synced. The
  // one thing worth taking from a repeat delivery is `img`: an approval made in
  // the admin panel creates the profile before Gomry has an avatar to send, so
  // this is where that photo finally arrives.
  const known = await CommunityProfile.findOne({ gomryContactId: contactId }).select('_id profilePic').lean();
  if (known) {
    if (!known.profilePic && typeof img === 'string' && img.startsWith('http')) {
      await CommunityProfile.updateOne({ _id: known._id }, { $set: { profilePic: img } });
    }
    return null;
  }

  const application = await acceptedApplicationForContact(contactId);
  if (!application) return null;

  // A contact delivery carries `img`, which an application one doesn't.
  return syncMemberFromApplication(application, { event, contact: { img } });
}

export default async function handler(req, res) {
  // CORS headers
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    await connectDB();

    const action = req.query.action;

    switch (action) {
      case 'profiles': return await handleProfiles(req, res);
      case 'submit': return await handleSubmit(req, res);
      case 'manage': return await handleManage(req, res);
      case 'session': return await handleSession(req, res);
      case 'connect': return await handleConnect(req, res);
      case 'view': return await handleView(req, res);
      case 'card': return await handleCard(req, res);
      case 'claim-request': return await handleClaimRequest(req, res);
      case 'admin': return await handleAdmin(req, res);
      case 'marketing': return await handleMarketing(req, res);
      case 'unsubscribe': return await handleUnsubscribe(req, res);
      case 'gomry-admin': return await handleGomryAdmin(req, res);
      case 'gomry-webhook': return await handleGomryWebhook(req, res);
      case 'agent': return await handleAgent(req, res, { resource: req.query.resource, id: req.query.id, op: req.query.op });
      case 'agent-photo': return await handleAgent.handlePhoto(req, res, { token: req.query.token });
      case 'jobs': return await handleJobs(req, res);
      default: return res.status(404).json({ success: false, message: 'Not found' });
    }
  } catch (error) {
    console.error('Error:', error);
    if (error.status === 400) return res.status(400).json({ success: false, message: error.message });
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: 'A profile with this email already exists.' });
    }
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(e => e.message);
      return res.status(400).json({ success: false, message: messages.join(', ') });
    }
    if (error.name === 'CastError') {
      return res.status(400).json({ success: false, message: 'Invalid id' });
    }
    return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
  }
}
