/**
 * The agent API's behaviour, run once per mount point: the Vercel function
 * (agent-api.test.js) and the express mirror (agent-api-express.test.js).
 *
 * Gomry, Resend and LinkedIn's CDN are faked at `fetch`; MongoDB is real (an
 * in-memory server), because the idempotency and lock guarantees live in
 * MongoDB's unique indexes.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { QUESTION_IDS, profileFromApplication } from '../server/utils/gomry.js';
import { createAgentApi } from '../server/utils/agentApi.js';
import { awaitingWelcomeFilter, sendMemberWelcome } from '../server/utils/memberWelcome.js';

const KEY = 'agent-key-for-tests-0123456789abcdef';
const PHOTO = `data:image/jpeg;base64,${Buffer.alloc(1200, 7).toString('base64')}`;
const jpeg = (width) => { const b = Buffer.alloc(700, 0); b[0]=0xff; b[1]=0xd8; b[2]=0xff; b[3]=0xc0; b.writeUInt16BE(17,4); b[6]=8; b.writeUInt16BE(width,7); b.writeUInt16BE(width,9); return `data:image/jpeg;base64,${b.toString('base64')}`; };

// Everything private an applicant gave us. None of it may appear in a response.
const PRIVATE = ['sofia@example.test', 'giulia@example.test', 'luca@example.test', '2125550123', '+1 212 555 0123', 'linkedin.com/in/'];

function application(id, { email, first, last, hub = 'New York', whatsapp = '', status = 'Pending', contactId } = {}) {
  const answers = {
    hub,
    whatsapp,
    city: { formattedAddress: 'New York, United States' },
    company: { value: 'Example Labs', type: 'clearbit' },
    jobTitle: 'Senior Growth Marketing Manager',
    linkedin: `https://www.linkedin.com/in/${first.toLowerCase()}-private`,
    expertise: ['Marketing', 'AI', 'Data Analysis'],
    referral: 'Marco Bianchi (Example Co)',
    motivation: 'To meet Italian builders in New York.',
    special: 'Scaled growth at two database startups.',
    gdpr: 'Accetto',
  };
  return {
    id,
    status,
    contact_id: contactId || `contact-${id}`,
    submitted_at: '2026-11-25T15:00:00.000Z',
    applicant: { email, first_name: first, last_name: last },
    answers: Object.entries(answers).map(([key, answer]) => ({ question_id: QUESTION_IDS[key], answer })),
  };
}

const SOFIA = 'nycPendingSofia00001';
const GIULIA = 'nycPendingGiulia0002';
const LUCA = 'nycPendingLuca000003';
const MADRID = 'madridPendingPilar04';

const fixtures = () => [
  application(SOFIA, { email: 'sofia@example.test', first: 'Sofia', last: 'Conti', whatsapp: '+1 212 555 0123' }),
  application(GIULIA, { email: 'giulia@example.test', first: 'Giulia', last: 'Bianchi', whatsapp: '+1 212 555 0123' }),
  application(LUCA, { email: 'luca@example.test', first: 'Luca', last: 'Verdi' }),
  application(MADRID, { email: 'pilar@example.test', first: 'Pilar', last: 'Ruiz', hub: 'Madrid', whatsapp: '+34 600 000 000' }),
];

function setAnswer(app, key, value) {
  app.answers.find((a) => a.question_id === QUESTION_IDS[key]).answer = value;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function eventually(check, what, ms = 3000) {
  const until = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > until) assert.fail(`timed out waiting for ${what}`);
    await sleep(25);
  }
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const mcpReply = (data) => json({ result: { content: [{ type: 'text', text: JSON.stringify(data) }] } });

function fakeNetwork() {
  const apps = new Map(fixtures().map((a) => [a.id, a]));
  const calls = { statusWrites: [], emails: [], photoFetches: [] };

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === 'www.gomry.com' && url.pathname.startsWith('/api/v1/applications')) {
      const id = url.pathname.split('/')[4];
      if (id) return apps.has(id) ? json({ data: structuredClone(apps.get(id)) }) : json({ error: 'Not found' }, 404);
      const status = url.searchParams.get('status');
      const data = [...apps.values()].filter((a) => !status || a.status === status).map((a) => structuredClone(a));
      return json({ data, pagination: { total_pages: 1 } });
    }
    if (url.hostname === 'www.gomry.com' && url.pathname === '/api/mcp') {
      const { name, arguments: args } = JSON.parse(init.body).params;
      if (name === 'set_application_status') {
        calls.statusWrites.push(args);
        for (const id of args.application_ids) apps.get(id).status = args.status;
        return mcpReply({ data: { updated: args.application_ids, failed: [] } });
      }
      if (name === 'add_contacts_to_list') return mcpReply({ contactsUpdated: 1 });
    }
    if (url.hostname === 'api.resend.com') {
      calls.emails.push(JSON.parse(init.body));
      return json({ id: 'email_1' });
    }
    // Signed LinkedIn photo URLs answer a server with 403 — the reason
    // profilePic bytes are the supported path.
    if (url.hostname === 'media.licdn.com') {
      calls.photoFetches.push({ url: String(url), redirect: init.redirect });
      return new Response('Forbidden', { status: 403 });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  };

  return { apps, calls };
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { return this; },
  };
}

/**
 * @param {string} name   Label for the mount point under test.
 * @param {() => Promise<(req, res, params) => Promise>} load
 *   Imports the module and returns `invoke(req, res, {id, op})`. Called after
 *   MongoDB is up, so a module that registers models does so on this server.
 */
