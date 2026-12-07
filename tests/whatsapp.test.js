import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  countDueWhatsAppInvites,
  inviteText,
  normalizeNumber,
  queueGroupInviteDm,
} from '../server/utils/whatsapp.js';

function fakeModel({ upsertedCount = 1 } = {}) {
  const calls = [];
  return {
    calls,
    async updateOne(filter, update, options) {
      calls.push({ filter, update, options });
      return { upsertedCount };
    },
    async countDocuments(filter) {
      calls.push({ countFilter: filter });
      return 3;
    },
  };
}

test('normalizeNumber strips the + and keeps digits only', () => {
  assert.equal(normalizeNumber('+1 347 445 1649'), '13474451649');
  assert.equal(normalizeNumber('+39 347 1234567'), '393471234567');
  assert.equal(normalizeNumber('13474451649'), '13474451649');
});

test('normalizeNumber rejects numbers without a country code', () => {
  // 10 digits with no country code: US and Italian mobiles are both 10
  // digits, so there is no safe default to prepend.
  assert.equal(normalizeNumber('3474451649'), null);
  assert.equal(normalizeNumber(''), '');
  assert.equal(normalizeNumber(null), '');
  assert.equal(normalizeNumber(undefined), '');
});

test('inviteText greets by first name and carries the group link', () => {
  assert.match(inviteText('Fabio'), /^Ciao Fabio!/);
  assert.match(inviteText('Fabio'), /chat\.whatsapp\.com\/CllWSRvWX49GbLT7dGlSTm/);
  assert.match(inviteText(), /^Ciao! Benvenuto/);
});

test('queueGroupInviteDm enqueues one job and wakes the Render sender', async () => {
  process.env.WHATSAPP_SENDER_URL = 'https://sender.example.test/';
  process.env.WHATSAPP_SENDER_SECRET = 'test-secret';
  let captured;
  globalThis.fetch = async (url, opts) => {
    captured = { url, opts };
    return { status: 202, ok: true };
  };

  const model = fakeModel();
  const result = await queueGroupInviteDm({
    phone: '+1 347 445 1649',
    firstName: 'Fabio',
    profileId: 'profile-1',
    email: 'fabio@example.test',
    model,
  });

  assert.equal(result, 'queued');
  assert.equal(model.calls.length, 1);
  assert.deepEqual(model.calls[0].filter, { kind: 'job', profileId: 'profile-1' });
  assert.equal(model.calls[0].update.$setOnInsert.phone, '13474451649');
  assert.match(model.calls[0].update.$setOnInsert.text, /Ciao Fabio!/);
  assert.equal(captured.url, 'https://sender.example.test/wake');
  assert.equal(captured.opts.headers['x-sender-secret'], 'test-secret');
});

test('queueGroupInviteDm dedupes by profile and rejects bad numbers', async () => {
  delete process.env.WHATSAPP_SENDER_URL;
  delete process.env.WHATSAPP_SENDER_SECRET;
  const model = fakeModel({ upsertedCount: 0 });

  assert.equal(await queueGroupInviteDm({
    phone: '+1 347 445 1649',
    firstName: 'Fabio',
    profileId: 'profile-1',
    model,
  }), 'already-queued');
  assert.equal(await queueGroupInviteDm({
    phone: '3474451649',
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
    phone: '+1 347 445 1649',
    profileId: 'profile-1',
    model,
  }), 'failed');
});

test('countDueWhatsAppInvites only counts due retryable jobs', async () => {
  const model = fakeModel();
  const now = new Date('2026-12-07T14:00:00Z');
  assert.equal(await countDueWhatsAppInvites(model, now), 3);
  assert.equal(model.calls[0].countFilter.kind, 'job');
  assert.deepEqual(model.calls[0].countFilter.status, { $in: ['pending', 'failed'] });
  assert.deepEqual(model.calls[0].countFilter.attempts, { $lt: 5 });
});
