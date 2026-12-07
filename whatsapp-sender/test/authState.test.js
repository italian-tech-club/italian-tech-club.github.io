import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRegisteredFlag, useMongoAuthState } from '../authState.js';

function fakeCollection() {
  const docs = new Map();
  const id = (filter) => `${filter.kind}:${filter.key}`;
  return {
    docs,
    async findOne(filter) {
      return docs.get(id(filter)) || null;
    },
    async updateOne(filter, update) {
      const existing = docs.get(id(filter)) || {};
      docs.set(id(filter), { ...existing, ...(update.$setOnInsert || {}), ...(update.$set || {}) });
      return { upsertedCount: existing.kind ? 0 : 1 };
    },
    async deleteOne(filter) {
      docs.delete(id(filter));
      return { deletedCount: 1 };
    },
    async deleteMany(filter) {
      for (const key of [...docs.keys()]) {
        if (key.startsWith(`${filter.kind}:`)) docs.delete(key);
      }
      return { deletedCount: 1 };
    },
  };
}

test('mongo auth state persists creds and signal keys in one collection', async () => {
  const collection = fakeCollection();
  const auth = await useMongoAuthState(collection);

  assert.equal(auth.isRegistered(), false);
  assert.equal(await readRegisteredFlag(collection), false);
  assert.ok(collection.docs.has('auth:creds'));

  auth.state.creds.registered = true;
  await auth.saveCreds();
  assert.equal(await readRegisteredFlag(collection), true);

  await auth.state.keys.set({
    'pre-key': {
      1: { public: Buffer.from([1, 2, 3]), private: Buffer.from([4, 5, 6]) },
    },
  });
  const loaded = await auth.state.keys.get('pre-key', ['1']);
  assert.deepEqual([...loaded['1'].public], [1, 2, 3]);

  await auth.state.keys.set({ 'pre-key': { 1: null } });
  assert.equal(collection.docs.has('auth:pre-key-1'), false);

  await auth.clearAuth();
  assert.equal(collection.docs.size, 0);
});
