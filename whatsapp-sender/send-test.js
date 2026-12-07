import { inviteText, normalizeNumber } from '../server/utils/whatsapp.js';
import { readCreds } from './authState.js';
import { withDb } from './cli.js';
import { COLLECTION, runSender } from './sender.js';

/**
 * Send one test DM through the production path: queue a job, then run the
 * sender exactly as the scheduled Action does.
 *
 *   npm run send-test                      # to the linked account itself
 *   npm run send-test -- +39 347 123 4567  # to another number
 *
 * The text is the real member invite, so you see what members get. The job is
 * marked `test: true` and has no profile, so no member is stamped.
 */
withDb(async (db) => {
  const collection = db.collection(COLLECTION);
  const arg = process.argv.slice(2).join(' ');
  let phone;
  if (arg) {
    phone = normalizeNumber(arg);
    if (!phone) throw new Error('give the number with its country code, e.g. +1 212 555 0123');
  } else {
    const creds = await readCreds(collection);
    phone = creds?.me?.id?.split(/[:@]/)[0];
    if (!phone) throw new Error('WhatsApp is not linked yet: run `npm run pair` first');
  }

  // Earlier test DMs that never went out would all send now; keep one.
  await collection.deleteMany({ kind: 'job', test: true, status: { $in: ['pending', 'failed'] } });
  const now = new Date();
  await collection.insertOne({
    kind: 'job',
    test: true,
    profileId: null,
    phone,
    firstName: '',
    text: inviteText(''),
    status: 'pending',
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  });
  console.log(`queued a test DM to ${arg ? 'that number' : 'your own number'}`);
  return runSender(db);
});
