import assert from 'node:assert/strict';
import { test } from 'node:test';

// The module reads its Evolution env at import time, so each group imports
// it fresh with a query string after setting (or clearing) the env.
const unconfigured = () => import('../server/utils/whatsapp.js?unconfigured');
const configured = () => import('../server/utils/whatsapp.js?configured');

test('normalizeNumber strips the + and keeps digits only', async () => {
  const { normalizeNumber } = await unconfigured();
  assert.equal(normalizeNumber('+1 347 445 1649'), '13474451649');
  assert.equal(normalizeNumber('+39 347 1234567'), '393471234567');
  assert.equal(normalizeNumber('13474451649'), '13474451649');
});

test('normalizeNumber rejects numbers without a country code', async () => {
  const { normalizeNumber } = await unconfigured();
  // 10 digits with no country code: US and Italian mobiles are both 10
  // digits, so there is no safe default to prepend.
  assert.equal(normalizeNumber('3474451649'), null);
  assert.equal(normalizeNumber(''), '');
  assert.equal(normalizeNumber(null), '');
  assert.equal(normalizeNumber(undefined), '');
});

test('sendGroupInviteDm skips cleanly when Evolution is not configured', async () => {
  delete process.env.EVOLUTION_API_URL;
  delete process.env.EVOLUTION_API_KEY;
  delete process.env.EVOLUTION_INSTANCE;
  const { sendGroupInviteDm } = await unconfigured();
  assert.equal(
    await sendGroupInviteDm({ phone: '+1 347 445 1649', firstName: 'Fabio' }),
    'skipped-not-configured',
  );
});

test('sendGroupInviteDm sends digits-only with the invite link', async () => {
  process.env.EVOLUTION_API_URL = 'https://evo.example.test';
  process.env.EVOLUTION_API_KEY = 'test-key';
  process.env.EVOLUTION_INSTANCE = 'itc-nyc';

  let captured;
  globalThis.fetch = async (url, opts) => {
    captured = { url, body: JSON.parse(opts.body) };
    return { status: 201, ok: true };
  };

  const { sendGroupInviteDm } = await configured();
  assert.equal(
    await sendGroupInviteDm({ phone: '+1 347 445 1649', firstName: 'Fabio' }),
    'sent',
  );
  assert.equal(captured.url, 'https://evo.example.test/message/sendText/itc-nyc');
  assert.equal(captured.body.number, '13474451649');
  assert.match(captured.body.text, /Ciao Fabio!/);
  assert.match(captured.body.text, /chat\.whatsapp\.com\/CllWSRvWX49GbLT7dGlSTm/);
});

test('sendGroupInviteDm greets without a name and rejects bad numbers', async () => {
  let captured;
  globalThis.fetch = async (url, opts) => {
    captured = { body: JSON.parse(opts.body) };
    return { status: 201, ok: true };
  };

  const { sendGroupInviteDm } = await configured();
  assert.equal(await sendGroupInviteDm({ phone: '+1 347 445 1649' }), 'sent');
  assert.match(captured.body.text, /^Ciao! Benvenuto/);
  assert.equal(
    await sendGroupInviteDm({ phone: '3474451649', firstName: 'Fabio' }),
    'skipped-bad-number',
  );
  assert.equal(
    await sendGroupInviteDm({ phone: '', firstName: 'Fabio' }),
    'skipped-no-number',
  );
});

test('sendGroupInviteDm reports a failed send without throwing', async () => {
  globalThis.fetch = async () => ({ status: 500, ok: false, text: async () => 'boom' });

  const { sendGroupInviteDm } = await configured();
  assert.equal(
    await sendGroupInviteDm({ phone: '+1 347 445 1649', firstName: 'Fabio' }),
    'failed',
  );
});
