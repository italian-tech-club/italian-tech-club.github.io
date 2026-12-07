import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  inviteText,
  normalizeNumber,
  queueGroupInviteDm,
  startInviteSender,
} from '../server/utils/whatsapp.js';
import { renderMemberWelcome } from '../server/utils/memberWelcome.js';

function fakeModel({ upsertedCount = 1 } = {}) {
  const calls = [];
  return {
    calls,
    async updateOne(filter, update, options) {
      calls.push({ filter, update, options });
      return { upsertedCount };
    },
  };
}

test('normalizeNumber strips the + and keeps digits only', () => {
  assert.equal(normalizeNumber('+1 212 555 0123'), '12125550123');
  assert.equal(normalizeNumber('+39 347 1234567'), '393471234567');
  assert.equal(normalizeNumber('12125550123'), '12125550123');
});

test('normalizeNumber rejects numbers without a country code', () => {
  // 10 digits with no country code: US and Italian mobiles are both 10
  // digits, so there is no safe default to prepend.
  assert.equal(normalizeNumber('2125550123'), null);
  assert.equal(normalizeNumber(''), '');
  assert.equal(normalizeNumber(null), '');
  assert.equal(normalizeNumber(undefined), '');
});

test('inviteText greets by first name and carries the group link', () => {
  assert.match(inviteText('Fabio'), /^Ciao Fabio!/);
  assert.match(inviteText('Fabio'), /chat\.whatsapp\.com\/CllWSRvWX49GbLT7dGlSTm/);
  assert.match(inviteText(), /^Ciao! Benvenuto/);
});

test('queueGroupInviteDm enqueues one job without calling out', async () => {
  globalThis.fetch = async () => {
    throw new Error('enqueueing must not make network calls');
  };

  const model = fakeModel();
  const result = await queueGroupInviteDm({
    phone: '+1 212 555 0123',
    firstName: 'Fabio',
    profileId: 'profile-1',
    email: 'fabio@example.test',
    model,
  });

  assert.equal(result, 'queued');
  assert.equal(model.calls.length, 1);
  assert.deepEqual(model.calls[0].filter, { kind: 'job', profileId: 'profile-1' });
  assert.equal(model.calls[0].update.$setOnInsert.phone, '12125550123');
  assert.match(model.calls[0].update.$setOnInsert.text, /Ciao Fabio!/);
});

test('queueGroupInviteDm dedupes by profile and rejects bad numbers', async () => {
  const model = fakeModel({ upsertedCount: 0 });

  assert.equal(await queueGroupInviteDm({
    phone: '+1 212 555 0123',
    firstName: 'Fabio',
    profileId: 'profile-1',
    model,
  }), 'already-queued');
  assert.equal(await queueGroupInviteDm({
    phone: '2125550123',
    profileId: 'profile-1',
    model,
  }), 'skipped-bad-number');
  assert.equal(await queueGroupInviteDm({
    phone: '',
    profileId: 'profile-1',
    model,
  }), 'skipped-no-number');
});

test('queueGroupInviteDm reports enqueue failures without throwing', async () => {
  const model = {
    async updateOne() {
      throw new Error('mongo down');
    },
  };
  assert.equal(await queueGroupInviteDm({
    phone: '+1 212 555 0123',
    profileId: 'profile-1',
    model,
  }), 'failed');
});

test('welcome email carries the WhatsApp group link', () => {
  const { html } = renderMemberWelcome({
    profile: { firstName: 'Fabio', lastName: 'Rossi' },
    link: 'https://example.test/claim',
  });
  assert.match(html, /href="https:\/\/chat\.whatsapp\.com\/CllWSRvWX49GbLT7dGlSTm/);
  assert.match(html, /Ciao Fabio!/);
});

test('startInviteSender does nothing without a token', async () => {
  let called = false;
  const outcome = await startInviteSender({ token: '', fetchImpl: async () => { called = true; } });
  assert.equal(outcome, 'no-token');
  assert.equal(called, false);
});

test('startInviteSender dispatches the sender workflow on main', async () => {
  const calls = [];
  const outcome = await startInviteSender({
    token: 'tok',
    fetchImpl: async (url, init) => { calls.push({ url, init }); return { ok: true, status: 204 }; },
  });
  assert.equal(outcome, 'started');
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/repos\/italian-tech-club\/italian-tech-club\.github\.io\/actions\/workflows\/whatsapp-invites\.yml\/dispatches$/);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: 'main' });
});

test('startInviteSender reports a refused or failed dispatch without throwing', async () => {
  assert.equal(await startInviteSender({ token: 'tok', fetchImpl: async () => ({ ok: false, status: 401 }) }), 'failed-401');
  assert.equal(await startInviteSender({ token: 'tok', fetchImpl: async () => { throw new Error('offline'); } }), 'failed');
});
