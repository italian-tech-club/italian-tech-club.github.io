import { readRegisteredFlag } from './authState.js';
import { inviteSender, openWhatsApp } from './connect.js';
import { countDueJobs, ensureSenderIndexes, processJobs } from './queue.js';

export const COLLECTION = process.env.WHATSAPP_SENDER_COLLECTION || 'whatsapp_sender';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One sender pass: connect, send the due invite DMs, disconnect.
 *
 * With an empty queue it returns before touching WhatsApp, unless `keepalive`
 * is set: WhatsApp unlinks a companion device that stays offline for 30 days,
 * so the daily scheduled run connects anyway.
 *
 * Returns the process exit code. 1 means a human is needed: pairing lost or a
 * member's DM used its last attempt. Logs are public (Actions on a public
 * repo), so they carry counts only.
 */
export async function runSender(db, { keepalive = false } = {}) {
  const collection = db.collection(COLLECTION);
  await ensureSenderIndexes(collection);
  const due = await countDueJobs(collection);
  console.log(`due invite DMs: ${due}${keepalive ? ' (keepalive run)' : ''}`);
  if (!due && !keepalive) return 0;

  if (!(await readRegisteredFlag(collection))) {
    console.error('WhatsApp is not linked. Run `npm run pair` in whatsapp-sender/ and scan the QR.');
    return 1;
  }

  const { sock, auth } = await openWhatsApp({ collection });
  console.log('whatsapp connected');
  try {
    const result = due
      ? await processJobs({
        collection,
        profiles: db.collection('community_profiles'),
        sendMessage: inviteSender(sock),
      })
      : { sent: 0, failed: 0, skipped: 0, gaveUp: 0 };
    console.log(`sent ${result.sent}, retrying ${result.failed}, skipped ${result.skipped}, gave up ${result.gaveUp}`);
    // Long enough for WhatsApp to flush receipts and the notifications queued
    // while the device was offline, so the next run starts clean.
    await sleep(keepalive ? 20_000 : 5_000);
    return result.gaveUp > 0 ? 1 : 0;
  } finally {
    sock.end(undefined);
    await auth.saveCreds();
  }
}
