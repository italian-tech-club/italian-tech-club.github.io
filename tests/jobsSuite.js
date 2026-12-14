/**
 * The job board API's behaviour, run once per mount point: the Vercel function
 * (jobs-api.test.js) and the express mirror (jobs-api-express.test.js).
 *
 * Resend is faked at `fetch`; MongoDB is real (an in-memory server), because
 * "one ask per role per member" lives in a unique index.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const DAY = 24 * 60 * 60 * 1000;
const ADMIN_EMAIL = 'giuseppe.concialdi@gmail.com';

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

export const validJob = (overrides = {}) => ({
  title: 'Senior Backend Engineer',
  company: 'Example Labs',
  companyUrl: 'example.com',
  location: 'New York, NY',
  workplace: 'hybrid',
  employmentType: 'full-time',
  seniority: 'senior',
  category: 'engineering',
  visa: ['h1b-transfer', 'opt'],
  salaryMin: '160k',
  salaryMax: '$200,000',
  description: 'Build the payments ledger with a small team. Go or TypeScript, Postgres, and care for correctness.',
  applyUrl: 'https://example.com/careers/backend',
  referralBonus: '$3k employee referral bonus',
  relation: 'hiring-manager',
  ...overrides,
});

/**
 * @param {string} name  Label for the mount point under test.
 * @param {() => Promise<(req, res) => Promise>} load  Returns the handler for
 *   /api/community/jobs. Called after MongoDB is up.
 */
