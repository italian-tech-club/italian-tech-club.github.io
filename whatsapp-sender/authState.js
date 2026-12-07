import { BufferJSON, initAuthCreds, proto } from 'baileys';

/**
 * Baileys auth state backed by the whatsapp_sender Mongo collection.
 *
 * Render's free disk is ephemeral and the service sleeps, so credentials and
 * signal keys cannot live in files. They live beside the invite jobs in one
 * collection as { kind: 'auth', key, value } documents. Values are
 * BufferJSON strings because Baileys state contains Buffers.
 */
export async function useMongoAuthState(collection) {
  async function writeData(data, key) {
    const value = JSON.stringify(data, BufferJSON.replacer);
    await collection.updateOne(
      { kind: 'auth', key },
      {
        $set: { kind: 'auth', key, value, updatedAt: new Date() },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true },
    );
  }

  async function readData(key) {
    const doc = await collection.findOne({ kind: 'auth', key });
    if (!doc?.value) return null;
    try {
      return JSON.parse(doc.value, BufferJSON.reviver);
    } catch {
      return null;
    }
  }

  async function removeData(key) {
    await collection.deleteOne({ kind: 'auth', key });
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
    isRegistered: () => Boolean(creds?.registered),
  };
}

export async function readRegisteredFlag(collection) {
  const doc = await collection.findOne({ kind: 'auth', key: 'creds' });
  if (!doc?.value) return false;
  try {
    return Boolean(JSON.parse(doc.value, BufferJSON.reviver)?.registered);
  } catch {
    return false;
  }
}
