import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processJobs } from '../queue.js';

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

test('processJobs sends, stamps the profile, and records failures', async () => {
  const sentJob = { _id: 'job-1', profileId: 'profile-1', phone: '13474451649', text: 'Ciao', attempts: 0 };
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
      if (job._id === 'job-2') throw new Error('number-not-on-whatsapp');
    },
  });

  assert.deepEqual(result, { sent: 1, failed: 1 });
  assert.equal(collection.updates[0].update.$set.status, 'sent');
  assert.equal(profileUpdates[0].filter._id, 'profile-1');
  assert.equal(
    profileUpdates[0].update.$set.whatsappInviteSentAt.toISOString(),
    '2026-12-07T14:00:00.000Z',
  );
  assert.equal(collection.updates[1].update.$set.status, 'failed');
  assert.equal(collection.updates[1].update.$set.nextAttemptAt, null);
});
