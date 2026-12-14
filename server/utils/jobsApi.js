/**
 * The job board API. One endpoint, routed by ?id= and ?op= because the Vercel
 * Hobby plan's 12-function cap is reached: it is served from the community
 * function as /api/community/jobs.
 *
 *   GET    /api/community/jobs                 open roles (members), or a teaser (visitors)
 *   GET    /api/community/jobs?id=             one role (members; deep links)
 *   POST   /api/community/jobs                 post a role (members)
 *   PUT    /api/community/jobs?id=             edit your role
 *   POST   /api/community/jobs?id=&op=close    mark it filled (poster or admin)
 *   POST   /api/community/jobs?id=&op=reopen   reopen it (poster)
 *   POST   /api/community/jobs?id=&op=renew    keep it up another 30 days (poster)
 *   POST   /api/community/jobs?id=&op=ask      email the poster about the role (members)
 *   GET    /api/community/jobs?op=admin        every post, for the admin tab
 *   POST   /api/community/jobs?id=&op=remove   take a post down (admin)
 *   POST   /api/community/jobs?id=&op=restore  put it back (admin)
 *
 * Posts go live at once: only approved members can post, and admins can take
 * any post down. Asking about a role emails the poster with the asker's address
 * as Reply-To, so the poster's own address stays private unless they answer.
 *
 * Free of mongoose: callers pass their models and auth, so the express route
 * and the Vercel function mount the same code.
 */
import { sendEmail } from './email.js';
import { validateJob, normalizeUrl, JOB_LIMITS, JOB_TTL_DAYS, VISA_FRIENDLY, byRelevance } from '../../src/lib/jobOptions.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_OPEN_POSTS = 5; // open posts per member at once
const MAX_POSTS_PER_DAY = 3;
const MAX_ASKS_PER_DAY = 5;
const LIST_LIMIT = 200;
const POSTER_FIELDS = 'firstName lastName profilePic profession company memberNumber linkedIn';
const ID_RE = /^[a-f\d]{24}$/i;

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const BUTTON_STYLE = 'display:inline-block;padding:12px 24px;background:#0f172a;color:#ffffff;border-radius:9999px;text-decoration:none;font-weight:bold;';

const PHOTO_CID = 'asker-photo';
const DATA_IMAGE = /^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/]+=*)$/;

// Member photos are stored as data URLs, which Gmail won't show, so the email
// carries the photo as an inline attachment the card points to.
function photoAttachment(profilePic) {
  const match = DATA_IMAGE.exec(profilePic || '');
  return match ? { filename: `photo.${match[1] === 'jpeg' ? 'jpg' : match[1]}`, content: match[2], content_id: PHOTO_CID } : null;
}

