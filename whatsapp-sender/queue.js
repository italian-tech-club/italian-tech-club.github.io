const STALE_LOCK_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const RETRY_DELAY_MS = 60 * 60 * 1000;

export async function ensureSenderIndexes(collection) {
  await Promise.all([
    collection.createIndex(
      { kind: 1, key: 1 },
      { unique: true, partialFilterExpression: { key: { $type: 'string' } } },
    ),
    collection.createIndex(
      { kind: 1, profileId: 1 },
      { unique: true, partialFilterExpression: { kind: 'job', profileId: { $type: 'objectId' } } },
    ),
    collection.createIndex({ kind: 1, status: 1, createdAt: 1 }),
  ]);
}

export function dueJobFilter(now = new Date()) {
  return {
    kind: 'job',
    attempts: { $lt: MAX_ATTEMPTS },
    $or: [
      {
        status: { $in: ['pending', 'failed'] },
        $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }],
      },
      {
        status: 'sending',
        lockedAt: { $lte: new Date(now.getTime() - STALE_LOCK_MS) },
      },
    ],
  };
}

export async function claimNextJob(collection, now = new Date()) {
  const result = await collection.findOneAndUpdate(
    dueJobFilter(now),
    {
      $set: { status: 'sending', lockedAt: now, updatedAt: now },
      $inc: { attempts: 1 },
    },
    { sort: { createdAt: 1 }, returnDocument: 'after' },
  );
  // mongodb driver v6+ returns the document directly; older shapes wrap it.
  return result?.value ?? result ?? null;
}

export async function markJobSent(collection, profiles, job, now = new Date()) {
  await collection.updateOne(
    { _id: job._id },
    {
      $set: {
        status: 'sent',
        sentAt: now,
        lockedAt: null,
        lastError: null,
        nextAttemptAt: null,
        updatedAt: now,
      },
    },
  );
  if (job.profileId) {
    await profiles.updateOne(
      { _id: job.profileId },
      { $set: { whatsappInviteSentAt: now, updatedAt: now } },
    );
  }
}

export async function markJobFailed(collection, job, error, now = new Date()) {
  const exhausted = (job.attempts || 0) >= MAX_ATTEMPTS;
  await collection.updateOne(
    { _id: job._id },
    {
      $set: {
        status: 'failed',
        lockedAt: null,
        lastError: String(error?.message || error || 'send failed').slice(0, 500),
        nextAttemptAt: exhausted ? null : new Date(now.getTime() + RETRY_DELAY_MS),
        updatedAt: now,
      },
    },
  );
  return exhausted;
}

/** A failure no retry can fix, such as a number that is not on WhatsApp. */
export async function markJobSkipped(collection, job, error, now = new Date()) {
  await collection.updateOne(
    { _id: job._id },
    {
      $set: {
        status: 'skipped',
        lockedAt: null,
        lastError: String(error?.message || error).slice(0, 500),
        nextAttemptAt: null,
        updatedAt: now,
      },
    },
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Drain due invite jobs through an already-connected WhatsApp socket.
 * sendMessage(job) must throw on failure, with `permanent: true` when a retry
 * cannot help. Jobs are claimed one at a time so a crash mid-batch leaves at
 * most one stale lock, which later becomes due. `gaveUp` counts jobs that just
 * used their last attempt: those members will not get the DM without a human.
 */
export async function processJobs({
  collection,
  profiles,
  sendMessage,
  limit = 20,
  delayMs = 1500,
  now = () => new Date(),
}) {
  const result = { sent: 0, failed: 0, skipped: 0, gaveUp: 0 };

  for (let i = 0; i < limit; i += 1) {
    const job = await claimNextJob(collection, now());
    if (!job) break;
    try {
      await sendMessage(job);
      await markJobSent(collection, profiles, job, now());
      result.sent += 1;
    } catch (error) {
      if (error?.permanent) {
        await markJobSkipped(collection, job, error, now());
        result.skipped += 1;
      } else if (await markJobFailed(collection, job, error, now())) {
        result.gaveUp += 1;
      } else {
        result.failed += 1;
      }
    }
    if (delayMs > 0) await sleep(delayMs);
  }

  return result;
}

export async function countDueJobs(collection, now = new Date()) {
  return collection.countDocuments(dueJobFilter(now));
}
