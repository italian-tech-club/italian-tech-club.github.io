import pino from 'pino';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
} from 'baileys';
import { useMongoAuthState } from './authState.js';

// Silent on purpose: the scheduled run's logs are public (the repo is public),
// and Baileys logs JIDs and message metadata at every level above this.
const silent = pino({ level: 'silent' });

const UNRECOVERABLE = new Set([
  DisconnectReason.loggedOut,
  DisconnectReason.forbidden,
  DisconnectReason.badSession,
]);

const failure = (code) => Object.assign(new Error(code), { code });

/**
 * Open one WhatsApp linked-device connection with auth state from MongoDB.
 *
 * Resolves with `{ sock, auth }` once the connection is open. Rejects with an
 * Error whose `code` is 'pairing-required', 'logged-out', 'timeout' or
 * 'closed-<status>'. Pass `onQr` only when a human is there to scan it
 * (pair.js); without it an unpaired session fails fast instead of waiting.
 *
 * WhatsApp closes the first connection after a QR scan with restartRequired
 * (515) and expects a fresh one, so that close reconnects here.
 */
export async function openWhatsApp({ collection, onQr = null, timeoutMs = 90_000 }) {
  const auth = await useMongoAuthState(collection);
  if (!onQr && !auth.isRegistered()) throw failure('pairing-required');

  let version;
  try {
    ({ version } = await fetchLatestBaileysVersion());
  } catch {
    version = undefined;
  }

  const deadline = Date.now() + timeoutMs;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const sock = makeWASocket({
      version,
      auth: {
        creds: auth.state.creds,
        keys: makeCacheableSignalKeyStore(auth.state.keys, silent),
      },
      logger: silent,
      browser: ['Italian Tech Club', 'Chrome', '1.0'],
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      generateHighQualityLinkPreview: false,
      connectTimeoutMs: 30_000,
      getMessage: async () => undefined,
    });
    sock.ev.on('creds.update', () => auth.saveCreds().catch(() => {}));

    const outcome = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ timeout: true }), Math.max(0, deadline - Date.now()));
      sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
        if (qr) {
          if (onQr) {
            onQr(qr);
          } else {
            clearTimeout(timer);
            resolve({ pairing: true });
          }
        }
        if (connection === 'open') {
          clearTimeout(timer);
          resolve({ open: true });
        }
        if (connection === 'close') {
          clearTimeout(timer);
          resolve({ status: lastDisconnect?.error?.output?.statusCode });
        }
      });
    });

    if (outcome.open) return { sock, auth };
    sock.end(undefined);
    if (outcome.timeout) throw failure('timeout');
    if (outcome.pairing) throw failure('pairing-required');
    if (outcome.status === DisconnectReason.restartRequired) continue;
    if (UNRECOVERABLE.has(outcome.status)) {
      await auth.clearAuth();
      throw failure('logged-out');
    }
    throw failure(`closed-${outcome.status ?? 'unknown'}`);
  }
  throw failure('closed-restart-loop');
}

/**
 * The queue's sendMessage for one open socket.
 *
 * A number WhatsApp does not know is marked `permanent`, so the queue skips the
 * job instead of retrying it five times. A lookup that returns nothing at all
 * is a transient failure and is retried.
 */
export function inviteSender(sock) {
  return async (job) => {
    const results = await sock.onWhatsApp(job.phone);
    if (!results) throw new Error('lookup-failed');
    const [match] = results;
    if (!match?.exists) {
      throw Object.assign(new Error('number-not-on-whatsapp'), { permanent: true });
    }
    await sock.sendMessage(match.jid, { text: job.text });
  };
}
