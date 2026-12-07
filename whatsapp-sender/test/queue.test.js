import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processJobs } from '../queue.js';
import { inviteSender } from '../connect.js';

function fakeCollection(jobs) {
  const updates = [];
  return {
    updates,
    async findOneAndUpdate() {
      const job = jobs.shift();
      if (!job) return null;
      job.attempts = (job.attempts || 0) + 1;
      job.status = 'sending';
      return job;
    },
    async updateOne(filter, update) {
      updates.push({ filter, update });
      return { modifiedCount: 1 };
    },
  };
}

test('processJobs sends, stamps the profile, and gives up on the last attempt', async () => {
  const sentJob = { _id: 'job-1', profileId: 'profile-1', phone: '12125550123', text: 'Ciao', attempts: 0 };
  const failedJob = { _id: 'job-2', profileId: 'profile-2', phone: '393471234567', text: 'Ciao', attempts: 4 };
  const collection = fakeCollection([sentJob, failedJob]);
  const profileUpdates = [];
  const profiles = {
    async updateOne(filter, update) {
      profileUpdates.push({ filter, update });
      return { modifiedCount: 1 };
    },
  };

  const result = await processJobs({
    collection,
    profiles,
    delayMs: 0,
    now: () => new Date('2026-12-07T14:00:00Z'),
    sendMessage: async (job) => {
      if (job._id === 'job-2') throw new Error('timeout');
    },
  });

  assert.deepEqual(result, { sent: 1, failed: 0, skipped: 0, gaveUp: 1 });
  assert.equal(collection.updates[0].update.$set.status, 'sent');
  assert.equal(profileUpdates[0].filter._id, 'profile-1');
  assert.equal(
    profileUpdates[0].update.$set.whatsappInviteSentAt.toISOString(),
    '2026-12-07T14:00:00.000Z',
  );
  assert.equal(collection.updates[1].update.$set.status, 'failed');
  assert.equal(collection.updates[1].update.$set.nextAttemptAt, null);
});

test('processJobs skips permanent failures and retries transient ones', async () => {
  const collection = fakeCollection([
    { _id: 'job-1', phone: '12125550100', text: 'Ciao', attempts: 0 },
    { _id: 'job-2', phone: '12125550101', text: 'Ciao', attempts: 0 },
  ]);
  const result = await processJobs({
    collection,
    profiles: { async updateOne() {} },
    delayMs: 0,
    now: () => new Date('2026-12-07T14:00:00Z'),
    sendMessage: async (job) => {
      if (job._id === 'job-1') throw Object.assign(new Error('number-not-on-whatsapp'), { permanent: true });
      throw new Error('lookup-failed');
    },
  });

  assert.deepEqual(result, { sent: 0, failed: 1, skipped: 1, gaveUp: 0 });
  assert.equal(collection.updates[0].update.$set.status, 'skipped');
  assert.equal(collection.updates[0].update.$set.nextAttemptAt, null);
  assert.equal(collection.updates[1].update.$set.status, 'failed');
  assert.equal(
    collection.updates[1].update.$set.nextAttemptAt.toISOString(),
    '2026-12-07T15:00:00.000Z',
  );
});

test('inviteSender sends to the JID WhatsApp returns', async () => {
  const sent = [];
  const send = inviteSender({
    async onWhatsApp() { return [{ jid: '12125550123@s.whatsapp.net', exists: true }]; },
    async sendMessage(jid, content) { sent.push({ jid, content }); },
  });
  await send({ phone: '12125550123', text: 'Ciao' });
  assert.deepEqual(sent, [{ jid: '12125550123@s.whatsapp.net', content: { text: 'Ciao' } }]);
});

test('inviteSender marks unknown numbers permanent and empty lookups transient', async () => {
  const unknown = inviteSender({ async onWhatsApp() { return []; }, async sendMessage() { throw new Error('sent'); } });
  await assert.rejects(unknown({ phone: '12125550123' }), (error) => error.permanent === true);

  const noAnswer = inviteSender({ async onWhatsApp() { return undefined; }, async sendMessage() { throw new Error('sent'); } });
  await assert.rejects(noAnswer({ phone: '12125550123' }), (error) => !error.permanent && error.message === 'lookup-failed');
});