export function jobsSuite(name, load) {
  let mongo;
  let invoke;
  let emails;
  let resendDown;
  const tokens = {};
  const profiles = {};
  const models = {};

  async function call({ as, method = 'GET', id, op, body } = {}) {
    const query = { ...(id ? { id } : {}), ...(op ? { op } : {}) };
    const headers = as ? { authorization: `Bearer ${tokens[as]}` } : {};
    const res = response();
    await invoke({ method, headers, query, body }, res);
    return res;
  }
  const post = (as, body) => call({ as, method: 'POST', body });
  const ask = (as, id, message = 'Ciao! I build payment systems at a fintech and I am on an H-1B. Happy to chat.') => (
    call({ as, method: 'POST', id, op: 'ask', body: { message } })
  );

  async function member(key, { status = 'approved', email = `${key}@example.test`, firstName } = {}) {
    const profile = await models.CommunityProfile.create({
      firstName: firstName || key[0].toUpperCase() + key.slice(1),
      lastName: 'Rossi',
      email,
      profession: 'Engineer',
      company: 'Acme',
      linkedIn: `https://www.linkedin.com/in/${key}`,
      status,
    });
    tokens[key] = crypto.randomBytes(16).toString('hex');
    await models.MemberSession.create({
      tokenHash: sha256(tokens[key]), profileId: profile._id, email, expiresAt: new Date(Date.now() + DAY),
    });
    profiles[key] = profile;
    return profile;
  }

  before(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.RESEND_API_KEY = 'test-resend-key';
    await mongoose.connect(mongo.getUri());
    invoke = await load();
    for (const model of ['CommunityProfile', 'MemberSession', 'AdminSession', 'Job', 'JobAsk']) {
      models[model] = mongoose.model(model);
      await models[model].init();
    }
  });

  beforeEach(async () => {
    emails = [];
    resendDown = false;
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(String(input));
      if (url.hostname !== 'api.resend.com') throw new Error(`Unexpected fetch in test: ${url}`);
      if (resendDown) return new Response('down', { status: 500 });
      emails.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: 'email_1' }), { status: 200 });
    };
    await Promise.all(Object.values(models).map((model) => model.deleteMany({})));
    await member('sofia');
    await member('luca');
    await member('pending', { status: 'pending' });
    tokens.admin = crypto.randomBytes(16).toString('hex');
    await models.AdminSession.create({ tokenHash: sha256(tokens.admin), email: ADMIN_EMAIL, expiresAt: new Date(Date.now() + DAY) });
  });

  after(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test(`${name}: a member posts a role and the form's cleanup is applied`, async () => {
    const res = await post('sofia', validJob());
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    const { job } = res.body;
    assert.equal(job.companyUrl, 'https://example.com/');
    assert.equal(job.salaryMin, 160000);
    assert.equal(job.salaryMax, 200000);
    assert.equal(job.mine, true);
    assert.equal(job.askCount, 0);
    const daysUp = (new Date(job.expiresAt) - Date.now()) / DAY;
    assert.ok(daysUp > 29.9 && daysUp <= 30, `expires in ${daysUp} days`);
    // The club inbox hears about every new post.
    assert.equal(emails.length, 1);
    assert.match(emails[0].subject, /New job post: Senior Backend Engineer at Example Labs/);
  });

  test(`${name}: an invalid post comes back with a message per field`, async () => {
    const res = await post('sofia', validJob({ title: ' ', visa: ['none', 'opt'], salaryMin: '200k', salaryMax: '150k', applyUrl: 'not a url' }));
    assert.equal(res.statusCode, 400);
    assert.deepEqual(Object.keys(res.body.errors).sort(), ['applyUrl', 'salaryMax', 'title', 'visa']);
    assert.equal(await models.Job.countDocuments(), 0);
  });

  test(`${name}: only approved members can post`, async () => {
    assert.equal((await post(undefined, validJob())).statusCode, 401);
    assert.equal((await post('pending', validJob())).statusCode, 401);
  });

  test(`${name}: visitors get a teaser with no company or poster`, async () => {
    await post('sofia', validJob());
    await post('sofia', validJob({ title: 'Product Designer', category: 'design', visa: ['none'] }));
    assert.equal((await post('sofia', validJob({ title: 'Research Intern', category: 'research', visa: ['j1'] }))).statusCode, 201);
    const res = await call();
    assert.equal(res.body.memberView, false);
    assert.equal(res.body.count, 3);
    assert.equal(res.body.visaFriendly, 2);
    assert.deepEqual(res.body.teaser.find((job) => job.title === 'Research Intern').visa, ['j1']);
    const text = JSON.stringify(res.body);
    for (const secret of ['Example Labs', 'Sofia', 'sofia@example.test', 'payments ledger']) {
      assert.ok(!text.includes(secret), `teaser leaked ${secret}`);
    }
  });

  test(`${name}: a logo is stored with the post as an image, and links are refused`, async () => {
    const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const bad = await post('sofia', validJob({ companyLogo: 'https://example.com/logo.png' }));
    assert.equal(bad.statusCode, 400);
    assert.ok(bad.body.errors.companyLogo);
    const { body: { job } } = await post('sofia', validJob({ companyLogo: logo }));
    assert.equal(job.companyLogo, logo);
    assert.equal((await call({ as: 'luca' })).body.jobs[0].companyLogo, logo);
    assert.ok(!JSON.stringify((await call()).body).includes('data:image'), 'teaser leaked the logo');
  });

  test(`${name}: members see the board with the poster, and only the poster sees the ask count`, async () => {
    const { body: { job } } = await post('sofia', validJob());
    const res = await call({ as: 'luca' });
    assert.equal(res.body.memberView, true);
    assert.equal(res.body.jobs.length, 1);
    const seen = res.body.jobs[0];
    assert.equal(seen.poster.firstName, 'Sofia');
    assert.equal(seen.poster.email, undefined);
    assert.equal(seen.mine, false);
    assert.equal(seen.askCount, undefined);
    const own = await call({ as: 'sofia', id: job._id });
    assert.equal(own.body.job.askCount, 0);
  });

  test(`${name}: asking emails the poster with the asker as Reply-To, once per role`, async () => {
    const { body: { job } } = await post('sofia', validJob({ title: 'Engineer <b>now</b>' }));
    await models.CommunityProfile.updateOne({ _id: profiles.luca._id }, { profilePic: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=' });
    emails = [];
    const res = await ask('luca', job._id, 'Ciao Sofia, <script>alert(1)</script> I would love to hear more about the team.');
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    assert.equal(emails.length, 1);
    assert.deepEqual(emails[0].to, ['sofia@example.test']);
    assert.equal(emails[0].reply_to, 'luca@example.test');
    assert.ok(!emails[0].html.includes('<script>'), 'message must be escaped');
    assert.ok(emails[0].html.includes('&lt;script&gt;'));
    assert.ok(!emails[0].html.includes('<b>now</b>'), 'title must be escaped');
    assert.ok(emails[0].html.includes('Italian Tech Club member'), 'the asker profile card is attached');
    assert.ok(emails[0].html.includes('Engineer at Acme'));
    assert.ok(emails[0].html.includes('https://www.linkedin.com/in/luca'));
    assert.ok(emails[0].html.includes('src="cid:asker-photo"'), 'the photo shows from an inline attachment');
    assert.equal(emails[0].attachments[0].content_id, 'asker-photo');
    assert.ok(!emails[0].html.includes('data:image'), 'no data URL in the email body');

    const again = await ask('luca', job._id);
    assert.equal(again.statusCode, 409);
    const listed = await call({ as: 'luca' });
    assert.equal(listed.body.jobs[0].asked, true);
    const own = await call({ as: 'sofia', id: job._id });
    assert.equal(own.body.job.askCount, 1);
  });

  test(`${name}: an ask that fails to send is not recorded, so it can be retried`, async () => {
    const { body: { job } } = await post('sofia', validJob());
    resendDown = true;
    assert.equal((await ask('luca', job._id)).statusCode, 502);
    assert.equal(await models.JobAsk.countDocuments(), 0);
    resendDown = false;
    assert.equal((await ask('luca', job._id)).statusCode, 201);
  });

  test(`${name}: the board lists the best-paid roles first, roles without pay last`, async () => {
    await post('sofia', validJob({ title: 'Mid pay', salaryMin: '120k', salaryMax: '150k' }));
    await post('sofia', validJob({ title: 'No pay', salaryMin: '', salaryMax: '' }));
    await post('sofia', validJob({ title: 'Top pay', salaryMin: '200k', salaryMax: '260k' }));
    await post('luca', validJob({ title: 'Floor only', salaryMin: '170k', salaryMax: '' })); // 3 posts a day each
    const listed = await call({ as: 'luca' });
    assert.deepEqual(listed.body.jobs.map((job) => job.title), ['Top pay', 'Floor only', 'Mid pay', 'No pay']);
    const teaser = await call({});
    assert.deepEqual(teaser.body.teaser.map((job) => job.title), ['Top pay', 'Floor only', 'Mid pay', 'No pay']);
    assert.equal(teaser.body.teaser[0].salaryMin, undefined, 'visitors still get no pay');
  });

  test(`${name}: asks are refused on your own post, when too short, and when the role is closed`, async () => {
    const { body: { job } } = await post('sofia', validJob());
    assert.equal((await ask('sofia', job._id)).statusCode, 400);
    assert.equal((await ask('luca', job._id, 'hi')).statusCode, 400);
    await call({ as: 'sofia', method: 'POST', id: job._id, op: 'close' });
    assert.equal((await ask('luca', job._id)).statusCode, 404);
  });

  test(`${name}: an expired post leaves the board, stays in the poster's list, and renews`, async () => {
    const { body: { job } } = await post('sofia', validJob());
    await models.Job.updateOne({ _id: job._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await call({ as: 'luca' })).body.jobs.length, 0);
    const own = await call({ as: 'sofia' });
    assert.equal(own.body.jobs.length, 0);
    assert.equal(own.body.ownPast.length, 1);
    assert.equal(own.body.ownPast[0].live, false);
    const renewed = await call({ as: 'sofia', method: 'POST', id: job._id, op: 'renew' });
    assert.equal(renewed.statusCode, 200);
    assert.equal(renewed.body.job.live, true);
    assert.equal((await call({ as: 'luca' })).body.jobs.length, 1);
  });

  test(`${name}: the poster closes, reopens and edits; others can't`, async () => {
    const { body: { job } } = await post('sofia', validJob());
    assert.equal((await call({ as: 'luca', method: 'POST', id: job._id, op: 'close' })).statusCode, 403);
    assert.equal((await call({ as: 'luca', method: 'PUT', id: job._id, body: validJob() })).statusCode, 403);
    const closed = await call({ as: 'sofia', method: 'POST', id: job._id, op: 'close' });
    assert.equal(closed.body.job.status, 'closed');
    const reopened = await call({ as: 'sofia', method: 'POST', id: job._id, op: 'reopen' });
    assert.equal(reopened.body.job.status, 'open');
    const edited = await call({ as: 'sofia', method: 'PUT', id: job._id, body: validJob({ title: 'Staff Backend Engineer' }) });
    assert.equal(edited.statusCode, 200);
    assert.equal(edited.body.job.title, 'Staff Backend Engineer');
  });

  test(`${name}: an admin takes a post down and puts it back`, async () => {
    const { body: { job } } = await post('sofia', validJob());
    assert.equal((await call({ as: 'luca', method: 'POST', id: job._id, op: 'remove' })).statusCode, 401);
    const removed = await call({ as: 'admin', method: 'POST', id: job._id, op: 'remove' });
    assert.equal(removed.body.job.status, 'removed');
    assert.equal((await call({ as: 'luca' })).body.jobs.length, 0);
    assert.equal((await call({ as: 'luca', id: job._id })).statusCode, 404);
    assert.equal((await call({ as: 'sofia', method: 'PUT', id: job._id, body: validJob() })).statusCode, 403);

    const adminList = await call({ as: 'admin', op: 'admin' });
    assert.equal(adminList.body.jobs[0].poster.email, 'sofia@example.test');
    assert.equal((await call({ as: 'luca', op: 'admin' })).statusCode, 401);

    const restored = await call({ as: 'admin', method: 'POST', id: job._id, op: 'restore' });
    assert.equal(restored.body.job.status, 'open');
    assert.equal((await call({ as: 'luca' })).body.jobs.length, 1);
  });

  test(`${name}: a member can post three roles a day`, async () => {
    for (let i = 0; i < 3; i += 1) assert.equal((await post('sofia', validJob({ title: `Role ${i}` }))).statusCode, 201);
    assert.equal((await post('sofia', validJob())).statusCode, 429);
  });

  test(`${name}: a malformed id is a 404, not a crash`, async () => {
    assert.equal((await call({ as: 'luca', id: 'nope' })).statusCode, 404);
    assert.equal((await call({ as: 'luca', id: 'a'.repeat(24) })).statusCode, 404);
  });
}
