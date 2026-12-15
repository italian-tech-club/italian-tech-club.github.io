/**
 * The agent API: the New York application queue for an AI agent (Muse, as a
 * custom connector) instead of a browser driving /admin.
 *
 *   GET  /api/agent/applications?status=pending&hub=new-york
 *   GET  /api/agent/applications/:id
 *   POST /api/agent/applications/:id/approve   {notifyApplicant, profilePic?, profilePicUrl?}
 *   POST /api/agent/applications/:id/reject    {notifyApplicant}
 *   POST /api/agent/applications/:id/photo-link   → a one-use link + script that
 *        take the applicant's LinkedIn photo from the agent's own browser
 *   GET  /api/agent/members?photo=needs-upgrade|all
 *   POST /api/agent/members/:id/photo-link   same link+script for an existing
 *        member; the dropped photo saves straight onto that member
 *   GET|POST /api/agent/photo/:token           the browser side of that link
 *
 * One credential, one place: `Authorization: Bearer <ITC_AGENT_API_KEY>`. No
 * admin session, cookie, magic link or query-string key is ever read here, and
 * an unset (or short) key turns the whole API off rather than open.
 *
 * Narrower than the admin panel on purpose:
 *  - New York only. Every id is re-read from Gomry and refused unless its hub
 *    answer is New York, whatever the caller already knows.
 *  - No contact details. Responses carry no email, phone, WhatsApp number or
 *    LinkedIn URL — only whether one exists. The one exception is a photo
 *    link, whose redirect lands the agent's browser on the applicant's
 *    LinkedIn profile; each link handed out is audited.
 *  - Decisions only move Pending applications. Repeating an approval finishes
 *    whatever the first one left undone and repeats nothing that happened;
 *    reversing a decision (rejecting a member, approving a rejection) is
 *    refused and left to a human in /admin.
 *
 * The business steps are the admin panel's own — Gomry's status write
 * (setOneApplicationStatus), the member sync's profile upsert (passed in as
 * `syncMember`, the caller's syncMemberFromApplication), and the welcome email,
 * invite DM and chapter-list helpers that sync calls — so there is one
 * definition of each step. What differs is when they run: the sync runs them
 * when it creates a profile, while an approval here runs each one that has not
 * happened yet, so a request killed halfway is finished by its retry. This
 * module adds the agent-only parts around them: auth, idempotency, an approval
 * record, a per-application lock, a rate limit, and an audit row per decision.
 *
 * Deliberately free of mongoose: callers pass their models, so the express
 * route and the Vercel function can both mount it.
 */
import crypto from 'crypto';
import {
  getApplication,
  listApplications,
  setOneApplicationStatus,
  isNycApplication,
  reviewFromApplication,
  answerOf,
  profileFromApplication,
  plainAnswer,
  addContactsToNycList,
} from './gomry.js';
import { resolveProfilePhoto, photoUpdate } from './profilePhoto.js';
import { normalizeNumber, queueGroupInviteDm, startInviteSender } from './whatsapp.js';
import { sendMemberWelcome } from './memberWelcome.js';
import { SITE_URL } from './email.js';
import { linkedInSlug, photoHandoffScript } from '../../src/utils/linkedInPhoto.js';

export const AGENT_HUB = 'new-york';

// A key short enough to guess is treated as no key at all.
export const MIN_KEY_LENGTH = 32;
export const DECISIONS_PER_HOUR = 60;
// Vercel kills the function at 60s (vercel.json), and Gomry has taken 45s to
// answer one request, retried up to 4 times. Answering by this deadline keeps
// the reply JSON and the attempt audited instead of a bare platform 504.
const DEADLINE_MS = 50 * 1000;
// Covers the deadline plus one Gomry call (45s timeout) still in flight when it
// fires, and the follow-up steps that write lands: past the deadline a decision
// sends no new Gomry write, but one already sent finishes the approval, and a
// retry must not race it.
const LOCK_MS = 2 * 60 * 1000;
// The chapter list is best-effort (sync:gomry re-adds everyone), so an approval
// waits this long for it rather than Gomry's full 45s timeout.
const LIST_ADD_TIMEOUT_MS = 8 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const AUDIT_TTL_MS = 365 * 24 * HOUR_MS;
// Same window the admin review screen uses for already-accepted applications.
const ACCEPTED_WINDOW_MS = 30 * 24 * HOUR_MS;

// A photo link is good for this long; a dropped photo waits a day for approval.
const PHOTO_LINK_MS = 30 * 60 * 1000;
const DROPPED_PHOTO_MS = 24 * HOUR_MS;
const PHOTO_TOKEN_RE = /^[a-f0-9]{64}$/;

// Gomry ids are 20 alphanumerics. Checked before the id goes into a Gomry URL
// path, where `../contacts` would otherwise read a different resource.
const APPLICATION_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const STATUS_FILTERS = { pending: 'Pending', accepted: 'Accepted', rejected: 'Rejected' };
// Refusals that wrote nothing. They do not count toward the hourly limit, so a
// burst of bad requests cannot lock real decisions out.
const UNCOUNTED_RESULTS = ['rate-limited', 'bad-request', 'bad-photo', 'in-progress', 'not-found', 'other-hub', 'conflict', 'member-removed'];
const DECISIONS = { approve: 'Accepted', reject: 'Rejected' };
// The sender's job states, renamed where the raw one reads ambiguously.
const INVITE_STATUS = { pending: 'queued', sending: 'sending', sent: 'sent', failed: 'failed', skipped: 'skipped' };

const sha256 = (value) => crypto.createHash('sha256').update(value).digest();
// Own keys only: `constructor` must not read as a decision or a status.
const ownValue = (map, key) => (typeof key === 'string' && Object.hasOwn(map, key) ? map[key] : undefined);
// The agent may only point at LinkedIn's image CDN, and redirects are refused:
// a URL could come from an applicant's own answers, and the server should not
// fetch wherever that leads.
const PHOTO_URL_HOSTS = ['licdn.com'];

const keyConfigured = (key = process.env.ITC_AGENT_API_KEY) => typeof key === 'string' && key.length >= MIN_KEY_LENGTH;

