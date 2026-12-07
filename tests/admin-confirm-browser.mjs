import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

// Admin actions must never open a native popup: browser agents cannot click
// window.confirm() or alert(), so questions and errors have to live in the page.
const server = await createServer({ server: { host: '127.0.0.1', port: 4175, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const applicant = {
  id: 'app-1', status: 'Pending', firstName: 'Fabio', lastName: 'Rossi', email: 'fabio@example.test',
  whatsapp: '+1 212 555 0123', city: 'New York', company: 'Acme', jobTitle: 'Engineer', linkedIn: '',
  expertise: '', motivation: 'Community', special: '', referral: '', gdprConsent: true, submittedAt: '2026-12-01T10:00:00.000Z',
};
const decisions = [];
const errors = [];
const dialogs = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', async (dialog) => { dialogs.push(dialog.message()); await dialog.dismiss(); });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/community/gomry-admin' && route.request().method() === 'GET') {
      return json({ success: true, hub: 'New York', pending: applicant.status === 'Pending' ? [applicant] : [], recent: [], members: {}, otherHubs: [] });
    }
    if (url.pathname === '/api/community/gomry-admin' && route.request().method() === 'POST') {
      decisions.push(route.request().postDataJSON());
      applicant.status = route.request().postDataJSON().decision;
      return json({ success: true, message: 'ok' });
    }
    throw new Error(`Unexpected API call: ${route.request().method()} ${url.pathname}`);
  });
  await page.goto('http://127.0.0.1:4175/tests/fixtures/gomry.html');

  // First click only asks; Cancel backs out without a request.
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByText('Approve Fabio Rossi?', { exact: false }).waitFor();
  await page.screenshot({ path: '/tmp/itc-gomry-confirm.png' });
  await page.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(decisions.length, 0);
  await page.getByRole('button', { name: 'Approve', exact: true }).waitFor();

  // Second click on the in-page "Yes, approve" sends the decision.
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, approve' }).click();
  await page.waitForFunction(() => !document.body.innerText.includes('Fabio Rossi'));
  assert.deepEqual(decisions.map((d) => [d.applicationId, d.decision]), [['app-1', 'Accepted']]);

  // The real /admin page, signed in with a fake session and mocked APIs.
  const longTitle = 'Italian Tech Club NYC Aperitivo — December Founders & Investors Edition';
  let members = [
    { _id: 'p1', firstName: 'Lucia', lastName: 'Bianchi', email: 'l@example.test', status: 'pending', seeded: true, claimed: false },
    { _id: 'm2', firstName: 'Marco', lastName: 'Verdi', email: 'm@example.test', status: 'approved', seeded: true, claimed: false },
  ];
  const pendingProfiles = [{ _id: 'p1', firstName: 'Lucia', lastName: 'Bianchi', email: 'l@example.test', createdAt: '2026-12-01T00:00:00Z', status: 'pending', emailVerified: true }];
  const posts = [];
  const openAdmin = async (width) => {
    const admin = await browser.newPage({ viewport: { width, height: 900 } });
    admin.on('pageerror', (error) => errors.push(error.message));
    admin.on('dialog', async (dialog) => { dialogs.push(dialog.message()); await dialog.dismiss(); });
    await admin.addInitScript(() => localStorage.setItem('itc_admin_session', JSON.stringify({ token: 't', email: 'admin@example.test' })));
    await admin.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (url.pathname === '/api/events') return json({ success: true, events: [{ _id: 'e1', title: longTitle, date: '2026-12-10', type: 'Aperitivo', location: 'SoHo, New York', time: '18:30' }] });
      if (url.pathname === '/api/community/admin' && request.method() === 'GET') return json({ success: true, pendingProfiles, claimRequests: [], members, stats: null });
      if (url.pathname === '/api/community/admin' && request.method() === 'POST') {
        const body = request.postDataJSON();
        posts.push(body);
        if (body.action === 'reject-profile') return json({ success: false, message: 'Profile not found' }, 404);
        return json({ success: true, message: `Sent ${body.profileIds?.length} claim emails.` });
      }
      return json({ success: true, email: 'admin@example.test' });
    });
    await admin.goto('http://127.0.0.1:4175/admin');
    return admin;
  };

  // A long event title must not push "Yes, delete" off the card.
  for (const width of [820, 1280]) {
    const admin = await openAdmin(width);
    await admin.getByTitle('Delete').click();
    const yes = await admin.getByRole('button', { name: 'Yes, delete' }).boundingBox();
    const cancel = await admin.getByRole('button', { name: 'Cancel' }).boundingBox();
    assert.ok(yes.x >= 0 && cancel.x + cancel.width <= width, `confirm buttons inside the ${width}px viewport`);
    assert.equal(await admin.evaluate(() => document.documentElement.scrollWidth), width, 'no horizontal scroll');
    await admin.close();
  }

  // A failed reject reports in the row, not in alert().
  const admin = await openAdmin(1280);
  await admin.getByRole('button', { name: 'Community' }).click();
  await admin.locator('tbody input[type=checkbox]').first().waitFor();
  const boxes = admin.locator('tbody input[type=checkbox]');
  for (let i = 0; i < await boxes.count(); i += 1) await boxes.nth(i).check();
  await admin.getByRole('button', { name: /Pending/ }).first().click();
  await admin.getByRole('button', { name: 'Reject' }).click();
  await admin.getByRole('button', { name: 'Yes, reject' }).click();
  await admin.getByRole('alert').filter({ hasText: 'Profile not found' }).waitFor();

  // The claim question counts the members that will actually be emailed.
  members = members.filter((m) => m._id !== 'p1');
  await admin.getByRole('button', { name: 'Refresh' }).click();
  await admin.getByRole('button', { name: /Members/ }).first().click();
  await admin.getByRole('button', { name: 'Send to 1 selected' }).click();
  assert.equal(await admin.getByRole('group').first().getAttribute('aria-label'), 'Send the claim email to 1 member?');
  await admin.getByRole('button', { name: 'Yes, send' }).click();
  await admin.getByText('Sent 1 claim emails.').waitFor();
  assert.deepEqual(posts.filter((p) => p.action === 'send-claim-emails').at(-1).profileIds, ['m2']);

  assert.deepEqual(dialogs, [], 'no native popup may open');
  assert.deepEqual(errors, []);
  console.log('Admin browser checks passed: Gomry confirm/cancel/approve, event delete fits, failed reject in page, claim count, no native dialogs.');
} finally {
  await browser.close();
  await server.close();
}
