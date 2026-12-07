import QRCode from 'qrcode';
import { readRegisteredFlag } from './authState.js';
import { withDb } from './cli.js';
import { openWhatsApp } from './connect.js';
import { COLLECTION } from './sender.js';

/**
 * Link the sender to WhatsApp, once, from your own machine.
 *
 *   npm run pair            # first link
 *   npm run pair -- --force # re-link after a logout or a key change
 *
 * Prints a QR in the terminal and stores the session, encrypted with
 * WA_AUTH_KEY, in MongoDB, where the scheduled GitHub Action picks it up.
 * Scan it in WhatsApp > Linked devices > Link a device.
 */
const FORCE = process.argv.includes('--force');

withDb(async (db) => {
  const collection = db.collection(COLLECTION);
  if (FORCE) {
    await collection.deleteMany({ kind: 'auth' });
  } else if (await readRegisteredFlag(collection)) {
    console.log('Already linked. Use `npm run pair -- --force` to link again from scratch.');
    return 0;
  }

  const { sock, auth } = await openWhatsApp({
    collection,
    timeoutMs: 180_000,
    onQr: async (qr) => {
      console.clear();
      console.log(await QRCode.toString(qr, { type: 'terminal', small: true }));
      console.log('WhatsApp > Linked devices > Link a device. The QR refreshes by itself.');
    },
  });
  console.log('Linked. Finishing the first sync, about 15 seconds...');
  await new Promise((resolve) => setTimeout(resolve, 15_000));
  sock.end(undefined);
  await auth.saveCreds();
  console.log('Done. The scheduled sender will use this session.');
  return 0;
});