/**
 * A short, one-way fingerprint of the configured key. Photo links and the
 * photos dropped through them carry it, so rotating the key voids them too.
 */
const keyFingerprint = () => sha256(process.env.ITC_AGENT_API_KEY || '').toString('hex').slice(0, 16);

/**
 * 'ok', 'missing', 'invalid', or 'unconfigured' for one Authorization header.
 *
 * Both sides are hashed first so the buffers are always the same length and
 * timingSafeEqual runs in constant time whatever the caller sent.
 */
export function checkAgentKey(authorization, expected = process.env.ITC_AGENT_API_KEY) {
  if (!keyConfigured(expected)) return 'unconfigured';
  const match = /^Bearer\s+(\S+)\s*$/i.exec(typeof authorization === 'string' ? authorization : '');
  if (!match) return 'missing';
  return crypto.timingSafeEqual(sha256(match[1]), sha256(expected)) ? 'ok' : 'invalid';
}

const fail = (error, message, extra = {}) => ({ success: false, error, message, ...extra });

/** Settle with `promise`, or with `onTimeout()` once `ms` runs out. */
function withDeadline(promise, ms, onTimeout) {
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => resolve(onTimeout()), Math.max(ms, 0));
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

/** Tag a Gomry call's failure so the error mapping can tell it from our own. */
const fromGomry = (promise) => promise.catch((error) => {
  throw Object.assign(error, { gomry: true });
});

// Gomry answered with an error (or we never called it): the write did not
// happen. Anything else, a timeout or a dropped connection, may have landed.
const gomryRefusedCall = (error) => /Gomry MCP|GOMRY_MCP_TOKEN/.test(error.message);

function gomryFailure(error) {
  if (gomryRefusedCall(error)) {
    return { status: 502, body: fail('gomry-write-failed', 'Gomry refused the status write; its MCP token may have been revoked.') };
  }
  if (/→ 404/.test(error.message)) {
    return { status: 404, body: fail('not-found', 'No such application on Gomry.') };
  }
  return { status: 502, body: fail('gomry-unavailable', 'Gomry did not answer. Try again in a minute.') };
}

function parseBody(raw) {
  if (raw && typeof raw === 'object' && !Buffer.isBuffer(raw)) return raw;
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : raw;
  if (typeof text !== 'string' || !text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

// Applicants sometimes put contact details in the free-text answers ("reach me
// at ..."). Those answers are what a reviewer reads, so they are kept, minus
// anything that would reach the person.
const EMAIL_RE = /[^\s@<>()[\]"',;:]+@[^\s@<>()[\]"',;:]+\.[A-Za-z]{2,}/g;
const LINKEDIN_RE = /(?:https?:\/\/)?(?:[\w-]+\.)*(?:linkedin\.com|lnkd\.in)\/\S*/gi;
const DIGIT_RUN_RE = /\+?\d[\d\s()./-]{7,}\d/g;

function withoutContacts(text) {
  if (!hasText(text)) return null;
  return text
    .replace(EMAIL_RE, '[email removed]')
    .replace(LINKEDIN_RE, '[LinkedIn link removed]')
    // Nine digits or more reads as a phone number; years and date ranges have fewer.
    .replace(DIGIT_RUN_RE, (run) => (run.replace(/\D/g, '').length >= 9 ? '[phone removed]' : run));
}

function listAnswer(application, key) {
  const answer = answerOf(application, key);
  const items = Array.isArray(answer) ? answer : String(answer ?? '').split(',');
  return items.map((item) => String(item ?? '').trim()).filter(Boolean);
}

/**
 * The applicant as the agent sees them: everything a reviewer reads to judge
 * fit, and only flags for the ways to reach them.
 */
function applicantView(application) {
  const review = reviewFromApplication(application);
  return {
    id: review.id,
    firstName: review.firstName,
    lastName: review.lastName,
    status: review.status,
    hub: review.hub,
    city: review.city || null,
    jobTitle: review.jobTitle || null,
    company: review.company || null,
    appliedAt: review.submittedAt,
    referredBy: withoutContacts(review.referral),
    expertise: listAnswer(application, 'expertise'),
    motivation: withoutContacts(review.motivation),
    special: withoutContacts(review.special),
    gdprConsent: review.gdprConsent,
    hasLinkedIn: Boolean(review.linkedIn),
    hasWhatsApp: Boolean(normalizeNumber(review.whatsapp)),
  };
}

const memberView = (profile) => ({
  id: String(profile._id),
  status: profile.status,
  memberNumber: profile.memberNumber ?? null,
  claimed: Boolean(profile.claimed),
  hasPhoto: Boolean(profile.hasPhoto),
  welcomeEmailSentAt: profile.lastClaimEmailAt || null,
});

/**
 * Where the WhatsApp group-invite DM stands. null before there is a member to
 * invite; otherwise the queued job, or why there is none.
 */
function inviteView(application, profile, job) {
  if (!profile) return null;
  if (job) {
    return {
      status: INVITE_STATUS[job.status] || job.status,
      queuedAt: job.createdAt || null,
      sentAt: job.sentAt || null,
      attempts: job.attempts || 0,
    };
  }
  if (profile.whatsappInviteSentAt) {
    return { status: 'sent', queuedAt: null, sentAt: profile.whatsappInviteSentAt, attempts: null };
  }
  // The sync queues a DM only when it creates the profile (an approval here
  // queues one whenever none exists), so a member approved elsewhere whose
  // profile already existed, or who joined before invites were automated
  // (2026-12-07), has no job — as does anyone without a usable number.
  const number = normalizeNumber(reviewFromApplication(application).whatsapp);
  const reason = number === '' ? 'no-number' : number === null ? 'bad-number' : 'never-queued';
  return { status: 'not-queued', reason };
}


const MEMBER_ID_RE = /^[a-f0-9]{24}$/i;
export const PHOTO_TARGET_WIDTH = 800;

/** Pixel width of a stored data-URL photo (JPEG/PNG/WebP/GIF), or null. */
export function photoWidth(dataUrl) {
  const match = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || '').trim());
  if (!match) return null;
  const b = Buffer.from(match[1], 'base64');
  try {
    if (b.length > 24 && b.toString('ascii', 1, 4) === 'PNG') return b.readUInt32BE(16);
    if (b.length > 10 && b.toString('ascii', 0, 3) === 'GIF') return b.readUInt16LE(6);
    if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const kind = b.toString('ascii', 12, 16);
      if (kind === 'VP8X') return 1 + b.readUIntLE(24, 3);
      if (kind === 'VP8L') return 1 + (((b[22] & 0x3f) << 8) | b[21]);
      if (kind === 'VP8 ') return b.readUInt16LE(26) & 0x3fff;
      return null;
    }
    if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i += 1; continue; }
        const marker = b[i + 1];
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return b.readUInt16BE(i + 7);
        }
        const len = b.readUInt16BE(i + 2);
        if (len < 2) return null;
        i += 2 + len;
      }
    }
  } catch { return null; }
  return null;
}

