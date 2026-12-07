import http from 'node:http';
import crypto from 'node:crypto';
import { MongoClient } from 'mongodb';
import QRCode from 'qrcode';
import pino from 'pino';
import { HttpsProxyAgent } from 'https-proxy-agent';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
} from 'baileys';
import { readRegisteredFlag, useMongoAuthState } from './authState.js';
import { countDueJobs, ensureSenderIndexes, processJobs } from './queue.js';

/**
 * Tiny free WhatsApp invite sender for Render's sleeping free tier.
 *
 * It is not Evolution and it is not always on. It wakes on /wake, reconnects
 * to WhatsApp using Baileys auth state stored in MongoDB, drains queued
 * invite jobs from the same whatsapp_sender collection, then Render puts it
 * back to sleep after inactivity.
 */

const PORT = Number(process.env.PORT || 10000);
const MONGODB_URI = process.env.MONGODB_URI || '';
const SENDER_SECRET = process.env.SENDER_SECRET || '';
const COLLECTION = process.env.WHATSAPP_SENDER_COLLECTION || 'whatsapp_sender';
const logger = pino({ level: process.env.LOG_LEVEL || 'info' });
const baileysLogger = pino({ level: 'error' });
// Some local environments only allow egress through an HTTP proxy. Baileys'
// WebSocket needs that proxy explicitly; Render normally has no proxy env.
const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy
  || process.env.HTTP_PROXY || process.env.http_proxy || '';
const proxyAgent = proxyUrl ? new HttpsProxyAgent(proxyUrl) : undefined;

let mongoClient = null;
let collectionsPromise = null;
let socket = null;
let socketPromise = null;
let processingPromise = null;
let connectionState = 'idle';
let paired = false;
let latestQr = null;
let lastError = null;
let reconnectTimer = null;
let openWaiters = [];

function maskPhone(phone) {
  const digits = String(phone || '');
  return digits.length > 4 ? `${digits.slice(0, 3)}***${digits.slice(-2)}` : '***';
}

async function getCollections() {
  if (!MONGODB_URI) throw new Error('MONGODB_URI is not set');
  if (!collectionsPromise) {
    collectionsPromise = (async () => {
      mongoClient = new MongoClient(MONGODB_URI, {
        serverSelectionTimeoutMS: 10000,
        connectTimeoutMS: 10000,
      });
      await mongoClient.connect();
      const db = mongoClient.db();
      const sender = db.collection(COLLECTION);
      const profiles = db.collection('community_profiles');
      await ensureSenderIndexes(sender);
      paired = await readRegisteredFlag(sender);
      return { sender, profiles };
    })().catch((error) => {
      collectionsPromise = null;
      throw error;
    });
  }
  return collectionsPromise;
}

function notifyOpenWaiters() {
  const waiters = openWaiters;
  openWaiters = [];
  waiters.forEach((resolve) => resolve(connectionState));
}

function waitForOpen(timeoutMs = 55000) {
  if (connectionState === 'open') return Promise.resolve(connectionState);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(connectionState), timeoutMs);
    openWaiters.push((state) => {
      clearTimeout(timer);
      resolve(state);
    });
  });
}

async function sendJob(job) {
  if (!socket || connectionState !== 'open') {
    throw new Error('whatsapp-not-connected');
  }
  let jid = `${job.phone}@s.whatsapp.net`;
  if (typeof socket.onWhatsApp === 'function') {
    const [result] = await socket.onWhatsApp(job.phone);
    if (result && result.exists === false) {
      throw new Error('number-not-on-whatsapp');
    }
    if (result?.jid) jid = result.jid;
  }
  logger.info({ phone: maskPhone(job.phone) }, 'sending whatsapp invite');
  await socket.sendMessage(jid, { text: job.text });
}