export function agentApiSuite(name, load) {
  let mongo;
  let invoke;
  let net;
  const models = {};

  async function call({ method = 'GET', resource, id, op, query = {}, headers, body } = {}) {
    const req = {
      method,
      headers: headers ?? { authorization: `Bearer ${KEY}` },
      query,
      body,
    };
    const res = response();
    await invoke(req, res, { resource, id, op });
    return res;
  }

  const approve = (id, body = { notifyApplicant: true }) => call({ method: 'POST', id, op: 'approve', body });
  const photoLink = (id) => call({ method: 'POST', id, op: 'photo-link' });
  const tokenOf = (link) => link.body.openUrl.split('/').pop();

  /** The browser side of a photo link: no API key, the token in the path. */
  async function photoPage(token, { method = 'POST', body } = {}) {
    const res = response();
    await invoke.photo({ method, headers: {}, query: {}, body }, res, { token });
    return res;
  }
  const reject = (id, body = { notifyApplicant: true }) => call({ method: 'POST', id, op: 'reject', body });

  function assertNoPrivateData(body) {
    const text = JSON.stringify(body);
    for (const secret of PRIVATE) assert.ok(!text.includes(secret), `response leaked ${secret}`);
  }

  /**
   * The API built directly, for tests that need a short deadline or list-add
   * wait. Its syncMember is the profile upsert syncMemberFromApplication runs
   * with profileOnly, the only part of it the agent API uses.
   */
  function directApi(options = {}) {
    const api = createAgentApi({
      CommunityProfile: models.CommunityProfile,
      WhatsAppSender: models.WhatsAppSender,
      AgentAction: models.AgentAction,
      AgentApproval: models.AgentApproval,
      AgentPhotoDrop: models.AgentPhotoDrop,
      syncMember: async (app) => {
        const doc = profileFromApplication(app);
        if (!doc) return null;
        const { email, seeded, gomryApplicationId, gomryContactId, ...content } = doc;
        await models.CommunityProfile.updateOne(
          { email },
          { $setOnInsert: content, $set: { seeded, gomryApplicationId, gomryContactId } },
          { upsert: true },
        );
        return { email };
      },
      ...options,
    });
    return async (req, params) => {
      const res = response();
      await api({ headers: { authorization: `Bearer ${KEY}` }, query: {}, ...req }, res, params);
      return res;
    };
  }

  before(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.GOMRY_API_KEY = 'test-rest-key';
    process.env.GOMRY_MCP_TOKEN = 'test-mcp-token';
    process.env.RESEND_API_KEY = 'test-resend-key';
    await mongoose.connect(mongo.getUri());
    invoke = await load();
    for (const model of ['CommunityProfile', 'WhatsAppSender', 'AgentAction', 'AgentApproval', 'AgentPhotoDrop']) {
      models[model] = mongoose.model(model);
      await models[model].init();
    }
  });

  beforeEach(async () => {
    process.env.ITC_AGENT_API_KEY = KEY;
    net = fakeNetwork();
    await Promise.all([...Object.values(models), mongoose.model('AdminSession')].map((model) => model.deleteMany({})));
  });

  after(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test(`${name}: refuses every request without the one bearer key`, async () => {
    const missing = await call({ headers: {} });
    assert.equal(missing.statusCode, 401);
    assert.equal(missing.headers['www-authenticate'], 'Bearer');

    assert.equal((await call({ headers: { authorization: 'Bearer not-the-key' } })).statusCode, 401);
    assert.equal((await call({ headers: { authorization: KEY } })).statusCode, 401, 'bare key without the Bearer scheme');
    assert.equal((await call({ headers: { cookie: 'itc_admin_session=whatever' } })).statusCode, 401, 'cookie');

    // A live admin session — the credential /admin itself accepts — is not
    // this API's key.
    const adminToken = crypto.randomBytes(32).toString('hex');
    await mongoose.model('AdminSession').create({
      tokenHash: crypto.createHash('sha256').update(adminToken).digest('hex'),
      email: 'admin@example.test',
      expiresAt: new Date(Date.now() + 3600000),
    });
    const { resolveAdmin } = await import('../server/utils/adminAccess.js');
    assert.ok(await resolveAdmin({ headers: { authorization: `Bearer ${adminToken}` } }), 'token is a real admin session');
    assert.equal((await call({ headers: { authorization: `Bearer ${adminToken}` } })).statusCode, 401, 'admin session token');
    assert.equal((await call({ headers: {}, query: { key: KEY, api_key: KEY, token: KEY } })).statusCode, 401, 'query-string key');

    const ok = await call();
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.headers['cache-control'], 'no-store');
  });

  test(`${name}: an unset or short key turns the API off, not open`, async () => {
    delete process.env.ITC_AGENT_API_KEY;
    assert.equal((await call()).statusCode, 503);
    assert.equal((await call({ headers: {} })).statusCode, 503);

    process.env.ITC_AGENT_API_KEY = 'short';
    assert.equal((await call({ headers: { authorization: 'Bearer short' } })).statusCode, 503);
    assert.equal(net.calls.statusWrites.length, 0);
  });

  test(`${name}: lists New York's pending applicants without contact details`, async () => {
    const res = await call({ query: { status: 'pending', hub: 'new-york' } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.hub, 'new-york');
    assert.deepEqual(res.body.applications.map((a) => a.id).sort(), [SOFIA, GIULIA, LUCA].sort());

    const sofia = res.body.applications.find((a) => a.id === SOFIA);
    assert.deepEqual(
      {
        firstName: sofia.firstName,
        lastName: sofia.lastName,
        status: sofia.status,
        city: sofia.city,
        jobTitle: sofia.jobTitle,
        company: sofia.company,
        referredBy: sofia.referredBy,
        expertise: sofia.expertise,
        hasLinkedIn: sofia.hasLinkedIn,
        hasWhatsApp: sofia.hasWhatsApp,
        hasPhoto: sofia.hasPhoto,
        member: sofia.member,
        whatsappInvite: sofia.whatsappInvite,
      },
      {
        firstName: 'Sofia',
        lastName: 'Conti',
        status: 'Pending',
        city: 'New York, United States',
        jobTitle: 'Senior Growth Marketing Manager',
        company: 'Example Labs',
        referredBy: 'Marco Bianchi (Example Co)',
        expertise: ['Marketing', 'AI', 'Data Analysis'],
        hasLinkedIn: true,
        hasWhatsApp: true,
        hasPhoto: false,
        member: null,
        whatsappInvite: null,
      },
    );
    assert.equal(sofia.appliedAt, '2026-11-25T15:00:00.000Z');
    assert.equal(res.body.applications.find((a) => a.id === LUCA).hasWhatsApp, false);
    assertNoPrivateData(res.body);

    // The defaults are pending + New York.
    assert.equal((await call()).body.count, 3);
  });

  test(`${name}: refuses other hubs and unknown filters`, async () => {
    const madrid = await call({ query: { hub: 'madrid' } });
    assert.equal(madrid.statusCode, 400);
    assert.equal(madrid.body.error, 'other-hub');
    assert.equal((await call({ query: { status: 'everything' } })).statusCode, 400);
  });

  test(`${name}: reads one New York application, and only New York's`, async () => {
    const res = await call({ id: SOFIA });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.application.id, SOFIA);
    assert.equal(res.body.application.special, 'Scaled growth at two database startups.');
    assertNoPrivateData(res.body);

    const other = await call({ id: MADRID });
    assert.equal(other.statusCode, 403);
    assert.equal(other.body.error, 'other-hub');
    assert.ok(!JSON.stringify(other.body).includes('Pilar'), 'another chapter\'s applicant must not be described');

    assert.equal((await call({ id: 'noSuchApplication01' })).statusCode, 404);
    assert.equal((await call({ id: '../contacts' })).statusCode, 400, 'ids never reach a Gomry URL path unchecked');
  });

  test(`${name}: approving creates the member, saves the photo, welcomes and queues the invite once`, async () => {
    const res = await approve(SOFIA, { notifyApplicant: true, profilePic: PHOTO });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.result, 'accepted');
    assert.equal(res.body.photo, 'saved');
    assert.deepEqual(net.calls.statusWrites, [{ application_ids: [SOFIA], status: 'Accepted', notify_applicant: true }]);

    const { application } = res.body;
    assert.equal(application.status, 'Accepted');
    assert.equal(application.hasPhoto, true);
    assert.equal(application.member.status, 'approved');
    assert.equal(application.member.hasPhoto, true);
    assert.ok(application.member.welcomeEmailSentAt, 'welcome email recorded');
    assert.equal(application.whatsappInvite.status, 'queued');
    assertNoPrivateData(res.body);

    assert.equal(net.calls.emails.length, 1);
    assert.deepEqual(net.calls.emails[0].to, ['sofia@example.test']);
    const profile = await models.CommunityProfile.findOne({ email: 'sofia@example.test' }).lean();
    assert.equal(profile.profilePic, PHOTO);
    assert.equal(await models.WhatsAppSender.countDocuments({ kind: 'job', profileId: profile._id }), 1);

    // Again, with a photo and notify: nothing is re-sent or re-queued.
    const again = await approve(SOFIA, { notifyApplicant: true, profilePic: PHOTO });
    assert.equal(again.statusCode, 200);
    assert.equal(again.body.result, 'already-accepted');
    assert.equal(net.calls.statusWrites.length, 1, 'no second Gomry write');
    assert.equal(net.calls.emails.length, 1, 'no second welcome email');
    assert.equal(await models.WhatsAppSender.countDocuments({ kind: 'job' }), 1, 'no second invite job');
    assert.equal(again.body.application.whatsappInvite.status, 'queued');

    // The detail view reports the same state.
    const detail = await call({ id: SOFIA });
    assert.equal(detail.body.application.member.id, String(profile._id));
    assert.equal(detail.body.application.whatsappInvite.status, 'queued');
  });

  test(`${name}: notifyApplicant=false approves silently and still queues the invite`, async () => {
    const res = await approve(GIULIA, { notifyApplicant: false });
    assert.equal(res.statusCode, 200);
    assert.equal(net.calls.statusWrites[0].notify_applicant, false);
    assert.equal(net.calls.emails.length, 0, 'no welcome email');
    assert.equal(res.body.application.member.welcomeEmailSentAt, null);
    assert.equal(res.body.application.whatsappInvite.status, 'queued');
    assert.equal(res.body.photo, 'not-provided');
  });

  test(`${name}: an applicant with no WhatsApp number says why there is no invite`, async () => {
    const res = await approve(LUCA);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.application.whatsappInvite, { status: 'not-queued', reason: 'no-number' });
  });

  test(`${name}: an already-accepted application with no member is synced, once`, async () => {
    // Accepted in Gomry's own dashboard and its webhook lost.
    net.apps.get(GIULIA).status = 'Accepted';
    const res = await approve(GIULIA);
    assert.equal(res.body.result, 'already-accepted');
    assert.equal(net.calls.statusWrites.length, 0);
    assert.equal(res.body.application.member.status, 'approved');
    assert.equal(net.calls.emails.length, 1);

    await approve(GIULIA);
    assert.equal(net.calls.emails.length, 1);
  });

  test(`${name}: decisions on another chapter are refused before Gomry is written`, async () => {
    const approved = await approve(MADRID);
    const rejected = await reject(MADRID);
    assert.equal(approved.statusCode, 403);
    assert.equal(rejected.statusCode, 403);
    assert.equal(net.calls.statusWrites.length, 0);
    assert.equal(net.apps.get(MADRID).status, 'Pending');
  });

  test(`${name}: bad input is refused before anything is written`, async () => {
    assert.equal((await approve(SOFIA, {})).statusCode, 400, 'notifyApplicant is required');
    assert.equal((await approve(SOFIA, { notifyApplicant: 'yes' })).statusCode, 400);
    assert.equal((await approve(SOFIA, { notifyApplicant: true, profilePic: 'data:text/html;base64,AAAA' })).statusCode, 400);

    const viaUrl = await approve(SOFIA, { notifyApplicant: true, profilePicUrl: 'https://media.licdn.com/dms/image/v2/x/profile-displayphoto-shrink_800_800/0?e=1&t=sig' });
    assert.equal(viaUrl.statusCode, 400);
    assert.equal(viaUrl.body.error, 'bad-photo');
    assert.match(viaUrl.body.message, /HTTP 403/);
    assert.match(viaUrl.body.message, /profilePic/);
    assert.equal(net.calls.photoFetches.at(-1).redirect, 'error', 'LinkedIn URLs are fetched without following redirects');

    // Any other host is refused before it is fetched.
    const elsewhere = await approve(SOFIA, { notifyApplicant: true, profilePicUrl: 'https://attacker.example/r.jpg' });
    assert.equal(elsewhere.statusCode, 400);
    assert.match(elsewhere.body.message, /licdn\.com/);

    assert.equal(net.calls.statusWrites.length, 0);
    assert.equal(net.apps.get(SOFIA).status, 'Pending');
  });

  test(`${name}: rejecting is idempotent, and never un-members anyone`, async () => {
    const res = await reject(GIULIA, { notifyApplicant: false });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.result, 'rejected');
    assert.equal(res.body.application.status, 'Rejected');
    assert.equal(res.body.application.member, null);
    assert.deepEqual(net.calls.statusWrites, [{ application_ids: [GIULIA], status: 'Rejected', notify_applicant: false }]);

    const again = await reject(GIULIA);
    assert.equal(again.body.result, 'already-rejected');
    assert.equal(net.calls.statusWrites.length, 1);

    // Reversals are a human's call.
    assert.equal((await approve(GIULIA)).statusCode, 409);
    await approve(SOFIA);
    const unmember = await reject(SOFIA);
    assert.equal(unmember.statusCode, 409);
    assert.equal(unmember.body.error, 'conflict');
    assert.equal(net.apps.get(SOFIA).status, 'Accepted');
    assert.equal(net.calls.statusWrites.length, 2);
  });

  test(`${name}: a decision in flight blocks a concurrent one on the same applicant`, async () => {
    await models.AgentAction.create({ kind: 'lock', applicationId: SOFIA, lockedUntil: new Date(Date.now() + 60000) });
    const blocked = await approve(SOFIA);
    assert.equal(blocked.statusCode, 409);
    assert.equal(blocked.body.error, 'in-progress');
    assert.equal(net.calls.statusWrites.length, 0);

    // A lock left behind by a dead function is taken over once it runs out.
    await models.AgentAction.updateOne({ kind: 'lock', applicationId: SOFIA }, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
    assert.equal((await approve(SOFIA)).statusCode, 200);
    assert.equal(await models.AgentAction.countDocuments({ kind: 'lock' }), 0, 'lock released');
  });

  test(`${name}: decisions are rate-limited and audited without private data`, async () => {
    await approve(SOFIA, { notifyApplicant: true, profilePic: PHOTO });
    const audit = await models.AgentAction.find({ kind: 'decision' }).lean();
    assert.equal(audit.length, 1);
    assert.equal(audit[0].applicationId, SOFIA);
    assert.equal(audit[0].action, 'approve');
    assert.equal(audit[0].result, 'accepted');
    assert.equal(audit[0].httpStatus, 200);
    assert.equal(audit[0].photo, 'bytes');
    assert.ok(audit[0].createdAt && audit[0].expiresAt);
    const stored = JSON.stringify(audit);
    for (const secret of [...PRIVATE, KEY, PHOTO.slice(30, 80)]) assert.ok(!stored.includes(secret));

    await models.AgentAction.insertMany(Array.from({ length: 60 }, () => ({ kind: 'decision', applicationId: 'x', action: 'reject' })));
    const limited = await reject(GIULIA);
    assert.equal(limited.statusCode, 429);
    // The 60 rows were written just now, so the window frees up in an hour.
    assert.ok(Number(limited.headers['retry-after']) > 3500, limited.headers['retry-after']);
    assert.equal(net.apps.get(GIULIA).status, 'Pending');
    const refused = await models.AgentAction.findOne({ kind: 'decision', applicationId: GIULIA }).lean();
    assert.equal(refused.result, 'rate-limited', 'a refused decision is audited');
    assert.equal(refused.httpStatus, 429);
    // Reads are not rate-limited.
    assert.equal((await call()).statusCode, 200);
  });

  test(`${name}: a burst at the limit cannot overshoot it`, async () => {
    await models.AgentAction.insertMany(Array.from({ length: 59 }, () => ({ kind: 'decision', applicationId: 'x', action: 'reject' })));
    const results = await Promise.all([SOFIA, GIULIA, LUCA].map((id) => reject(id, { notifyApplicant: false })));
    const allowed = results.filter((r) => r.statusCode === 200).length;
    assert.ok(allowed <= 1, `${allowed} decisions got through with one slot left`);
    assert.ok(net.calls.statusWrites.length <= 1);
    assert.ok(await models.AgentAction.countDocuments({ kind: 'decision', result: { $ne: 'rate-limited' } }) <= 60);
  });

  test(`${name}: answers in JSON, and audits, when Gomry outlasts the deadline`, async () => {
    globalThis.fetch = () => new Promise(() => {});
    const run = directApi({ deadlineMs: 200 });

    const listed = await run({ method: 'GET' }, {});
    assert.equal(listed.statusCode, 504);
    assert.equal(listed.body.error, 'timeout');

    const decided = await run({ method: 'POST', body: { notifyApplicant: true } }, { id: SOFIA, op: 'approve' });
    assert.equal(decided.statusCode, 504);
    assert.match(decided.body.message, /Send the same request again to finish it/);
    const audit = await models.AgentAction.findOne({ kind: 'decision', applicationId: SOFIA }).lean();
    assert.equal(audit.result, 'timeout');
    assert.equal(audit.httpStatus, 504);
  });

  test(`${name}: a decision past its deadline writes nothing and leaves a retry's lock alone`, async () => {
    // Gomry answers the read only after the caller has been told 504.
    const gomry = globalThis.fetch;
    let readDone;
    const readFinished = new Promise((resolve) => { readDone = resolve; });
    globalThis.fetch = async (input, init) => {
      if (String(input).includes(`/applications/${SOFIA}`)) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        const answer = await gomry(input, init);
        setTimeout(readDone, 50);
        return answer;
      }
      return gomry(input, init);
    };
    const res = await directApi({ deadlineMs: 150 })({ method: 'POST', body: { notifyApplicant: true } }, { id: SOFIA, op: 'approve' });
    assert.equal(res.statusCode, 504);

    // A retry takes the lock over meanwhile (as it would once the first ran out).
    await models.AgentAction.updateOne({ kind: 'lock', applicationId: SOFIA }, { $set: { token: 'retry-token' } });
    await readFinished;
    await new Promise((resolve) => setTimeout(resolve, 100));

    assert.equal(net.calls.statusWrites.length, 0, 'the abandoned decision must not write Gomry');
    assert.equal(net.apps.get(SOFIA).status, 'Pending');
    assert.equal(await models.AgentAction.countDocuments({ kind: 'lock', applicationId: SOFIA, token: 'retry-token' }), 1, 'the retry\'s lock survives');
  });

  test(`${name}: a profile started on the site form becomes a member on approval`, async () => {
    await models.CommunityProfile.create({
      email: 'sofia@example.test', firstName: 'Sofia', lastName: 'Conti', profession: 'Marketer', status: 'pending',
    });
    const res = await approve(SOFIA);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.result, 'accepted');
    assert.equal(net.calls.statusWrites[0].notify_applicant, true);
    assert.equal(res.body.application.member.status, 'approved');
    assert.ok(res.body.application.member.welcomeEmailSentAt);
    assert.equal(net.calls.emails.length, 1);
    assert.equal(res.body.application.whatsappInvite.status, 'queued');
  });

  test(`${name}: a retry finishes the steps an approval left undone, and repeats none`, async () => {
    // The welcome fails, and the function dies before queueing the invite.
    const gomry = globalThis.fetch;
    globalThis.fetch = async (input, init) => (
      String(input).includes('api.resend.com') ? json({ message: 'down' }, 500) : gomry(input, init)
    );
    const first = await approve(SOFIA);
    assert.equal(first.body.result, 'accepted');
    assert.equal(first.body.application.member.welcomeEmailSentAt, null, 'a failed send leaves the member unemailed');
    await models.WhatsAppSender.deleteMany({});
    globalThis.fetch = gomry;

    const retry = await approve(SOFIA);
    assert.equal(retry.body.result, 'already-accepted');
    assert.equal(net.calls.statusWrites.length, 1);
    assert.equal(net.calls.emails.length, 1, 'the welcome goes out on the retry');
    assert.ok(retry.body.application.member.welcomeEmailSentAt);
    assert.equal(retry.body.application.whatsappInvite.status, 'queued');

    await approve(SOFIA);
    assert.equal(net.calls.emails.length, 1, 'and only once');
    assert.equal(await models.WhatsAppSender.countDocuments({ kind: 'job' }), 1);
  });

  test(`${name}: a member an admin deleted is not recreated`, async () => {
    await approve(SOFIA);
    await models.CommunityProfile.deleteOne({ email: 'sofia@example.test' });
    await models.WhatsAppSender.deleteMany({});

    const res = await approve(SOFIA);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.error, 'member-removed');
    assert.equal(await models.CommunityProfile.countDocuments({ email: 'sofia@example.test' }), 0);
    assert.equal(await models.WhatsAppSender.countDocuments({}), 0);
    assert.equal(net.calls.emails.length, 1);
  });

  test(`${name}: an existing member's new application is accepted silently`, async () => {
    await models.CommunityProfile.create({
      email: 'sofia@example.test', firstName: 'Sofia', lastName: 'Conti', profession: 'Marketer', status: 'approved',
    });
    const res = await approve(SOFIA, { notifyApplicant: true, profilePic: PHOTO });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.result, 'already-member');
    assert.equal(res.body.photo, 'saved');
    assert.deepEqual(net.calls.statusWrites, [{ application_ids: [SOFIA], status: 'Accepted', notify_applicant: false }]);
    assert.equal(net.calls.emails.length, 0);
    assert.equal(await models.WhatsAppSender.countDocuments({}), 0);

    const again = await approve(SOFIA);
    assert.equal(again.body.result, 'already-accepted');
    assert.equal(net.calls.emails.length, 0);
    assert.equal(await models.WhatsAppSender.countDocuments({}), 0);
  });

  test(`${name}: a Gomry write that lands after the 504 still finishes the approval`, async () => {
    const gomry = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      if (String(input).includes('/api/mcp') && JSON.parse(init.body).params.name === 'set_application_status') await sleep(400);
      return gomry(input, init);
    };
    const res = await directApi({ deadlineMs: 150 })(
      { method: 'POST', body: { notifyApplicant: true, profilePic: PHOTO } },
      { id: SOFIA, op: 'approve' },
    );
    assert.equal(res.statusCode, 504);

    await eventually(async () => (await models.AgentAction.findOne({ kind: 'decision', applicationId: SOFIA }).lean())?.late, 'the late audit');
    const row = await models.AgentAction.findOne({ kind: 'decision', applicationId: SOFIA }).lean();
    assert.equal(row.result, 'accepted');
    assert.equal(row.httpStatus, 504, 'the row keeps what the caller was told');
    assert.equal(net.apps.get(SOFIA).status, 'Accepted');
    const profile = await models.CommunityProfile.findOne({ email: 'sofia@example.test' }).lean();
    assert.equal(profile.profilePic, PHOTO);
    assert.ok(profile.lastClaimEmailAt);
    assert.equal(await models.WhatsAppSender.countDocuments({ kind: 'job', profileId: profile._id }), 1);
    assert.equal(await models.AgentAction.countDocuments({ kind: 'lock' }), 0, 'lock released');
  });

  test(`${name}: a slow chapter-list add neither fails the approval nor drops the photo`, async () => {
    const gomry = globalThis.fetch;
    globalThis.fetch = (input, init) => (
      String(input).includes('/api/mcp') && JSON.parse(init.body).params.name === 'add_contacts_to_list'
        ? new Promise(() => {})
        : gomry(input, init)
    );
    const res = await directApi({ listAddTimeoutMs: 100 })(
      { method: 'POST', body: { notifyApplicant: true, profilePic: PHOTO } },
      { id: SOFIA, op: 'approve' },
    );
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.photo, 'saved');
    assert.equal(res.body.application.hasPhoto, true);
    assert.equal(res.body.application.whatsappInvite.status, 'queued');
  });

  test(`${name}: sync:gomry --notify leaves silent approvals alone`, async () => {
    await approve(GIULIA, { notifyApplicant: false });
    const gomry = globalThis.fetch;
    globalThis.fetch = async (input, init) => (
      String(input).includes('api.resend.com') ? json({ message: 'down' }, 500) : gomry(input, init)
    );
    await approve(LUCA, { notifyApplicant: true });
    globalThis.fetch = gomry;

    // Both are approved members nobody has emailed; only Luca asked for a welcome.
    const unemailed = await models.CommunityProfile.find({ claimEmailCount: 0, lastClaimEmailAt: null }).lean();
    assert.deepEqual(unemailed.map((p) => p.email).sort(), ['giulia@example.test', 'luca@example.test']);
    const owed = await models.CommunityProfile.find(await awaitingWelcomeFilter({ AgentApproval: models.AgentApproval })).lean();
    assert.deepEqual(owed.map((p) => p.email), ['luca@example.test']);
  });

  test(`${name}: refusals and malformed bodies do not use up the hourly limit`, async () => {
    const now = Date.now();
    await models.AgentAction.collection.insertMany([
      ...Array.from({ length: 59 }, (_, i) => ({
        kind: 'decision', applicationId: 'x', action: 'reject', result: 'rejected', createdAt: new Date(now - 59 * 60000 + i * 1000),
      })),
      ...Array.from({ length: 10 }, () => ({ kind: 'decision', applicationId: 'x', action: 'approve', result: 'bad-request', createdAt: new Date(now) })),
    ]);
    const malformed = await call({ method: 'POST', id: SOFIA, op: 'approve', body: '{not json' });
    assert.equal(malformed.statusCode, 400);

    assert.equal((await reject(GIULIA, { notifyApplicant: false })).statusCode, 200, 'the 60th decision');
    const limited = await reject(LUCA, { notifyApplicant: false });
    assert.equal(limited.statusCode, 429);
    // The oldest counted decision leaves the window in about a minute.
    const retryAfter = Number(limited.headers['retry-after']);
    assert.ok(retryAfter >= 50 && retryAfter <= 61, String(retryAfter));
    assert.equal(limited.body.retryAfter, retryAfter);
  });

  test(`${name}: contact details typed into free-text answers are removed`, async () => {
    const giulia = net.apps.get(GIULIA);
    setAnswer(giulia, 'motivation', 'Write me at giulia.b@example.org or +39 000 000 0000, or see linkedin.com/in/giulia-b. Here 2019-2023.');
    setAnswer(giulia, 'special', 'Profile: https://www.linkedin.com/in/giulia-b/ (and wa.me/390000000000)');
    setAnswer(giulia, 'referral', 'Marco (marco@example.org)');

    const { application } = (await call({ id: GIULIA })).body;
    const text = [application.motivation, application.special, application.referredBy].join(' | ');
    for (const leak of ['@', '0000', 'linkedin.com', 'giulia-b']) assert.ok(!text.includes(leak), `${leak} in ${text}`);
    assert.match(application.motivation, /\[email removed\].*\[phone removed\].*\[LinkedIn link removed\].*2019-2023/);
    assert.equal(application.referredBy, 'Marco ([email removed])');
    assertNoPrivateData(application);
  });

  test(`${name}: Gomry's webhook does not welcome a silent agent approval`, async (t) => {
    if (!invoke.webhook) return t.skip('this mount has no webhook harness; the express copy of the sync is the same code');
    process.env.GOMRY_WEBHOOK_SECRET = 'webhook-secret-for-tests';
    const deliver = async (id) => {
      const res = response();
      await invoke.webhook({
        method: 'POST',
        headers: {},
        query: { secret: process.env.GOMRY_WEBHOOK_SECRET, channel: 'application' },
        body: { data: { applicationID: id, responseStatus: 'Accepted' } },
      }, res);
      assert.equal(res.statusCode, 200);
    };

    // The webhook can beat the agent's own follow-up: the approval record is
    // all it has to go on. Giulia was approved silently, Sofia was not.
    await models.AgentApproval.create({ applicationId: GIULIA, notifyApplicant: false });
    net.apps.get(GIULIA).status = 'Accepted';
    net.apps.get(SOFIA).status = 'Accepted';
    await deliver(GIULIA);
    await deliver(SOFIA);

    assert.deepEqual(net.calls.emails.map((e) => e.to[0]), ['sofia@example.test']);
    assert.equal(await models.CommunityProfile.countDocuments({ email: 'giulia@example.test' }), 1, 'the member is still made');
  });

  test(`${name}: an approval Gomry refused leaves no record behind to mute the next one`, async () => {
    const gomry = globalThis.fetch;
    const failStatusWrite = (reply) => {
      globalThis.fetch = async (input, init) => (
        String(input).includes('/api/mcp') && JSON.parse(init.body).params.name === 'set_application_status'
          ? reply()
          : gomry(input, init)
      );
    };
    const record = (id) => models.AgentApproval.findOne({ applicationId: id }).lean();

    // Gomry reports the id as failed: nothing moved.
    failStatusWrite(() => mcpReply({ data: { updated: [], failed: [{ applicationId: GIULIA, reason: 'locked' }] } }));
    assert.equal((await approve(GIULIA, { notifyApplicant: false })).body.error, 'gomry-refused');
    assert.equal(await record(GIULIA), null);

    // A revoked MCP token: nothing moved either.
    failStatusWrite(() => json({ error: 'invalid token' }));
    assert.equal((await approve(GIULIA, { notifyApplicant: false })).body.error, 'gomry-write-failed');
    assert.equal(await record(GIULIA), null);

    // A dropped connection may have landed: the record stays for the retry.
    failStatusWrite(() => Promise.reject(new TypeError('fetch failed')));
    assert.equal((await approve(GIULIA, { notifyApplicant: false })).body.error, 'gomry-unavailable');
    assert.equal((await record(GIULIA)).notifyApplicant, false);
    globalThis.fetch = gomry;
  });

  test(`${name}: re-approving a member whose email changed updates that member`, async () => {
    await approve(SOFIA);
    await models.CommunityProfile.updateOne({ email: 'sofia@example.test' }, { $set: { email: 'sofia.new@example.test' } });

    const res = await approve(SOFIA, { notifyApplicant: true, profilePic: PHOTO });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.photo, 'saved');
    const profiles = await models.CommunityProfile.find({}).lean();
    assert.deepEqual(profiles.map((p) => p.email), ['sofia.new@example.test']);
    assert.equal(profiles[0].profilePic, PHOTO);
    assert.equal(net.calls.emails.length, 1);
  });

  test(`${name}: a welcome that went out stays claimed even if counting it fails`, async () => {
    const profile = await models.CommunityProfile.create({
      email: 'sofia@example.test', firstName: 'Sofia', lastName: 'Conti', profession: 'Marketer', status: 'approved',
    });
    const flaky = {
      updateOne: (filter, update) => (update.$inc
        ? Promise.reject(new Error('not primary'))
        : models.CommunityProfile.updateOne(filter, update)),
    };
    assert.equal(await sendMemberWelcome({ profile: profile.toObject(), model: flaky }), 'sent');
    const fresh = await models.CommunityProfile.findById(profile._id).lean();
    assert.ok(fresh.lastClaimEmailAt, 'the claim is kept');
    assert.equal(await sendMemberWelcome({ profile: fresh, model: models.CommunityProfile }), 'already-notified');
    assert.equal(net.calls.emails.length, 1);
  });

  test(`${name}: a photo link needs the key, is New York only, and holds no LinkedIn address`, async () => {
    assert.equal((await call({ method: 'POST', id: SOFIA, op: 'photo-link', headers: {} })).statusCode, 401);
    assert.equal((await photoLink(MADRID)).statusCode, 403);
    assert.equal((await call({ id: SOFIA, op: 'photo-link' })).statusCode, 405);
    setAnswer(net.apps.get(LUCA), 'linkedin', '');
    assert.equal((await photoLink(LUCA)).body.error, 'no-linkedin');

    const link = await photoLink(SOFIA);
    assert.equal(link.statusCode, 200, JSON.stringify(link.body));
    assert.match(link.body.openUrl, /\/api\/agent\/photo\/[a-f0-9]{64}$/);
    assert.ok(link.body.script.includes(`/agent-photo.html#token=${tokenOf(link)}&linkedin-photo=`));
    assertNoPrivateData(link.body);
    // The Vercel function links to its own site (production's by default),
    // not email.js's localhost default.
    const origin = process.env.SITE_URL || (name === 'vercel' ? 'https://italiantechclubnyc.com' : 'http://localhost:5173');
    assert.ok(link.body.openUrl.startsWith(`${origin}/api/agent/photo/`), link.body.openUrl);
    assert.ok(link.body.script.includes(`'${origin}/agent-photo.html#`), 'script targets the same site');

    // Its redirect reveals the LinkedIn profile, so each link handed out is
    // audited; refused requests hand out nothing.
    const audit = await models.AgentAction.find({ kind: 'photo-link' }).lean();
    assert.deepEqual(audit.map((row) => [row.applicationId, row.result]), [[SOFIA, 'link-created']]);
    assert.ok(!JSON.stringify(audit).includes('sofia-private'), 'the audit row holds no LinkedIn address');

    // Opened in the agent's browser, it lands on the applicant's profile and
    // tells LinkedIn nothing about where it came from.
    const opened = await photoPage(tokenOf(link), { method: 'GET' });
    assert.equal(opened.statusCode, 302);
    assert.equal(opened.headers.location, 'https://www.linkedin.com/in/sofia-private/');
    assert.equal(opened.headers['referrer-policy'], 'no-referrer');
    assert.equal((await photoPage('f'.repeat(64), { method: 'GET' })).statusCode, 410);
    assert.equal((await photoPage('../../x', { method: 'GET' })).statusCode, 410);
  });

  test(`${name}: a photo dropped before approval is used by approve`, async () => {
    const token = tokenOf(await photoLink(SOFIA));
    const dropped = await photoPage(token, { body: { photo: PHOTO, profile: '/in/sofia-private/' } });
    assert.equal(dropped.statusCode, 200, JSON.stringify(dropped.body));
    assert.equal(dropped.body.result, 'waiting-for-approval');
    // One use only.
    assert.equal((await photoPage(token, { body: { photo: PHOTO, profile: '/in/sofia-private/' } })).statusCode, 410);
    assert.equal((await photoPage(token, { method: 'GET' })).statusCode, 410);

    const res = await approve(SOFIA, { notifyApplicant: true });
    assert.equal(res.body.result, 'accepted');
    assert.equal(res.body.photo, 'saved');
    assert.equal(res.body.application.hasPhoto, true);
    assert.equal((await models.CommunityProfile.findOne({ email: 'sofia@example.test' }).lean()).profilePic, PHOTO);
    assert.equal((await models.AgentAction.findOne({ kind: 'decision', applicationId: SOFIA }).lean()).photo, 'drop');
    assert.ok((await models.AgentPhotoDrop.findOne({ applicationId: SOFIA }).lean()).appliedAt);
  });

  test(`${name}: a photo dropped after approval goes straight onto the member`, async () => {
    await approve(SOFIA);
    const dropped = await photoPage(tokenOf(await photoLink(SOFIA)), { body: { photo: PHOTO, profile: '/in/sofia-private' } });
    assert.equal(dropped.body.result, 'saved');
    assert.equal((await models.CommunityProfile.findOne({ email: 'sofia@example.test' }).lean()).profilePic, PHOTO);
  });

  test(`${name}: a dropped photo from the wrong profile, a bad image or an old link is refused`, async () => {
    const token = tokenOf(await photoLink(SOFIA));
    const wrong = await photoPage(token, { body: { photo: PHOTO, profile: '/in/someone-else/' } });
    assert.equal(wrong.statusCode, 409);
    assert.equal(wrong.body.error, 'wrong-profile');
    const bad = await photoPage(token, { body: { photo: 'data:text/html;base64,AAAA', profile: '/in/sofia-private/' } });
    assert.equal(bad.statusCode, 400);
    assert.equal(bad.body.error, 'bad-photo');
    assert.equal(await models.AgentPhotoDrop.countDocuments({ photo: { $ne: null } }), 0);

    // Refusals do not use the link up; running out of time does.
    await models.AgentPhotoDrop.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await photoPage(token, { body: { photo: PHOTO, profile: '/in/sofia-private/' } })).statusCode, 410);
  });

  test(`${name}: an unset key turns photo links off, and a new key voids the old links and photos`, async () => {
    const open = tokenOf(await photoLink(SOFIA));
    const used = tokenOf(await photoLink(SOFIA));
    assert.equal((await photoPage(used, { body: { photo: PHOTO, profile: '/in/sofia-private/' } })).body.result, 'waiting-for-approval');

    delete process.env.ITC_AGENT_API_KEY;
    assert.equal((await photoPage(open, { method: 'GET' })).statusCode, 503);
    assert.equal((await photoPage(open, { body: { photo: PHOTO, profile: '/in/sofia-private/' } })).statusCode, 503);

    const newKey = 'rotated-agent-key-0123456789abcdef';
    process.env.ITC_AGENT_API_KEY = newKey;
    assert.equal((await photoPage(open, { method: 'GET' })).statusCode, 410, 'a link made with the old key');
    const res = await call({ method: 'POST', id: SOFIA, op: 'approve', headers: { authorization: `Bearer ${newKey}` }, body: { notifyApplicant: true } });
    assert.equal(res.body.result, 'accepted');
    assert.equal(res.body.photo, 'not-provided', 'a photo dropped under the old key is not used');
  });

  test(`${name}: the LinkedIn-tab script and the drop page hand the photo over end to end`, async () => {
    const link = await photoLink(SOFIA);

    // The script, on a LinkedIn profile page: one large displayphoto near the top.
    const tab = {
      location: { pathname: '/in/sofia-private/', href: '' },
      scrollY: 0,
      setTimeout,
      document: {
        images: [{
          complete: true,
          currentSrc: 'https://media.licdn.com/dms/image/v2/X/profile-displayphoto-shrink_800_800/0/1?e=1&t=sig',
          getBoundingClientRect: () => ({ width: 200, top: 120 }),
        }],
        createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => PHOTO }),
      },
      fetch: async () => ({ ok: true, blob: async () => ({}) }),
      createImageBitmap: async () => ({ width: 1600, height: 1600 }),
    };
    assert.match(await vm.runInNewContext(link.body.script, tab), /Photo sent/);
    const landing = new URL(tab.location.href);
    assert.equal(landing.pathname, '/agent-photo.html');

    // The page it lands on, on our site: posts to our API from our origin.
    const html = await readFile(new URL('../public/agent-photo.html', import.meta.url), 'utf8');
    const pageScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const status = { textContent: '', dataset: {} };
    const posted = [];
    const page = {
      URLSearchParams,
      document: { getElementById: () => status, title: '' },
      fetch: async (url, init) => {
        posted.push(url);
        const res = await photoPage(url.split('/').pop(), { method: init.method, body: JSON.parse(init.body) });
        return { status: res.statusCode, json: async () => res.body };
      },
    };
    page.window = {
      location: { hash: landing.hash, pathname: landing.pathname },
      history: { replaceState: () => { page.window.location.hash = ''; } },
    };
    vm.runInNewContext(pageScript, page);
    await eventually(() => status.dataset.ok !== undefined, 'the drop page to finish');

    assert.equal(status.dataset.ok, 'true', status.textContent);
    assert.deepEqual(posted, [`/api/agent/photo/${tokenOf(link)}`], 'same-origin, relative URL');
    assert.equal(page.window.location.hash, '', 'the photo and token leave the address bar');
    assert.equal((await approve(SOFIA)).body.photo, 'saved');
  });


  test(`${name}: member photo upgrade list, link and drop save at 800`, async () => {
    const alberto = await models.CommunityProfile.create({
      firstName: 'Alberto', lastName: 'Vendramini', email: 'alberto@example.test',
      linkedIn: 'https://www.linkedin.com/in/alberto-private', profilePic: jpeg(400),
      profession: 'Engineer', status: 'approved',
    });
    await models.CommunityProfile.create({
      firstName: 'No', lastName: 'Link', email: 'nolink@example.test', linkedIn: '',
      profilePic: null, profession: 'Engineer', status: 'unclaimed',
    });
    await models.CommunityProfile.create({
      firstName: 'Pending', lastName: 'Person', email: 'pending@example.test',
      linkedIn: 'https://www.linkedin.com/in/pending-private', profilePic: jpeg(400),
      profession: 'Engineer', status: 'pending',
    });
    const list = await call({ resource: 'members', query: { photo: 'needs-upgrade' } });
    assert.equal(list.statusCode, 200, JSON.stringify(list.body));
    const row = list.body.members.find((m) => m.id === String(alberto._id));
    assert.equal(row.photoWidth, 400);
    assert.equal(row.needsUpgrade, true);
    assert.equal(row.hasLinkedIn, true);
    assert.ok(!JSON.stringify(list.body).includes('alberto@example.test'));
    assert.ok(!JSON.stringify(list.body).includes('alberto-private'));
    assert.ok(!list.body.members.some((m) => m.name === 'Pending Person'));
    assert.equal((await call({ resource: 'members', query: { photo: 'bogus' } })).statusCode, 400);
    assert.equal((await call({ method: 'POST', resource: 'members', id: 'bad', op: 'photo-link' })).statusCode, 400);
    const nolink = list.body.members.find((m) => m.name === 'No Link');
    assert.equal((await call({ method: 'POST', resource: 'members', id: nolink.id, op: 'photo-link' })).body.error, 'no-linkedin');

    const link = await call({ method: 'POST', resource: 'members', id: String(alberto._id), op: 'photo-link' });
    assert.equal(link.statusCode, 200, JSON.stringify(link.body));
    assert.ok(link.body.script.includes('shrink_800_800'));
    assert.ok(link.body.script.includes(String.raw`displayphoto-(shrink|scale)_\d+_\d+`));
    assertNoPrivateData(link.body);
    const dropped = await photoPage(tokenOf(link), { body: { photo: jpeg(800), profile: '/in/alberto-private/' } });
    assert.equal(dropped.body.result, 'saved');
    const after = await call({ resource: 'members', query: { photo: 'all' } });
    const upgraded = after.body.members.find((m) => m.id === String(alberto._id));
    assert.equal(upgraded.photoWidth, 800);
    assert.equal(upgraded.needsUpgrade, false);
    const needs = await call({ resource: 'members', query: { photo: 'needs-upgrade' } });
    assert.ok(!needs.body.members.some((m) => m.id === String(alberto._id)));
  });

  test(`${name}: wrong methods and unknown actions`, async () => {
    const getApprove = await call({ id: SOFIA, op: 'approve' });
    assert.equal(getApprove.statusCode, 405);
    assert.equal(getApprove.headers.allow, 'POST');
    assert.equal((await call({ method: 'POST' })).statusCode, 405);
    assert.equal((await call({ method: 'DELETE', id: SOFIA })).statusCode, 405);
    assert.equal((await call({ method: 'POST', id: SOFIA, op: 'delete', body: { notifyApplicant: true } })).statusCode, 404);
    // Inherited object keys are not actions or statuses.
    for (const op of ['constructor', '__proto__', 'toString']) {
      assert.equal((await call({ method: 'POST', id: SOFIA, op, body: { notifyApplicant: true } })).statusCode, 404, op);
    }
    assert.equal((await call({ query: { status: 'constructor' } })).statusCode, 400);
    assert.equal(net.calls.statusWrites.length, 0);
  });
}
