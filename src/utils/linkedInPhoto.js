/**
 * Hands a LinkedIn profile photo to the admin panel without anyone copying it.
 *
 * A browser agent can read the LinkedIn page, but it can't drag between tabs,
 * its clipboard writes stall, and its tools redact signed URLs — and the
 * photo's address carries its signature in the query string. So the LinkedIn
 * tab sends itself to /admin with the photo in the URL fragment, which never
 * leaves the browser, and the application whose LinkedIn matches picks it up.
 *
 * The photo travels as the image itself, not its address. media.licdn.com lets
 * linkedin.com read its bytes but sends no CORS header to any other site, so
 * neither our admin page nor our server can be relied on to download it (the
 * server got 403s). The LinkedIn tab can, so it shrinks the photo to an 800px
 * JPEG there. Only if that fails does the address go instead.
 */

export const FRAGMENT_KEY = 'linkedin-photo';
const PHOTO_URL = /^https:\/\/media\.licdn\.com\//i;
const PHOTO_DATA = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/** `fabio-rossi` from any form of a profile link, or '' when it isn't one. */
export const linkedInSlug = (value) => {
  const match = String(value || '').match(/(?:^|linkedin\.com)\/in\/([^/?#\s]+)/i);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]).toLowerCase();
  } catch {
    return match[1].toLowerCase();
  }
};

/**
 * Reads a hand-off from the current URL and removes it, so a reload doesn't
 * repeat it. Takes an image (data URL) or a media.licdn.com address, never a
 * link to anywhere else; either way it only fills a box until "use".
 */
export const takePhotoHandoff = () => {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const photo = params.get(FRAGMENT_KEY);
  if (!photo) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  const profile = linkedInSlug(params.get('profile'));
  return (PHOTO_DATA.test(photo) || PHOTO_URL.test(photo)) && profile ? { photo, profile } : null;
};

/**
 * The script an agent runs on someone's LinkedIn profile. The profile photo is
 * the only `displayphoto` image drawn large near the top of the page; the nav
 * bar, comments and "people also viewed" avatars are all under 50px. When the
 * person has no photo nothing matches — never someone else's.
 *
 * It ends by sending the tab to `targetUrl` with the photo in the fragment.
 * Navigating is the only way out: LinkedIn's CSP (`connect-src`, `form-action`)
 * blocks fetches and form posts to any other site, whatever CORS would allow.
 * `fields` go in the fragment too (the agent API's one-use token).
 */
export const photoHandoffScript = (targetUrl, fields = {}) => {
  const prefix = Object.keys(fields).length ? `${new URLSearchParams(fields)}&` : '';
  return `(async () => {
  const find = () => [...document.images].find((img) => {
    const box = img.getBoundingClientRect();
    return img.complete && /media\\.licdn\\.com\\/.*displayphoto/.test(img.currentSrc)
      && box.width >= 100 && box.top + scrollY < 700;
  });
  let img;
  for (let i = 0; i < 10 && !(img = find()); i += 1) await new Promise((r) => setTimeout(r, 800));
  if (!img) return 'No profile photo on this page.';
  let photo = img.currentSrc;
  try {
    // currentSrc is the small render LinkedIn picked for the page; the same
    // photo exists at shrink_800_800 (see scripts/collect-linkedin-pics.js).
    // Fetch that from this tab, where LinkedIn lets the page read its photos,
    // and fall back to the original render if the bumped URL is refused.
    const big = photo.replace(/displayphoto-(shrink|scale)_\d+_\d+/g, 'displayphoto-shrink_800_800');
    let response = big !== photo ? await fetch(big, { credentials: 'omit' }) : null;
    if (!response || !response.ok) response = await fetch(photo, { credentials: 'omit' });
    if (!response.ok) throw new Error('photo fetch refused');
    const bitmap = await createImageBitmap(await response.blob());
    const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    photo = canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    // Fall back to the address; the admin side shows any error.
  }
  location.href = '${targetUrl}#${prefix}${FRAGMENT_KEY}=' + encodeURIComponent(photo)
    + '&profile=' + encodeURIComponent(location.pathname);
  return 'Photo sent to ${new URL(targetUrl).host}.';
})()`;
};