async function drainQueue() {
  if (processingPromise) return processingPromise;
  processingPromise = (async () => {
    const { sender, profiles } = await getCollections();
    if (connectionState !== 'open') {
      await ensureSocket();
      return { sent: 0, failed: 0, state: connectionState };
    }
    const result = await processJobs({
      collection: sender,
      profiles,
      sendMessage: sendJob,
    });
    logger.info(result, 'whatsapp invite queue drained');
    return { ...result, state: connectionState };
  })().catch((error) => {
    lastError = error.message;
    logger.error({ err: error }, 'queue drain failed');
    return { sent: 0, failed: 0, state: connectionState, error: error.message };
  }).finally(() => {
    processingPromise = null;
  });
  return processingPromise;
}

function scheduleReconnect(delayMs = 5000) {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    ensureSocket().catch((error) => {
      lastError = error.message;
      logger.error({ err: error }, 'reconnect failed');
    });
  }, delayMs);
  reconnectTimer.unref?.();
}

async function ensureSocket() {
  if (socket && ['connecting', 'pairing', 'open'].includes(connectionState)) {
    return socket;
  }
  if (socketPromise) return socketPromise;

  socketPromise = (async () => {
    const { sender } = await getCollections();
    const auth = await useMongoAuthState(sender);
    paired = auth.isRegistered();
    connectionState = paired ? 'connecting' : 'pairing';
    latestQr = null;

    let version;
    try {
      ({ version } = await fetchLatestBaileysVersion());
    } catch {
      version = undefined;
    }

    const sock = makeWASocket({
      version,
      auth: {
        creds: auth.state.creds,
        keys: makeCacheableSignalKeyStore(auth.state.keys, baileysLogger),
      },
      logger: baileysLogger,
      printQRInTerminal: false,
      browser: ['Italian Tech Club', 'Chrome', '1.0'],
      markOnlineOnConnect: false,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      connectTimeoutMs: 30000,
      qrTimeout: 60000,
      keepAliveIntervalMs: 30000,
      getMessage: async () => undefined,
      agent: proxyAgent,
      fetchAgent: proxyAgent,
    });
    socket = sock;

    sock.ev.on('creds.update', async () => {
      try {
        await auth.saveCreds();
        paired = auth.isRegistered();
      } catch (error) {
        lastError = error.message;
        logger.error({ err: error }, 'failed to save whatsapp creds');
      }
    });

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        latestQr = qr;
        connectionState = 'pairing';
        logger.info('whatsapp pairing QR ready');
      }
      if (connection === 'open') {
        connectionState = 'open';
        paired = true;
        latestQr = null;
        lastError = null;
        logger.info('whatsapp connected');
        notifyOpenWaiters();
        drainQueue();
      }
      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const reason = DisconnectReason[statusCode] || statusCode || 'unknown';
        logger.warn({ reason }, 'whatsapp connection closed');
        if (socket === sock) socket = null;
        connectionState = 'closed';
        notifyOpenWaiters();

        if (
          statusCode === DisconnectReason.loggedOut
          || statusCode === DisconnectReason.forbidden
          || statusCode === DisconnectReason.badSession
        ) {
          paired = false;
          latestQr = null;
          try {
            await auth.clearAuth();
          } catch (error) {
            logger.error({ err: error }, 'failed to clear whatsapp auth');
          }
          scheduleReconnect(2000);
        } else if (statusCode === DisconnectReason.restartRequired) {
          scheduleReconnect(1000);
        } else if (statusCode === DisconnectReason.connectionReplaced) {
          // Another linked session took over. Do not fight it; next wake can retry.
          connectionState = 'idle';
        } else {
          scheduleReconnect(5000);
        }
      }
    });

    return sock;
  })().catch((error) => {
    connectionState = 'closed';
    lastError = error.message;
    throw error;
  }).finally(() => {
    socketPromise = null;
  });

  return socketPromise;
}

