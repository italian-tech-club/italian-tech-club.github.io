import crypto from 'node:crypto';
import { BufferJSON, initAuthCreds, proto } from 'baileys';

/**
 * Baileys auth state backed by the whatsapp_sender Mongo collection.
 *
 * Each scheduled run starts on a fresh GitHub runner, so credentials and
 * signal keys cannot live in files. They live beside the invite jobs in one
 * collection as { kind: 'auth', key, value } documents.
 *
 * Values are encrypted with WA_AUTH_KEY (AES-256-GCM). The session is as good
 * as the WhatsApp account itself, and the site's database credentials sit in
 * Vercel; the key lives only in the GitHub secret and the local .env, so a
 * leaked database alone does not hand over the account.
 */

const SEALED_PREFIX = 'v1:';

export function loadAuthKey(raw = process.env.WA_AUTH_KEY) {
  const key = Buffer.from(String(raw || ''), 'base64');
  if (key.length !== 32) {
    throw new Error('WA_AUTH_KEY must be 32 random bytes in base64 (openssl rand -base64 32)');
  }
  return key;
}

export function seal(text, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return SEALED_PREFIX + [iv, cipher.getAuthTag(), body].map((b) => b.toString('base64')).join(':');
}

export function unseal(value, key) {
  const [iv, tag, body] = String(value).slice(SEALED_PREFIX.length).split(':').map((p) => Buffer.from(p, 'base64'));
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('WA_AUTH_KEY does not match the stored WhatsApp session; re-link with `npm run pair -- --force`');
  }
}

export async function useMongoAuthState(collection, key = loadAuthKey()) {
  async function writeData(data, name) {
    const value = seal(JSON.stringify(data, BufferJSON.replacer), key);
    await collection.updateOne(
      { kind: 'auth', key: name },
      {
        $set: { kind: 'auth', key: name, value, updatedAt: new Date() },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true },
    );
  }

  // A value that does not decrypt throws rather than reading as empty: an
  // empty creds read would mint fresh ones and overwrite the linked session.
  async function readData(name) {
    const doc = await collection.findOne({ kind: 'auth', key: name });
    if (!doc?.value) return null;
    return JSON.parse(unseal(doc.value, key), BufferJSON.reviver);
  }

  async function removeData(name) {
    await collection.deleteOne({ kind: 'auth', key: name });
  }

  let creds = await readData('creds');
  if (!creds) {
    creds = initAuthCreds();
    await writeData(creds, 'creds');
  }

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          await Promise.all(ids.map(async (id) => {
            let value = await readData(`${type}-${id}`);
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.create(value);
            }
            data[id] = value;
          }));
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category] || {})) {
              const value = data[category][id];
              const key = `${category}-${id}`;
              tasks.push(value ? writeData(value, key) : removeData(key));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: () => writeData(creds, 'creds'),
    clearAuth: () => collection.deleteMany({ kind: 'auth' }),
    isRegistered: () => isLinked(creds),
  };
}

/** The stored Baileys creds, or null before the first pairing. */
export async function readCreds(collection, key = loadAuthKey()) {
  const doc = await collection.findOne({ kind: 'auth', key: 'creds' });
  if (!doc?.value) return null;
  return JSON.parse(unseal(doc.value, key), BufferJSON.reviver);
}

// Baileys never sets `creds.registered` after a QR link; it logs in whenever
// `creds.me` exists, so that is the linked test.
const isLinked = (creds) => Boolean(creds?.me?.id);

export async function readRegisteredFlag(collection, key = loadAuthKey()) {
  return isLinked(await readCreds(collection, key));
}