export function createAgentApi({
  CommunityProfile,
  WhatsAppSender,
  AgentAction,
  AgentApproval,
  AgentPhotoDrop,
  syncMember,
  deadlineMs = DEADLINE_MS,
  listAddTimeoutMs = LIST_ADD_TIMEOUT_MS,
  siteUrl = SITE_URL,
}) {
  /**
   * Member profile + invite job for each application, matched on applicant
   * email or Gomry application id. The photo is reduced to a flag inside the
   * query: a stored photo is a data URL of a few hundred KB.
   */
  async function lookupMembers(applications) {
    const emails = [...new Set(applications.map((a) => reviewFromApplication(a).email).filter(Boolean))];
    const ids = applications.map((a) => a.id).filter(Boolean);

    const profiles = await CommunityProfile.aggregate([
      { $match: { $or: [{ email: { $in: emails } }, { gomryApplicationId: { $in: ids } }] } },
      {
        $project: {
          email: 1,
          gomryApplicationId: 1,
          status: 1,
          memberNumber: 1,
          claimed: 1,
          lastClaimEmailAt: 1,
          whatsappInviteSentAt: 1,
          hasPhoto: { $gt: [{ $strLenBytes: { $ifNull: ['$profilePic', ''] } }, 0] },
        },
      },
    ]);

    const jobs = profiles.length
      ? await WhatsAppSender.find({ kind: 'job', profileId: { $in: profiles.map((p) => p._id) } })
        .select('profileId status attempts createdAt sentAt')
        .lean()
      : [];
    const jobByProfile = new Map(jobs.map((job) => [String(job.profileId), job]));

    return (application) => {
      const email = reviewFromApplication(application).email;
      const profile = profiles.find((p) => (email && p.email === email) || p.gomryApplicationId === application.id) || null;
      return { profile, job: profile ? jobByProfile.get(String(profile._id)) || null : null };
    };
  }

  function fullView(application, lookup) {
    const { profile, job } = lookup(application);
    return {
      ...applicantView(application),
      hasPhoto: Boolean(profile?.hasPhoto),
      member: profile ? memberView(profile) : null,
      whatsappInvite: inviteView(application, profile, job),
    };
  }

  const viewOf = async (application) => fullView(application, await lookupMembers([application]));

  async function savePhoto(profileId, photo) {
    await CommunityProfile.updateOne({ _id: profileId }, { $set: photoUpdate(photo) });
    return 'saved';
  }

  /** Read the application from Gomry and refuse it unless it is New York's. */
  async function nycApplication(id) {
    const application = await fromGomry(getApplication(id));
    if (!application?.id) return { refusal: { status: 404, body: fail('not-found', 'No such application on Gomry.') } };
    if (!isNycApplication(application)) {
      return { refusal: { status: 403, body: fail('other-hub', 'That application belongs to another chapter. This API decides New York applications only.') } };
    }
    return { application };
  }

  async function list(query = {}) {
    const hub = String(query.hub ?? AGENT_HUB).trim().toLowerCase().replace(/[\s_]+/g, '-');
    if (hub !== AGENT_HUB) {
      return { status: 400, body: fail('other-hub', 'This API covers the New York chapter only (hub=new-york).') };
    }
    const statusKey = String(query.status ?? 'pending').trim().toLowerCase();
    const status = ownValue(STATUS_FILTERS, statusKey);
    if (!status) {
      return { status: 400, body: fail('bad-request', `status must be one of ${Object.keys(STATUS_FILTERS).join(', ')}.`) };
    }

    const submittedAfter = status === 'Accepted' ? new Date(Date.now() - ACCEPTED_WINDOW_MS).toISOString() : null;
    const applications = (await fromGomry(listApplications({ status, submittedAfter })))
      .filter(isNycApplication)
      .sort((a, b) => new Date(b.submitted_at ?? b.created_at ?? 0) - new Date(a.submitted_at ?? a.created_at ?? 0));
    const lookup = await lookupMembers(applications);

    return {
      status: 200,
      body: {
        success: true,
        hub: AGENT_HUB,
        status: statusKey,
        count: applications.length,
        applications: applications.map((application) => fullView(application, lookup)),
      },
    };
  }

  async function detail(id) {
    const { application, refusal } = await nycApplication(id);
    if (refusal) return refusal;
    return { status: 200, body: { success: true, hub: AGENT_HUB, application: await viewOf(application) } };
  }

  /**
   * Record the attempt, then count it. Writing first means concurrent requests
   * all see each other, so a burst cannot slip past the limit together.
   *
   * Returns the audit row's id, plus `retryAfter` (seconds) when the attempt is
   * over the limit: the time until enough counted rows leave the window for it
   * to fit. Refusals are not counted, so a flood of them cannot extend its own
   * lockout.
   */
  async function reserveDecision(audit) {
    const row = await AgentAction.create({
      kind: 'decision',
      ...audit,
      result: 'started',
      expiresAt: new Date(Date.now() + AUDIT_TTL_MS),
    });
    const counted = {
      kind: 'decision',
      createdAt: { $gte: new Date(Date.now() - HOUR_MS) },
      result: { $nin: UNCOUNTED_RESULTS },
    };
    const used = await AgentAction.countDocuments(counted);
    if (used <= DECISIONS_PER_HOUR) return { rowId: row._id };

    // This attempt fits once `used - DECISIONS_PER_HOUR` of the others age out;
    // the last of those to go is the one to wait for.
    const [blocking] = await AgentAction.find({ ...counted, _id: { $ne: row._id } })
      .sort({ createdAt: 1 })
      .skip(used - DECISIONS_PER_HOUR - 1)
      .limit(1)
      .select('createdAt')
      .lean();
    const waitMs = blocking ? blocking.createdAt.getTime() + HOUR_MS - Date.now() : 60 * 1000;
    return { rowId: row._id, retryAfter: Math.max(1, Math.ceil(waitMs / 1000)) };
  }

  /**
   * Take the decision lock for one application, or report it held. A lock row
   * that exists but has run out matches the filter and is simply taken over;
   * one still live fails the upsert on the unique index.
   */
  async function acquireLock(applicationId) {
    const now = Date.now();
    // Each holder releases only its own lock, never one taken over after it ran out.
    const token = crypto.randomBytes(12).toString('hex');
    try {
      await AgentAction.updateOne(
        { kind: 'lock', applicationId, lockedUntil: { $lte: new Date(now) } },
        { $set: { token, lockedUntil: new Date(now + LOCK_MS), expiresAt: new Date(now + LOCK_MS) } },
        { upsert: true },
      );
      return token;
    } catch (error) {
      if (error.code === 11000) return null;
      throw error;
    }
  }

  const releaseLock = (applicationId, token) => AgentAction.deleteOne({ kind: 'lock', applicationId, token })
    .catch((error) => console.error(`AgentAPI: could not release lock on ${applicationId}: ${error.message}`));

  /** A 200 with the application as it now stands. */
  async function answer(application, result, message, extra = {}) {
    const view = await viewOf(application);
    const noMember = application.status === 'Accepted' && !view.member
      ? ' No member profile exists: the application has no email.'
      : '';
    return {
      status: 200,
      body: { success: true, result, message: `${message}${noMember}`, ...extra, hub: AGENT_HUB, application: view },
    };
  }

  async function conflict(application, current) {
    return {
      status: 409,
      body: fail('conflict', `This application is ${current || 'in an unknown state'} on Gomry. Only Pending applications can be decided here; change it in /admin.`, {
        hub: AGENT_HUB,
        application: await viewOf(application),
      }),
    };
  }

  const gomryRefused = (moved) => ({ status: 502, body: fail('gomry-refused', `Gomry would not move that application: ${moved.reason}`) });

  /** Put the contact on the New York Chapter list, waiting at most listAddTimeoutMs. */
  function addToChapterList(application) {
    if (!application.contact_id) return 'no-contact';
    const adding = addContactsToNycList([application.contact_id]).then(
      () => 'added',
      (error) => {
        console.warn(`AgentAPI: chapter-list add failed for application ${application.id}: ${error.message}`);
        return 'failed';
      },
    );
    return withDeadline(adding, listAddTimeoutMs, () => 'still-running');
  }

  /**
   * Make an accepted application a complete member: profile, photo, welcome
   * email (if the approval asked for one), WhatsApp invite, chapter list. Each
   * step runs only if it has not happened yet, so calling this again after a
   * request died halfway finishes the job without repeating any of it.
   *
   * Returns the photo outcome.
   */
  async function finishApproval(application, { notifyApplicant, photo, profileId = null }) {
    const fields = 'firstName lastName email status claimEmailCount lastClaimEmailAt whatsappInviteSentAt';
    const email = profileFromApplication(application)?.email;
    let profile = profileId ? await CommunityProfile.findOne({ _id: profileId }).select(fields).lean() : null;
    // The sync creates the profile, or links the one with the application's
    // email. A member already known whose email has changed since is used as
    // is: upserting by the old email would try to make a second profile.
    if (!profile || profile.email === email) {
      await syncMember(application, { profileOnly: true });
      profile = email ? await CommunityProfile.findOne({ email }).select(fields).lean() : null;
    }
    if (!profile) return photo ? 'no-member' : 'not-provided';

    // Remembered first, so a retry can tell "never created" from "deleted since".
    await AgentApproval.updateOne({ applicationId: application.id }, { $set: { profileId: profile._id } });

    if (photo) await savePhoto(profile._id, photo);
    if (profile.status === 'pending') {
      // Started on the site's own member form and never approved there: this
      // approval is what makes it a member.
      await CommunityProfile.updateOne(
        { _id: profile._id, status: 'pending' },
        { $set: { status: profileFromApplication(application).status } },
      );
    }

    // sendMemberWelcome refuses anyone already emailed, atomically.
    const welcome = notifyApplicant ? await sendMemberWelcome({ profile, model: CommunityProfile }) : 'not-requested';
    let invite = 'already-sent';
    if (!profile.whatsappInviteSentAt) {
      // One job per profile (unique index), so this never queues a second DM.
      invite = await queueGroupInviteDm({
        phone: plainAnswer(application, 'whatsapp'),
        firstName: profile.firstName,
        profileId: profile._id,
        email: profile.email,
        model: WhatsAppSender,
      });
      if (invite === 'queued') invite = `queued, sender ${await startInviteSender()}`;
    }
    const listed = await addToChapterList(application);
    console.log(`AgentAPI: approval ${application.id}: welcome ${welcome}, invite ${invite}, chapter list ${listed}`);
    return photo ? 'saved' : 'not-provided';
  }

  /**
   * Approve an application already Accepted on Gomry: finish what the
   * approval left undone, or nothing if it was not this API's to finish.
   */
  async function reapprove(application, { notifyApplicant, photo }) {
    const record = await AgentApproval.findOne({ applicationId: application.id }).lean();
    if (record?.profileId && !(await CommunityProfile.exists({ _id: record.profileId }))) {
      return {
        status: 409,
        body: fail('member-removed', 'This applicant was approved here, but their member profile has since been deleted. It is not recreated; restore it in /admin if that was a mistake.', {
          hub: AGENT_HUB,
          application: await viewOf(application),
        }),
      };
    }

    const { profile } = (await lookupMembers([application]))(application);
    if (record?.alreadyMember || (!record && profile)) {
      // A member before this application, or approved in /admin or on Gomry
      // with its profile made there: those steps are not this API's to redo.
      const photoResult = !photo ? 'not-provided' : profile ? await savePhoto(profile._id, photo) : 'no-member';
      return answer(application, 'already-accepted', 'Already accepted on Gomry. Nothing was sent.', { photo: photoResult });
    }

    // No record and no profile: accepted on Gomry with the webhook lost. This
    // call's notifyApplicant decides the welcome, as if it had approved it.
    if (!record) {
      await AgentApproval.updateOne(
        { applicationId: application.id },
        { $setOnInsert: { notifyApplicant, alreadyMember: false } },
        { upsert: true },
      );
    }
    const photoResult = await finishApproval(application, {
      notifyApplicant: record ? record.notifyApplicant : notifyApplicant,
      photo,
      profileId: record?.profileId || profile?._id || null,
    });
    return answer(application, 'already-accepted', 'Already accepted on Gomry. Nothing was sent twice; any step that had not happened yet was completed.', { photo: photoResult });
  }

  async function approve(application, { notifyApplicant, photo }, stillLive) {
    const current = String(application.status || '');
    if (current === 'Accepted') return reapprove(application, { notifyApplicant, photo });
    if (current !== 'Pending') return conflict(application, current);

    // Already a member here (from the roster, the site form, or an earlier
    // application): accept silently and touch nothing else. Gomry would
    // otherwise send them an acceptance for a club they are already in.
    const { profile } = (await lookupMembers([application]))(application);
    const alreadyMember = Boolean(profile && profile.status !== 'pending' && profile.gomryApplicationId !== application.id);
    const notify = alreadyMember ? false : notifyApplicant;

    stillLive();
    // Recorded before Gomry is written: if this request dies after the write,
    // the retry knows what was asked, and the Gomry webhook the write sets off
    // knows to stay quiet for a silent approval.
    const previous = await AgentApproval.findOne({ applicationId: application.id }).lean();
    await AgentApproval.updateOne(
      { applicationId: application.id },
      { $set: { notifyApplicant: notify, alreadyMember, ...(alreadyMember ? { profileId: profile._id } : {}) } },
      { upsert: true },
    );
    // When Gomry did not move it, the record goes back to what it was: a
    // leftover "silent" record would mute whoever approves them next.
    const restore = () => (previous
      ? AgentApproval.updateOne({ applicationId: application.id }, {
        $set: { notifyApplicant: previous.notifyApplicant, alreadyMember: previous.alreadyMember, profileId: previous.profileId },
      })
      : AgentApproval.deleteOne({ applicationId: application.id }));
    let moved;
    try {
      moved = await fromGomry(setOneApplicationStatus(application.id, 'Accepted', { notifyApplicant: notify }));
    } catch (error) {
      if (gomryRefusedCall(error)) await restore();
      throw error;
    }
    if (!moved.ok) {
      await restore();
      return gomryRefused(moved);
    }
    const accepted = { ...application, status: 'Accepted' };

    if (alreadyMember) {
      const photoResult = photo ? await savePhoto(profile._id, photo) : 'not-provided';
      return answer(accepted, 'already-member', `Accepted on Gomry without notifying them: they already have a member profile here (${profile.status}). No welcome email or WhatsApp invite was sent.`, { photo: photoResult });
    }

    // Gomry has moved, so the approval is real: from here it runs to the end
    // even past the deadline. Every step is safe to repeat, and a member left
    // half made is worse than one finished late.
    const photoResult = await finishApproval(accepted, { notifyApplicant, photo, profileId: profile?._id || null });
    const notified = notifyApplicant ? 'Gomry notified the applicant.' : 'The applicant was not notified.';
    return answer(accepted, 'accepted', `Accepted on Gomry. ${notified}`, { photo: photoResult });
  }

  async function reject(application, { notifyApplicant }, stillLive) {
    const current = String(application.status || '');
    if (current === 'Rejected') return answer(application, 'already-rejected', 'Already rejected on Gomry. Nothing was sent.');
    if (current !== 'Pending') return conflict(application, current);

    stillLive();
    const moved = await fromGomry(setOneApplicationStatus(application.id, 'Rejected', { notifyApplicant }));
    if (!moved.ok) return gomryRefused(moved);
    const notified = notifyApplicant ? 'Gomry notified the applicant.' : 'The applicant was not notified.';
    return answer({ ...application, status: 'Rejected' }, 'rejected', `Rejected on Gomry. ${notified}`);
  }

  /**
   * Approve or reject one application. Returns {status, body}.
   *
   * `run.abandoned` turns true when the caller has already been told the
   * deadline passed. From then on no Gomry status write is sent: the caller
   * may be retrying, and two writes would notify the applicant twice. A write
   * already sent is not undone; the approval it makes finishes on its own.
   */
  async function decide(id, action, body, audit, run = { abandoned: false }) {
    const stillLive = () => {
      if (run.abandoned) throw Object.assign(new Error('stopped after the deadline'), { abandoned: true });
    };
    const { notifyApplicant } = body;
    if (typeof notifyApplicant !== 'boolean') {
      return { status: 400, body: fail('bad-request', 'notifyApplicant must be true or false.') };
    }
    audit.notifyApplicant = notifyApplicant;

    let photo = null;
    let dropped = null;
    if (action === 'approve') {
      audit.photo = hasText(body.profilePic) ? 'bytes' : hasText(body.profilePicUrl) ? 'url' : null;
      try {
        photo = await resolveProfilePhoto(body, { urlHosts: PHOTO_URL_HOSTS });
      } catch (photoError) {
        // Refused before anything is written, so a retry without (or with a
        // better) photo is safe.
        const hint = audit.photo === 'url' ? ' Send the image bytes as profilePic (a data: URL) instead.' : '';
        return { status: 400, body: fail('bad-photo', `${photoError.message}${hint}`) };
      }
      if (!photo) {
        // No photo in the request: use one the agent's browser dropped off.
        dropped = await AgentPhotoDrop.findOne({
          applicationId: id,
          keyId: keyFingerprint(),
          photo: { $ne: null },
          appliedAt: null,
          expiresAt: { $gt: new Date() },
        }).sort({ droppedAt: -1 }).lean();
        if (dropped) {
          photo = dropped.photo;
          audit.photo = 'drop';
        }
      }
    }

    stillLive();
    const lockToken = await acquireLock(id);
    if (!lockToken) {
      return { status: 409, body: fail('in-progress', 'A decision on this application is already in progress. Retry in two minutes.') };
    }

    try {
      const { application, refusal } = await nycApplication(id);
      if (refusal) return refusal;
      if (action === 'reject') return await reject(application, { notifyApplicant }, stillLive);
      const outcome = await approve(application, { notifyApplicant, photo }, stillLive);
      if (dropped && outcome.body.photo === 'saved') {
        await AgentPhotoDrop.updateOne({ _id: dropped._id }, { $set: { appliedAt: new Date() } });
      }
      return outcome;
    } finally {
      await releaseLock(id, lockToken);
    }
  }

  /** Map a decision's failure to its answer; null when it stopped at the deadline. */
  function decisionFailure(error, op, id) {
    if (error.abandoned) {
      console.warn(`AgentAPI: ${op} ${id} stopped after its deadline; nothing was written`);
      return null;
    }
    // A failure after Gomry moved the status is safe to retry: the retry finds
    // it decided and finishes the steps it missed.
    if (error.gomry) {
      console.error(`AgentAPI: Gomry call failed on ${op} ${id}: ${error.message}`);
      return gomryFailure(error);
    }
    console.error(`AgentAPI: ${op} ${id} failed:`, error);
    return { status: 500, body: fail('internal', 'Something went wrong on our side. Retrying is safe.') };
  }

  /**
   * A one-use link for taking the applicant's LinkedIn photo from the agent's
   * own browser, where LinkedIn lets a page read its photos. Our server cannot
   * (LinkedIn's image server answers it 403).
   *
   * The JSON carries no LinkedIn address, but `openUrl` (ours) redirects
   * there, so whoever holds the key can learn it: each link handed out is
   * recorded in agent_actions. The script, run on that tab, shrinks the photo and navigates to
   * /agent-photo.html with it in the fragment, and that page hands it to
   * POST /api/agent/photo/:token from our own origin.
   */
  async function photoLink(id) {
    const { application, refusal } = await nycApplication(id);
    if (refusal) return refusal;
    const slug = linkedInSlug(answerOf(application, 'linkedin'));
    if (!slug) return { status: 409, body: fail('no-linkedin', 'This applicant gave no LinkedIn profile link.') };

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + PHOTO_LINK_MS);
    await AgentAction.create({
      kind: 'photo-link',
      applicationId: id,
      result: 'link-created',
      httpStatus: 200,
      expiresAt: new Date(Date.now() + AUDIT_TTL_MS),
    });
    await AgentPhotoDrop.create({ tokenHash: sha256(token).toString('hex'), applicationId: id, slug, keyId: keyFingerprint(), expiresAt });
    console.log(`AgentAPI: photo link for ${id}`);
    return {
      status: 200,
      body: {
        success: true,
        hub: AGENT_HUB,
        applicationId: id,
        openUrl: `${siteUrl}/api/agent/photo/${token}`,
        script: photoHandoffScript(`${siteUrl}/agent-photo.html`, { token }),
        expiresAt,
        steps: [
          'Open openUrl in the browser where you are signed in to LinkedIn. It lands on the applicant\'s profile.',
          `Run script in that tab. It sends the photo to ${new URL(siteUrl).host}; the page it opens says whether it was received.`,
          'Approve the application without profilePic: the photo is used automatically. If it is already approved, the photo goes straight onto the member profile.',
        ],
      },
    };
  }


  async function listMembers(query = {}) {
    const filter = String(query.photo ?? 'needs-upgrade').trim().toLowerCase();
    if (!['needs-upgrade', 'all'].includes(filter)) {
      return { status: 400, body: fail('bad-request', 'photo must be needs-upgrade or all.') };
    }
    const profiles = await CommunityProfile.find({ status: { $in: ['approved', 'unclaimed'] } })
      .select('firstName lastName status linkedIn profilePic').lean();
    const members = profiles.map((profile) => {
      const width = photoWidth(profile.profilePic);
      return {
        id: String(profile._id),
        name: `${profile.firstName || ''} ${profile.lastName || ''}`.trim(),
        status: profile.status,
        hasLinkedIn: Boolean(linkedInSlug(profile.linkedIn)),
        hasPhoto: Boolean(profile.profilePic),
        photoWidth: width,
        needsUpgrade: !profile.profilePic || width === null || width < PHOTO_TARGET_WIDTH,
      };
    }).filter((m) => filter === 'all' || m.needsUpgrade);
    return { status: 200, body: { success: true, hub: AGENT_HUB, photo: filter, count: members.length, members } };
  }

  async function memberPhotoLink(id) {
    if (typeof id !== 'string' || !MEMBER_ID_RE.test(id)) {
      return { status: 400, body: fail('bad-request', 'That is not a member id.') };
    }
    const profile = await CommunityProfile.findOne({ _id: id, status: { $in: ['approved', 'unclaimed'] } })
      .select('firstName lastName linkedIn').lean();
    if (!profile) return { status: 404, body: fail('not-found', 'No such member.') };
    const slug = linkedInSlug(profile.linkedIn);
    if (!slug) return { status: 409, body: fail('no-linkedin', 'This member has no LinkedIn profile link on file.') };
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + PHOTO_LINK_MS);
    await AgentAction.create({
      kind: 'photo-link', applicationId: `member:${id}`, result: 'link-created', httpStatus: 200,
      expiresAt: new Date(Date.now() + AUDIT_TTL_MS),
    });
    await AgentPhotoDrop.create({ tokenHash: sha256(token).toString('hex'), profileId: profile._id, slug, keyId: keyFingerprint(), expiresAt });
    console.log(`AgentAPI: member photo link for ${id}`);
    return {
      status: 200,
      body: {
        success: true, hub: AGENT_HUB, memberId: id,
        openUrl: `${siteUrl}/api/agent/photo/${token}`,
        script: photoHandoffScript(`${siteUrl}/agent-photo.html`, { token }),
        expiresAt,
        steps: [
          'Open openUrl in the browser where you are signed in to LinkedIn. It lands on the member\'s profile.',
          `Run script in that tab. It fetches the 800px render and sends the photo to ${new URL(siteUrl).host}; it saves straight onto the member.`,
          'Verify with GET /api/agent/members?photo=all that photoWidth is 800.',
        ],
      },
    };
  }

  /** The drop record a browser-side token names, while it is still usable. */
  async function liveDrop(token) {
    if (typeof token !== 'string' || !PHOTO_TOKEN_RE.test(token)) return null;
    return AgentPhotoDrop.findOne({
      tokenHash: sha256(token).toString('hex'),
      keyId: keyFingerprint(),
      droppedAt: null,
      expiresAt: { $gt: new Date() },
    }).lean();
  }

  const goneLink = { status: 410, body: fail('link-expired', 'This photo link has expired or was already used. Ask the agent API for a new one (POST .../photo-link).') };

  /** Save a dropped photo now if the applicant is already a member. */
  async function applyDrop(drop) {
    if (drop.profileId) {
      const member = await CommunityProfile.findOne({ _id: drop.profileId }).select('_id').lean();
      if (!member) return false;
      await savePhoto(member._id, drop.photo);
      await AgentPhotoDrop.updateOne({ _id: drop._id }, { $set: { appliedAt: new Date() } });
      return true;
    }
    const record = await AgentApproval.findOne({ applicationId: drop.applicationId }).lean();
    const profile = record?.profileId
      ? await CommunityProfile.findOne({ _id: record.profileId }).select('_id').lean()
      : await CommunityProfile.findOne({ gomryApplicationId: drop.applicationId }).select('_id').lean();
    if (!profile) return false;
    await savePhoto(profile._id, drop.photo);
    await AgentPhotoDrop.updateOne({ _id: drop._id }, { $set: { appliedAt: new Date() } });
    return true;
  }

  async function dropPhoto(token, body) {
    const drop = await liveDrop(token);
    if (!drop) return goneLink;
    if (linkedInSlug(body?.profile) !== drop.slug) {
      return {
        status: 409,
        body: fail('wrong-profile', 'This photo came from a different LinkedIn profile than the applicant\'s. Open the link the agent API gave you and run the script on the page it lands on.'),
      };
    }
    let photo;
    try {
      const raw = typeof body?.photo === 'string' ? body.photo : '';
      photo = await resolveProfilePhoto(raw.startsWith('data:') ? { profilePic: raw } : { profilePicUrl: raw }, { urlHosts: PHOTO_URL_HOSTS });
    } catch (error) {
      return { status: 400, body: fail('bad-photo', `The photo could not be used: ${error.message}`) };
    }
    if (!photo) return { status: 400, body: fail('bad-photo', 'No photo was sent.') };

    // Used once: a second drop with the same link finds nothing.
    const taken = await AgentPhotoDrop.findOneAndUpdate(
      { _id: drop._id, droppedAt: null },
      { $set: { photo, droppedAt: new Date(), expiresAt: new Date(Date.now() + DROPPED_PHOTO_MS) } },
      { new: true },
    ).lean();
    if (!taken) return goneLink;

    const applied = await applyDrop(taken);
    console.log(`AgentAPI: photo dropped for ${drop.profileId ? `member:${drop.profileId}` : drop.applicationId} -> ${applied ? 'saved on the member' : 'waiting for approval'}`);
    return {
      status: 200,
      body: {
        success: true,
        result: applied ? 'saved' : 'waiting-for-approval',
        message: applied
          ? 'Photo received and saved on the member profile. You can close this tab.'
          : 'Photo received. Approve the application and it will be added to the member profile. You can close this tab.',
      },
    };
  }

  /**
   * The browser side of a photo link: GET redirects to the applicant's
   * LinkedIn profile, POST receives the photo from /agent-photo.html. The
   * one-use token in the path is the only credential: no API key is read from
   * the request. An unset key still turns this side off, like the rest of the
   * API, and a rotated one voids every token made with the old key.
   */
  async function handlePhotoRequest(req, res, { token } = {}) {
    res.setHeader('Cache-Control', 'no-store');
    if (!keyConfigured()) {
      return res.status(503).json(fail('not-configured', 'The agent API is not configured.'));
    }
    // The token is in this URL: never pass it on to LinkedIn.
    res.setHeader('Referrer-Policy', 'no-referrer');
    let outcome;
    try {
      if (req.method === 'GET') {
        const drop = await liveDrop(token);
        if (!drop) {
          outcome = goneLink;
        } else {
          res.setHeader('Location', `https://www.linkedin.com/in/${encodeURIComponent(drop.slug)}/`);
          return res.status(302).end();
        }
      } else if (req.method === 'POST') {
        outcome = await dropPhoto(token, parseBody(req.body));
      } else {
        outcome = { status: 405, allow: 'GET, POST', body: fail('method-not-allowed', 'Use GET or POST.') };
      }
    } catch (error) {
      console.error('AgentAPI: photo drop failed:', error);
      outcome = { status: 500, body: fail('internal', 'Something went wrong on our side. Ask the agent API for a new photo link and try again.') };
    }
    if (outcome.allow) res.setHeader('Allow', outcome.allow);
    return res.status(outcome.status).json(outcome.body);
  }

  /**
   * Log the outcome, and close the audit row the attempt opened (if any).
   * `late` records how a decision ended after its caller was told 504: the
   * row keeps the 504 it answered and takes the real result.
   */
  async function finishAudit(rowId, audit, { status, body }, startedAt, { late = false } = {}) {
    const result = body.result || body.error || null;
    const durationMs = Date.now() - startedAt;
    console.log(`AgentAPI: ${audit.action} ${audit.applicationId} -> ${result} (${late ? 'after its 504' : status}, ${durationMs}ms, notify=${audit.notifyApplicant}, photo=${audit.photo || 'none'})`);
    const fields = late ? { result, durationMs, late: true } : { ...audit, result, httpStatus: status, durationMs };
    try {
      if (rowId) {
        await AgentAction.updateOne({ _id: rowId }, { $set: fields });
      } else {
        await AgentAction.create({ kind: 'decision', ...fields, expiresAt: new Date(Date.now() + AUDIT_TTL_MS) });
      }
    } catch (error) {
      console.error(`AgentAPI: audit write failed for ${audit.applicationId}: ${error.message}`);
    }
  }

  const readTimeout = () => ({ status: 504, body: fail('timeout', 'Gomry is slow to answer. Try again in a minute.') });
  const decisionTimeout = () => ({
    status: 504,
    body: fail('timeout', 'Gomry is slow and this decision did not finish in time. Send the same request again to finish it: that is safe, completes whatever is missing and sends nothing twice. It may answer 409 in-progress for up to two minutes first.'),
  });

  async function route(req, { resource, id, op }, deadlineAt) {
    if (resource === 'members') {
      if (id === undefined || id === null || id === '') {
        if (req.method !== 'GET') return { status: 405, allow: 'GET', body: fail('method-not-allowed', 'Use GET.') };
        return withDeadline(listMembers(req.query), deadlineAt - Date.now(), readTimeout);
      }
      if (op !== 'photo-link') return { status: 404, body: fail('not-found', 'Unknown action. Use photo-link.') };
      if (req.method !== 'POST') return { status: 405, allow: 'POST', body: fail('method-not-allowed', 'Use POST.') };
      return withDeadline(memberPhotoLink(id), deadlineAt - Date.now(), readTimeout);
    }
    if (resource && resource !== 'applications') {
      return { status: 404, body: fail('not-found', 'Unknown resource. Use applications or members.') };
    }
    if (id === undefined || id === null || id === '') {
      if (req.method !== 'GET') return { status: 405, allow: 'GET', body: fail('method-not-allowed', 'Use GET.') };
      return withDeadline(list(req.query), deadlineAt - Date.now(), readTimeout);
    }
    if (typeof id !== 'string' || !APPLICATION_ID_RE.test(id)) {
      return { status: 400, body: fail('bad-request', 'That is not a Gomry application id.') };
    }
    if (!op) {
      if (req.method !== 'GET') return { status: 405, allow: 'GET', body: fail('method-not-allowed', 'Use GET.') };
      return withDeadline(detail(id), deadlineAt - Date.now(), readTimeout);
    }
    if (op === 'photo-link') {
      if (req.method !== 'POST') return { status: 405, allow: 'POST', body: fail('method-not-allowed', 'Use POST.') };
      return withDeadline(photoLink(id), deadlineAt - Date.now(), readTimeout);
    }
    if (!ownValue(DECISIONS, op)) return { status: 404, body: fail('not-found', 'Unknown action. Use approve, reject or photo-link.') };
    if (req.method !== 'POST') return { status: 405, allow: 'POST', body: fail('method-not-allowed', 'Use POST.') };

    let body;
    try {
      body = parseBody(req.body);
    } catch {
      // Vercel's lazy body parser throws on malformed JSON.
      body = null;
    }
    const startedAt = Date.now();
    const audit = { applicationId: id, action: op, notifyApplicant: null, photo: null };

    if (!body) {
      const outcome = { status: 400, body: fail('bad-request', 'The body must be a JSON object.') };
      await finishAudit(null, audit, outcome, startedAt);
      return outcome;
    }

    const { rowId, retryAfter } = await reserveDecision(audit);
    if (retryAfter) {
      const outcome = {
        status: 429,
        retryAfter,
        body: fail('rate-limited', `More than ${DECISIONS_PER_HOUR} decisions in the last hour. Retry in ${retryAfter} seconds.`, { retryAfter }),
      };
      await finishAudit(rowId, audit, outcome, startedAt);
      return outcome;
    }

    const run = { abandoned: false };
    const decision = decide(id, op, body, audit, run).catch((error) => decisionFailure(error, op, id));
    const outcome = await withDeadline(decision, deadlineAt - Date.now(), () => {
      run.abandoned = true;
      return decisionTimeout();
    });
    await finishAudit(rowId, audit, outcome, startedAt);
    // Past the deadline the decision winds down on its own: no new Gomry
    // write, but an approval whose write already landed is finished. Its real
    // end goes on the same audit row, after the timeout so it is not
    // overwritten. Best-effort: Vercel may stop the function once it has
    // answered, which is why the 504 tells the caller to send the request again.
    if (run.abandoned) {
      decision.then((late) => late && finishAudit(rowId, audit, late, startedAt, { late: true }));
    }
    return outcome;
  }

  /**
   * The request handler. `params` carries the path's application id and
   * action: express passes req.params, the Vercel function the query fields
   * its rewrite fills in.
   */
  async function handleAgentRequest(req, res, params = {}) {
    const deadlineAt = Date.now() + deadlineMs;
    res.setHeader('Cache-Control', 'no-store');

    const auth = checkAgentKey(req.headers?.authorization);
    if (auth === 'unconfigured') {
      console.error(`AgentAPI: ITC_AGENT_API_KEY is unset or shorter than ${MIN_KEY_LENGTH} characters; refusing every request`);
      return res.status(503).json(fail('not-configured', 'The agent API is not configured.'));
    }
    if (auth !== 'ok') {
      console.warn(`AgentAPI: ${auth} API key on ${req.method} ${params.op || (params.id ? 'detail' : 'list')}`);
      res.setHeader('WWW-Authenticate', 'Bearer');
      return res.status(401).json(fail('unauthorized', 'Send Authorization: Bearer <ITC_AGENT_API_KEY>.'));
    }

    let outcome;
    try {
      outcome = await route(req, params, deadlineAt);
    } catch (error) {
      if (error.gomry) {
        console.error(`AgentAPI: Gomry call failed: ${error.message}`);
        outcome = gomryFailure(error);
      } else {
        console.error('AgentAPI: request failed:', error);
        outcome = { status: 500, body: fail('internal', 'Something went wrong on our side.') };
      }
    }

    if (outcome.allow) res.setHeader('Allow', outcome.allow);
    if (outcome.retryAfter) res.setHeader('Retry-After', String(outcome.retryAfter));
    return res.status(outcome.status).json(outcome.body);
  }

  // The browser side of photo links, mounted separately: no API key there.
  handleAgentRequest.handlePhoto = handlePhotoRequest;
  return handleAgentRequest;
}