async function bootCheck() {
  try {
    const { sender } = await getCollections();
    const due = await countDueJobs(sender);
    logger.info({ paired, due }, 'whatsapp sender boot check');
    if (!paired || due > 0) await ensureSocket();
  } catch (error) {
    lastError = error.message;
    logger.error({ err: error }, 'boot check failed');
  }
}

function secretMatches(candidate) {
  if (!SENDER_SECRET || !candidate) return false;
  const expected = Buffer.from(SENDER_SECRET);
  const actual = Buffer.from(String(candidate));
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function isAuthorized(req, url) {
  return secretMatches(req.headers['x-sender-secret'])
    || secretMatches(url.searchParams.get('secret'));
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(html),
    'cache-control': 'no-store',
  });
  res.end(html);
}

async function handlePair(req, res, url) {
  if (!isAuthorized(req, url)) return sendJson(res, 401, { ok: false, error: 'unauthorized' });
  await ensureSocket();
  if (paired && connectionState === 'open') {
    return sendHtml(res, 200, '<!doctype html><title>WhatsApp sender</title><main style="font-family:system-ui;padding:2rem"><h1>WhatsApp collegato</h1><p>Il sender è pronto.</p></main>');
  }
  if (!latestQr) {
    return sendHtml(res, 200, '<!doctype html><title>WhatsApp sender</title><meta http-equiv="refresh" content="3"><main style="font-family:system-ui;padding:2rem"><h1>Preparazione QR…</h1><p>La pagina si ricarica da sola.</p></main>');
  }
  const dataUrl = await QRCode.toDataURL(latestQr, { width: 360, margin: 2 });
  return sendHtml(res, 200, `<!doctype html><title>Collega WhatsApp</title><meta http-equiv="refresh" content="20"><main style="font-family:system-ui;padding:2rem;text-align:center"><h1>Collega WhatsApp</h1><p>WhatsApp &gt; Dispositivi collegati &gt; Collega un dispositivo</p><img alt="QR WhatsApp" src="${dataUrl}" width="360" height="360"><p>Il QR si aggiorna automaticamente.</p></main>`);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      return sendJson(res, 200, { ok: true, service: 'itc-whatsapp-sender', state: connectionState, paired });
    }
    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, { ok: true, state: connectionState, paired, lastError });
    }
    if (req.method === 'GET' && url.pathname === '/pair') {
      return await handlePair(req, res, url);
    }
    if (req.method === 'GET' && url.pathname === '/status') {
      if (!isAuthorized(req, url)) return sendJson(res, 401, { ok: false, error: 'unauthorized' });
      const { sender } = await getCollections();
      const due = await countDueJobs(sender);
      return sendJson(res, 200, { ok: true, state: connectionState, paired, due, lastError });
    }
    if (req.method === 'POST' && url.pathname === '/wake') {
      if (!isAuthorized(req, url)) return sendJson(res, 401, { ok: false, error: 'unauthorized' });
      ensureSocket()
        .then(() => drainQueue())
        .catch((error) => logger.error({ err: error }, 'wake failed'));
      return sendJson(res, 202, { ok: true, state: connectionState, paired });
    }
    if (req.method === 'POST' && url.pathname === '/process') {
      if (!isAuthorized(req, url)) return sendJson(res, 401, { ok: false, error: 'unauthorized' });
      await ensureSocket();
      const state = await waitForOpen();
      if (state !== 'open') {
        return sendJson(res, 409, { ok: false, state, paired, error: paired ? 'not-connected' : 'pairing-required' });
      }
      const result = await drainQueue();
      return sendJson(res, 200, { ok: true, ...result });
    }
    return sendJson(res, 404, { ok: false, error: 'not-found' });
  } catch (error) {
    lastError = error.message;
    logger.error({ err: error, path: url.pathname }, 'request failed');
    return sendJson(res, 500, { ok: false, error: error.message });
  }
});

server.listen(PORT, () => {
  logger.info({ port: PORT }, 'whatsapp sender listening');
  bootCheck();
});