// The asker's ITC profile, attached to every ask so the poster knows who is writing.
function profileCardHtml({ from, profileUrl }) {
  const e = escapeHtml;
  const who = `${from.firstName} ${from.lastName}`;
  const role = [from.profession, from.company].filter(Boolean).join(' at ');
  const photo = /^https:\/\//.test(from.profilePic || '') ? from.profilePic : (photoAttachment(from.profilePic) ? `cid:${PHOTO_CID}` : '');
  const initials = `${from.firstName?.[0] || ''}${from.lastName?.[0] || ''}`.toUpperCase();
  const number = from.memberNumber ? ` <span style="color:#94a3b8;font-weight:400;">#${String(from.memberNumber).padStart(3, '0')}</span>` : '';
  const bio = (from.bio || '').trim();
  const linkedIn = normalizeUrl(from.linkedIn);
  const links = [
    profileUrl && `<a href="${e(profileUrl)}" style="color:#009246;font-weight:600;">ITC profile</a>`,
    linkedIn && `<a href="${e(linkedIn)}" style="color:#009246;font-weight:600;">LinkedIn</a>`,
  ].filter(Boolean).join(' &nbsp;·&nbsp; ');
  const avatar = photo
    ? `<img src="${e(photo)}" width="48" height="48" alt="" style="display:block;width:48px;height:48px;border-radius:999px;object-fit:cover;">`
    : `<div style="width:48px;height:48px;border-radius:999px;background:#009246;color:#fff;font-weight:700;font-size:16px;line-height:48px;text-align:center;">${e(initials)}</div>`;
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:16px 0;width:100%;max-width:520px;border:1px solid #e2e8f0;border-radius:12px;">
      <tr>
        <td style="padding:16px;width:48px;vertical-align:top;">${avatar}</td>
        <td style="padding:16px 16px 16px 0;vertical-align:top;font-size:14px;">
          <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#94a3b8;">Italian Tech Club member</div>
          <div style="margin-top:2px;font-weight:700;color:#0f172a;font-size:16px;">${e(who)}${number}</div>
          ${role ? `<div style="color:#475569;">${e(role)}</div>` : ''}
          ${bio ? `<p style="margin:8px 0 0;color:#334155;">${e(bio.length > 280 ? `${bio.slice(0, 277)}…` : bio)}</p>` : ''}
          ${links ? `<p style="margin:10px 0 0;">${links}</p>` : ''}
        </td>
      </tr>
    </table>`;
}

function askEmailHtml({ poster, from, job, message, link, profileUrl }) {
  const e = escapeHtml;
  const who = `${from.firstName} ${from.lastName}`;
  return `
    <h2>${e(who)} asked about your job post</h2>
    <p>Ciao ${e(poster.firstName)}! ${e(who)}, a fellow Italian Tech Club member, is interested in <strong>${e(job.title)}</strong> at ${e(job.company)}.</p>
    <blockquote style="margin:16px 0;padding:12px 16px;border-left:3px solid #009246;background:#f8fafc;color:#0f172a;white-space:pre-wrap;">${e(message)}</blockquote>
    ${profileCardHtml({ from, profileUrl })}
    <p>Reply to this email to answer ${e(from.firstName)} directly.</p>
    <p><a href="${e(link)}" style="${BUTTON_STYLE}">View your post</a></p>
    <p style="color:#64748b;font-size:12px;">You're getting this because you posted this role on the Italian Tech Club NYC job board. Mark it filled on the post page to stop new messages.</p>
  `;
}

function newPostEmailHtml({ job, poster, link }) {
  const e = escapeHtml;
  return `
    <h2>New job post: ${e(job.title)} at ${e(job.company)}</h2>
    <p>${e(poster.firstName)} ${e(poster.lastName)} posted it on the job board. It is live now; take it down from the Jobs tab if it doesn't belong.</p>
    <p><a href="${e(link)}" style="${BUTTON_STYLE}">Open the post</a></p>
  `;
}

export function createJobsApi({
  Job, JobAsk, CommunityProfile, findMember, resolveAdmin,
  siteUrl, notifyEmail = '', send = sendEmail, now = () => new Date(),
}) {
  const expiry = () => new Date(now().getTime() + JOB_TTL_DAYS * DAY_MS);
  const liveFilter = () => ({ status: 'open', expiresAt: { $gt: now() } });
  const isLive = (job) => job.status === 'open' && new Date(job.expiresAt) > now();
  const postUrl = (job) => `${siteUrl}/community/jobs/${job._id}`;

  async function postersFor(jobs, fields = POSTER_FIELDS) {
    const ids = [...new Set(jobs.map((job) => String(job.postedBy)))];
    if (!ids.length) return new Map();
    const posters = await CommunityProfile.find({ _id: { $in: ids } }).select(fields).lean();
    return new Map(posters.map((poster) => [String(poster._id), poster]));
  }

  function serialize(job, poster, { viewerId = null, asked = new Set(), admin = false } = {}) {
    const mine = !!viewerId && String(job.postedBy) === String(viewerId);
    return {
      _id: String(job._id),
      title: job.title,
      company: job.company,
      companyUrl: job.companyUrl,
      companyLogo: job.companyLogo || '',
      location: job.location,
      workplace: job.workplace,
      employmentType: job.employmentType,
      seniority: job.seniority,
      category: job.category,
      visa: job.visa,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      description: job.description,
      applyUrl: job.applyUrl,
      referralBonus: job.referralBonus,
      relation: job.relation,
      status: job.status,
      live: isLive(job),
      expiresAt: job.expiresAt,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      poster: poster ? {
        _id: String(poster._id),
        firstName: poster.firstName,
        lastName: poster.lastName,
        profilePic: poster.profilePic || null,
        profession: poster.profession || '',
        company: poster.company || '',
        memberNumber: poster.memberNumber ?? null,
        linkedIn: poster.linkedIn || '',
        ...(admin ? { email: poster.email } : {}),
      } : null,
      mine,
      asked: asked.has(String(job._id)),
      ...(mine || admin ? { askCount: job.askCount || 0 } : {}),
    };
  }

  const fail = (res, status, message, extra = {}) => res.status(status).json({ success: false, message, ...extra });

  async function list(req, res) {
    const member = await findMember(req);
    if (!member) {
      // Visitors see that the board exists and what kind of roles are on it:
      // titles and tags, never a company or a poster.
      const jobs = (await Job.find(liveFilter()).sort({ createdAt: -1 }).limit(LIST_LIMIT)
        .select('title category workplace seniority visa salaryMin salaryMax createdAt').lean()).sort(byRelevance);
      return res.json({
        success: true,
        memberView: false,
        count: jobs.length,
        visaFriendly: jobs.filter((job) => job.visa.some((v) => VISA_FRIENDLY.includes(v))).length,
        teaser: jobs.slice(0, 6).map(({ title, category, workplace, seniority, visa }) => ({ title, category, workplace, seniority, visa })),
      });
    }

    const viewerId = member.profile._id;
    const [jobs, ownPast] = await Promise.all([
      Job.find(liveFilter()).sort({ createdAt: -1 }).limit(LIST_LIMIT).lean(),
      // The viewer's own posts that are off the board: filled, expired or taken down.
      Job.find({ postedBy: viewerId, $or: [{ status: { $ne: 'open' } }, { expiresAt: { $lte: now() } }] })
        .sort({ createdAt: -1 }).limit(50).lean(),
    ]);
    jobs.sort(byRelevance);
    const all = [...jobs, ...ownPast];
    const [posters, asks] = await Promise.all([
      postersFor(all),
      JobAsk.find({ fromProfileId: viewerId, jobId: { $in: jobs.map((job) => job._id) } }).select('jobId').lean(),
    ]);
    const asked = new Set(asks.map((ask) => String(ask.jobId)));
    const out = (job) => serialize(job, posters.get(String(job.postedBy)), { viewerId, asked });
    return res.json({
      success: true,
      memberView: true,
      // The viewer's own card: prefills their ask and shows what gets attached.
      viewer: {
        profileId: String(viewerId),
        ...Object.fromEntries(['firstName', 'lastName', 'profession', 'company', 'profilePic', 'memberNumber', 'linkedIn', 'cardSlug']
          .map((key) => [key, member.profile[key] ?? ''])),
      },
      jobs: jobs.map(out),
      ownPast: ownPast.map(out),
    });
  }

  async function detail(req, res, id) {
    const member = await findMember(req);
    if (!member) return fail(res, 401, 'Sign in to see this role.');
    const job = await Job.findById(id).lean();
    const mine = job && String(job.postedBy) === String(member.profile._id);
    if (!job || (job.status === 'removed' && !mine)) return fail(res, 404, 'This role is no longer on the board.');
    const [posters, ask] = await Promise.all([
      postersFor([job]),
      JobAsk.exists({ jobId: job._id, fromProfileId: member.profile._id }),
    ]);
    const asked = ask ? new Set([String(job._id)]) : new Set();
    return res.json({ success: true, job: serialize(job, posters.get(String(job.postedBy)), { viewerId: member.profile._id, asked }) });
  }

  async function create(req, res) {
    const member = await findMember(req);
    if (!member) return fail(res, 401, 'Sign in to post a role.');
    const { job: fields, errors } = validateJob(req.body || {});
    if (Object.keys(errors).length) return fail(res, 400, 'Some fields need a fix.', { errors });

    const profileId = member.profile._id;
    const [openCount, recentCount] = await Promise.all([
      Job.countDocuments({ postedBy: profileId, ...liveFilter() }),
      Job.countDocuments({ postedBy: profileId, createdAt: { $gt: new Date(now().getTime() - DAY_MS) } }),
    ]);
    if (openCount >= MAX_OPEN_POSTS) return fail(res, 429, `You can have ${MAX_OPEN_POSTS} open posts at once. Mark a filled one as filled first.`);
    if (recentCount >= MAX_POSTS_PER_DAY) return fail(res, 429, `You can post up to ${MAX_POSTS_PER_DAY} roles a day. Try again tomorrow.`);

    const job = await Job.create({ ...fields, postedBy: profileId, expiresAt: expiry() });
    if (notifyEmail) {
      // Best effort: a missed notice must not fail the member's post.
      await send({
        to: notifyEmail,
        subject: `New job post: ${fields.title} at ${fields.company}`,
        html: newPostEmailHtml({ job, poster: member.profile, link: postUrl(job) }),
      }).catch(() => false);
    }
    return res.status(201).json({ success: true, job: serialize(job.toObject(), member.profile, { viewerId: profileId }) });
  }

  async function update(req, res, id) {
    const member = await findMember(req);
    if (!member) return fail(res, 401, 'Sign in to edit your post.');
    const job = await Job.findById(id);
    if (!job) return fail(res, 404, 'This role is no longer on the board.');
    if (String(job.postedBy) !== String(member.profile._id)) return fail(res, 403, 'Only the member who posted this role can edit it.');
    if (job.status === 'removed') return fail(res, 403, 'An admin took this post down, so it can\'t be edited. Write to ciao@italiantechclubnyc.com.');
    const { job: fields, errors } = validateJob(req.body || {});
    if (Object.keys(errors).length) return fail(res, 400, 'Some fields need a fix.', { errors });
    job.set(fields);
    await job.save();
    return res.json({ success: true, job: serialize(job.toObject(), member.profile, { viewerId: member.profile._id }) });
  }

  async function posterAction(req, res, id, op) {
    const member = await findMember(req);
    const admin = op === 'close' ? await resolveAdmin(req) : null;
    if (!member && !admin) return fail(res, 401, 'Sign in to manage your post.');
    const job = await Job.findById(id);
    if (!job) return fail(res, 404, 'This role is no longer on the board.');
    const mine = member && String(job.postedBy) === String(member.profile._id);
    if (!mine && !admin) return fail(res, 403, 'Only the member who posted this role can change it.');
    if (job.status === 'removed') return fail(res, 403, 'An admin took this post down. Write to ciao@italiantechclubnyc.com.');

    if (op === 'close') {
      job.status = 'closed';
      job.closedAt = now();
    } else if (op === 'reopen') {
      if (job.status !== 'closed') return fail(res, 409, 'This role is already open.');
      job.status = 'open';
      job.closedAt = null;
      if (job.expiresAt <= now()) job.expiresAt = expiry();
    } else if (op === 'renew') {
      if (job.status !== 'open') return fail(res, 409, 'Reopen the role before renewing it.');
      job.expiresAt = expiry();
    }
    await job.save();
    const posters = await postersFor([job]);
    return res.json({ success: true, job: serialize(job.toObject(), posters.get(String(job.postedBy)), { viewerId: member?.profile._id }) });
  }

  async function ask(req, res, id) {
    const member = await findMember(req);
    if (!member) return fail(res, 401, 'Sign in to ask about this role.');
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (message.length < JOB_LIMITS.askMin) {
      return fail(res, 400, `Write at least ${JOB_LIMITS.askMin} characters: who you are and why this role fits.`, { errors: { message: 'Too short' } });
    }
    if (message.length > JOB_LIMITS.askMax) {
      return fail(res, 400, `Keep it under ${JOB_LIMITS.askMax} characters.`, { errors: { message: 'Too long' } });
    }

    const job = await Job.findById(id);
    if (!job || !isLive(job)) return fail(res, 404, 'This role is no longer open.');
    const from = member.profile;
    if (String(job.postedBy) === String(from._id)) return fail(res, 400, 'This is your own post.');

    const recent = await JobAsk.countDocuments({ fromProfileId: from._id, createdAt: { $gt: new Date(now().getTime() - DAY_MS) } });
    if (recent >= MAX_ASKS_PER_DAY) return fail(res, 429, `You can ask about ${MAX_ASKS_PER_DAY} roles a day. Try again tomorrow.`);

    const poster = await CommunityProfile.findById(job.postedBy).select('firstName lastName email status').lean();
    if (!poster || poster.status !== 'approved') return fail(res, 404, 'The member who posted this role has left the community.');

    let record;
    try {
      record = await JobAsk.create({ jobId: job._id, fromProfileId: from._id, message });
    } catch (error) {
      if (error.code === 11000) return fail(res, 409, `You already asked ${poster.firstName} about this role.`);
      throw error;
    }

    const sent = await send({
      to: poster.email,
      subject: `${from.firstName} ${from.lastName} asked about your ${job.title} post`,
      html: askEmailHtml({ poster, from, job, message, link: postUrl(job), profileUrl: from.cardSlug ? `${siteUrl}/m/${from.cardSlug}` : '' }),
      replyTo: from.email,
      attachments: [photoAttachment(from.profilePic)].filter(Boolean),
    });
    if (!sent) {
      // Undo, so the member can retry instead of being told they already asked.
      await JobAsk.deleteOne({ _id: record._id });
      return fail(res, 502, 'The email didn\'t go out. Try again in a minute.');
    }
    await Job.updateOne({ _id: job._id }, { $inc: { askCount: 1 } });
    return res.status(201).json({
      success: true,
      message: `Sent. ${poster.firstName} gets your message by email and can reply to you directly.`,
    });
  }

  async function adminList(req, res) {
    if (!await resolveAdmin(req)) return fail(res, 401, 'Unauthorized');
    const jobs = await Job.find({}).sort({ createdAt: -1 }).limit(500).lean();
    const posters = await postersFor(jobs, `${POSTER_FIELDS} email`);
    return res.json({ success: true, jobs: jobs.map((job) => serialize(job, posters.get(String(job.postedBy)), { admin: true })) });
  }

  async function adminAction(req, res, id, op) {
    const admin = await resolveAdmin(req);
    if (!admin) return fail(res, 401, 'Unauthorized');
    const job = await Job.findById(id);
    if (!job) return fail(res, 404, 'Post not found.');
    if (op === 'remove') {
      job.status = 'removed';
      job.removedAt = now();
      job.removedBy = admin.email;
    } else {
      if (job.status !== 'removed') return fail(res, 409, 'This post is not taken down.');
      job.status = 'open';
      job.removedAt = null;
      job.removedBy = '';
      if (job.expiresAt <= now()) job.expiresAt = expiry();
    }
    await job.save();
    const posters = await postersFor([job], `${POSTER_FIELDS} email`);
    return res.json({ success: true, job: serialize(job.toObject(), posters.get(String(job.postedBy)), { admin: true }) });
  }

  return async function handleJobs(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const id = typeof req.query?.id === 'string' ? req.query.id : '';
    const op = typeof req.query?.op === 'string' ? req.query.op : '';
    if (id && !ID_RE.test(id)) return fail(res, 404, 'This role is no longer on the board.');
    try {
      if (req.method === 'GET') {
        if (op === 'admin') return await adminList(req, res);
        if (op) return fail(res, 404, 'Not found');
        return id ? await detail(req, res, id) : await list(req, res);
      }
      if (req.method === 'POST' && !id && !op) return await create(req, res);
      if (req.method === 'PUT' && id && !op) return await update(req, res, id);
      if (req.method === 'POST' && id) {
        if (['close', 'reopen', 'renew'].includes(op)) return await posterAction(req, res, id, op);
        if (op === 'ask') return await ask(req, res, id);
        if (['remove', 'restore'].includes(op)) return await adminAction(req, res, id, op);
        return fail(res, 404, 'Not found');
      }
      return fail(res, 405, 'Method not allowed');
    } catch (error) {
      if (error.name === 'ValidationError') return fail(res, 400, 'Some fields need a fix.');
      console.error('Jobs API:', error);
      return fail(res, 500, 'Something went wrong. Please try again.');
    }
  };
}
