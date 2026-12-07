import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { photoHandoffScript } from '../src/utils/linkedInPhoto.js';

// Admin actions must never open a native popup: browser agents cannot click
// window.confirm() or alert(), so questions and errors have to live in the page.
// Photos likewise need a route an agent can drive: typing the image address.
const server = await createServer({ server: { host: '127.0.0.1', port: 4175, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const applicant = {
  id: 'app-1', status: 'Pending', firstName: 'Fabio', lastName: 'Rossi', email: 'fabio@example.test',
  whatsapp: '+1 212 555 0123', city: 'New York', company: 'Acme', jobTitle: 'Engineer', linkedIn: '',
  expertise: '', motivation: 'Community', special: '', referral: '', gdprConsent: true, submittedAt: '2026-12-01T10:00:00.000Z',
};
const PHOTO_URL = 'https://media.licdn.com/dms/image/v2/abc/profile-displayphoto-shrink_200_200/0/1?e=1&t=x';
// Previews point <img> at the typed address; keep that off the network.
const blockPhotos = (page) => page.route('https://media.licdn.com/**', (route) => route.fulfill({ status: 404, body: '' }));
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
  await blockPhotos(page);
  await page.goto('http://127.0.0.1:4175/tests/fixtures/gomry.html');

  // An agent types the photo address: a profile-page URL is refused in the
  // card, the image address is held for the approval.
  const photoBox = page.getByRole('textbox', { name: 'Photo URL for Fabio Rossi' });
  await photoBox.fill('https://www.linkedin.com/in/fabio-rossi/');
  await photoBox.press('Enter');
  await page.getByText('That is the profile page', { exact: false }).waitFor();
  await photoBox.fill(PHOTO_URL);
  await page.getByRole('button', { name: 'Use photo URL for Fabio Rossi' }).click();
  await page.getByText('Image URL held', { exact: false }).waitFor();
  assert.equal(await photoBox.inputValue(), '');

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
  assert.equal(decisions[0].profilePicUrl, PHOTO_URL, 'the held photo address rides on the approval');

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
    await blockPhotos(admin);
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
        if (body.action === 'set-profile-photo') return json({ success: true, message: 'Photo saved.' });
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

  // An existing member's photo saves as soon as the address is entered.
  await admin.getByRole('button', { name: 'fix' }).click();
  const memberBox = admin.getByRole('textbox', { name: 'Photo URL for Marco Verdi' });
  await memberBox.fill(PHOTO_URL);
  await memberBox.press('Enter');
  await admin.getByText('Photo saved.').waitFor();
  const saved = posts.filter((p) => p.action === 'set-profile-photo');
  assert.deepEqual(saved.map((p) => [p.profileId, p.profilePicUrl]), [['m2', PHOTO_URL]]);

  // The agent route for photos: a script on the LinkedIn tab finds the profile
  // photo (not the nav-bar or sidebar avatars), downloads it there — only
  // linkedin.com may read media.licdn.com — and brings the image to the card.
  const avatar = (name, size) => `https://media.licdn.com/dms/image/v2/${name}/profile-displayphoto-shrink_${size}_${size}/0/1?e=2&t=sig`;
  const TOP_CARD = avatar('giulia', 800);
  const linkedInPage = (withPhoto) => `<!doctype html><body style="margin:0">
    <header><img src="${avatar('viewer', 100)}" width="24" height="24"></header>
    <main><section style="height:400px"><img src="${avatar('cover', 350).replace('profile-displayphoto', 'backgroundimage')}" width="792" height="160">
      ${withPhoto ? `<img src="${TOP_CARD}" width="152" height="152">` : '<img src="/ghost.svg" width="152" height="152">'}</section>
      <section style="height:1400px"></section>
      <aside><img src="${avatar('someone-else', 200)}" width="48" height="48"></aside></main></body>`;
  const giulia = {
    ...applicant, id: 'app-2', status: 'Pending', firstName: 'Giulia', lastName: 'Neri', email: 'giulia@example.test',
    linkedIn: 'https://www.linkedin.com/in/Giulia-Neri-1a/?originalSubdomain=it',
  };
  const handoffDecisions = [];
  const agent = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  agent.on('pageerror', (error) => errors.push(error.message));
  agent.on('dialog', async (dialog) => { dialogs.push(dialog.message()); await dialog.dismiss(); });
  await blockPhotos(agent);
  let linkedInServesPhoto = false;
  const greenSquare = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAeElEQVR4nO3PQQkAMAzAwJqbu4muiD2OQSACLjP3/J0XNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWvDWAlgQEMST5sgnAAAAAElFTkSuQmCC', 'base64');
  await agent.route((url) => url.href === TOP_CARD, (route) => (linkedInServesPhoto
    ? route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': 'https://www.linkedin.com' }, body: greenSquare })
    : route.fulfill({ status: 403, body: '' })));
  await agent.addInitScript(() => {
    if (location.host === '127.0.0.1:4175') localStorage.setItem('itc_admin_session', JSON.stringify({ token: 't', email: 'admin@example.test' }));
  });
  await agent.route('https://www.linkedin.com/**', (route) => route.fulfill({
    contentType: 'text/html', body: linkedInPage(!route.request().url().includes('no-photo')),
  }));
  await agent.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/community/gomry-admin' && request.method() === 'GET') {
      return json({ success: true, hub: 'New York', pending: giulia.status === 'Pending' ? [giulia] : [], recent: [], members: {}, otherHubs: [] });
    }
    if (url.pathname === '/api/community/gomry-admin' && request.method() === 'POST') {
      handoffDecisions.push(request.postDataJSON());
      giulia.status = request.postDataJSON().decision;
      return json({ success: true, message: 'ok' });
    }
    return json({ success: true, email: 'admin@example.test', events: [], members: [], pendingProfiles: [], claimRequests: [] });
  });
  const script = photoHandoffScript('http://127.0.0.1:4175/admin');

  // No photo on the profile: nothing is sent, and no other avatar is taken.
  await agent.goto('https://www.linkedin.com/in/no-photo/');
  assert.equal(await agent.evaluate(script), 'No profile photo on this page.');
  assert.match(agent.url(), /linkedin\.com/);

  const handOff = async () => {
    await agent.goto('https://www.linkedin.com/in/giulia-neri-1a/');
    await Promise.all([agent.waitForURL('http://127.0.0.1:4175/admin'), agent.evaluate(script).catch(() => {})]);
    const box = agent.getByRole('textbox', { name: 'Photo URL for Giulia Neri' });
    await agent.getByText('Their LinkedIn photo is in the photo URL box', { exact: false }).waitFor();
    assert.equal(new URL(agent.url()).hash, '', 'the hand-off is removed from the address bar');
    return box.inputValue();
  };

  // If LinkedIn won't hand the bytes over, the address still comes across.
  assert.equal(await handOff(), TOP_CARD, 'the top-card photo, not the nav or sidebar avatar');

  // Normally the image itself comes across, shrunk to a JPEG on the LinkedIn tab.
  linkedInServesPhoto = true;
  const handedOver = await handOff();
  assert.match(handedOver, /^data:image\/jpeg;base64,/);
  await agent.getByRole('button', { name: 'Use photo URL for Giulia Neri' }).click();
  await agent.getByText('Photo held', { exact: false }).waitFor();
  await agent.getByRole('button', { name: 'Approve', exact: true }).click();
  await agent.getByRole('button', { name: 'Yes, approve' }).click();
  await agent.waitForFunction(() => !document.body.innerText.includes('Giulia Neri'));
  assert.deepEqual(handoffDecisions.map((d) => [d.applicationId, d.decision, d.profilePic, d.profilePicUrl]), [['app-2', 'Accepted', handedOver, undefined]]);

  // A photo for someone with no application here fills nothing in.
  await agent.goto('about:blank');
  await agent.goto(`http://127.0.0.1:4175/admin#linkedin-photo=${encodeURIComponent(TOP_CARD)}&profile=%2Fin%2Fstranger%2F`);
  await agent.getByRole('alert').filter({ hasText: 'No application here links to linkedin.com/in/stranger' }).waitFor();
  await agent.close();

  assert.deepEqual(dialogs, [], 'no native popup may open');
  assert.deepEqual(errors, []);
  console.log('Admin browser checks passed: Gomry confirm/cancel/approve, typed photo URL (pending + member), LinkedIn photo hand-off, event delete fits, failed reject in page, claim count, no native dialogs.');
} finally {
  await browser.close();
  await server.close();
}
