import assert from 'node:assert/strict';
import vm from 'node:vm';
import { test } from 'node:test';
import { photoHandoffScript } from '../src/utils/linkedInPhoto.js';
import { photoWidth } from '../server/utils/agentApi.js';

export const jpeg = (width, height = width) => {
  const b = Buffer.alloc(700, 0);
  b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xc0;
  b.writeUInt16BE(17, 4); b[6] = 8;
  b.writeUInt16BE(height, 7); b.writeUInt16BE(width, 9);
  return `data:image/jpeg;base64,${b.toString('base64')}`;
};

test('photoWidth parses JPEG width', () => {
  assert.equal(photoWidth(jpeg(400)), 400);
  assert.equal(photoWidth(jpeg(800)), 800);
  assert.equal(photoWidth(null), null);
  assert.equal(photoWidth('data:image/jpeg;base64,AAAA'), null);
});

test('handoff script tries 800 first', async () => {
  const fetched = [];
  const tab = {
    location: { pathname: '/in/test/', href: '' }, scrollY: 0, setTimeout,
    document: {
      images: [{ complete: true, currentSrc: 'https://media.licdn.com/x/profile-displayphoto-shrink_400_400/0?t=sig', getBoundingClientRect: () => ({ width: 200, top: 10 }) }],
      createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => jpeg(800) }),
    },
    fetch: async (url) => { fetched.push(url); return { ok: true, blob: async () => ({}) }; },
    createImageBitmap: async () => ({ width: 800, height: 800 }),
  };
  const script = photoHandoffScript('https://example.com/agent-photo.html', { token: 'x' });
  assert.ok(script.includes(String.raw`displayphoto-(shrink|scale)_\d+_\d+`), script);
  assert.match(await vm.runInNewContext(script, tab), /Photo sent/);
  assert.ok(fetched[0].includes('shrink_800_800'), fetched[0]);
});

test('handoff script falls back to original on 800 refusal', async () => {
  const fetched = [];
  const tab = {
    location: { pathname: '/in/test/', href: '' }, scrollY: 0, setTimeout,
    document: {
      images: [{ complete: true, currentSrc: 'https://media.licdn.com/x/profile-displayphoto-shrink_400_400/0?t=sig', getBoundingClientRect: () => ({ width: 200, top: 10 }) }],
      createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => jpeg(400) }),
    },
    fetch: async (url) => { fetched.push(url); return { ok: !url.includes('800'), blob: async () => ({}) }; },
    createImageBitmap: async () => ({ width: 400, height: 400 }),
  };
  await vm.runInNewContext(photoHandoffScript('https://example.com/agent-photo.html', { token: 'x' }), tab);
  assert.equal(fetched.length, 2);
  assert.ok(fetched[1].includes('shrink_400_400'));
});
