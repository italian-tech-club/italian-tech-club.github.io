import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

// Approve and reject must work without a native popup: browser agents cannot
// click window.confirm(), so the question has to live in the page.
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

  assert.deepEqual(dialogs, [], 'no native popup may open');
  assert.deepEqual(errors, []);
  console.log('Gomry admin browser checks passed: in-page confirm, cancel, approve, no native dialog.');
} finally {
  await browser.close();
  await server.close();
}
