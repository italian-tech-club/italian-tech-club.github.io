/**
 * Hands a LinkedIn profile photo to the admin panel without anyone copying it.
 *
 * A browser agent can read the LinkedIn page, but it can't drag between tabs,
 * its clipboard writes stall, and its tools redact signed URLs — and the
 * photo's address carries its signature in the query string. So the LinkedIn
 * tab sends itself to /admin with the address in the URL fragment, which never
 * leaves the browser, and the application whose LinkedIn matches picks it up.
 */

const FRAGMENT_KEY = 'linkedin-photo';
const PHOTO_URL = /^https:\/\/media\.licdn\.com\//i;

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
 * repeat it. Only a media.licdn.com address is taken: the panel never shows a
 * photo from anywhere else on the strength of a link.
 */
export const takePhotoHandoff = () => {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const photo = params.get(FRAGMENT_KEY);
  if (!photo) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  const profile = linkedInSlug(params.get('profile'));
  return PHOTO_URL.test(photo) && profile ? { photo, profile } : null;
};

/**
 * The script an agent runs on someone's LinkedIn profile. The profile photo is
 * the only `displayphoto` image drawn large near the top of the page; the nav
 * bar, comments and "people also viewed" avatars are all under 50px. When the
 * person has no photo nothing matches — never someone else's.
 */
export const photoHandoffScript = (adminUrl) => `(async () => {
  const find = () => [...document.images].find((img) => {
    const box = img.getBoundingClientRect();
    return img.complete && /media\\.licdn\\.com\\/.*displayphoto/.test(img.currentSrc)
      && box.width >= 100 && box.top + scrollY < 700;
  });
  let img;
  for (let i = 0; i < 10 && !(img = find()); i += 1) await new Promise((r) => setTimeout(r, 800));
  if (!img) return 'No profile photo on this page.';
  location.href = '${adminUrl}#${FRAGMENT_KEY}=' + encodeURIComponent(img.currentSrc)
    + '&profile=' + encodeURIComponent(location.pathname);
  return 'Photo sent to the admin panel.';
})()`;
