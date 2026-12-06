/**
 * WhatsApp invite DM for a freshly accepted member, via Evolution API.
 *
 * The direct add almost never passes — members' privacy settings block being
 * added to groups by non-contacts — and WhatsApp itself falls back to sending
 * the group invite link by DM. So this skips the add entirely and DMs the link
 * straight away, which is what the UI does 90% of the time anyway.
 *
 * Evolution API is a Baileys (linked-device) gateway, not Meta's official
 * Business API: the official Groups API has no add-participant endpoint and
 * caps groups at 8 members, so it cannot do this at all. The instance is
 * linked to Giuseppe's personal number (his call, Dec 2026: the ban risk is
 * accepted; a separate club number does not exist). The number must be an
 * admin of the community group only if an add is ever attempted — the DM
 * needs no admin rights, just a linked session.
 *
 * Deliberately free of mongoose so both the express route and the Vercel
 * function can import it, same as memberWelcome.js and profilePhoto.js.
 */

const EVOLUTION_URL = (process.env.EVOLUTION_API_URL || '').replace(/\/$/, '');
const EVOLUTION_KEY = process.env.EVOLUTION_API_KEY || '';
const EVOLUTION_INSTANCE = process.env.EVOLUTION_INSTANCE || 'itc-nyc';
// The same link the site already serves at /whatsapp and /qr. Env-overridable
// so a reset link doesn't need a redeploy.
const GROUP_INVITE_URL = process.env.WHATSAPP_GROUP_INVITE_URL
  || 'https://chat.whatsapp.com/CllWSRvWX49GbLT7dGlSTm?mode=gi_t';

const FETCH_TIMEOUT_MS = 15000;

/**
 * Normalise a free-text WhatsApp number for Evolution's sendText.
 *
 * Evolution takes the number in full international format, digits only — no
 * `+`. So strip everything but digits, then require a plausible international
 * length: 11–15 digits covers the club's population (US 11, Italy 12, most
 * of Europe 11–13). A 10-digit string is almost certainly missing its country
 * code, and prepending `1` would corrupt Italian mobiles, which are also 10
 * digits — so it is rejected instead of sent somewhere wrong.
 *
 * Returns the digits, '' when there is no number at all, or null when the
 * value is present but not a usable international number.
 */
export function normalizeNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length < 11 || digits.length > 15) return null;
  return digits;
}

const inviteText = (firstName) => `Ciao${firstName ? ` ${firstName}` : ''}! Benvenuto/a nell'Italian Tech Club NYC 🎉\n\nEntra nel gruppo WhatsApp della community qui: ${GROUP_INVITE_URL}`;

/**
 * DM the group invite link to one accepted member.
 *
 * Returns 'sent', 'skipped-no-number' (no WhatsApp number on the
 * application), 'skipped-bad-number' (a number is there but not a usable
 * international one — e.g. missing its country code), 'skipped-not-configured'
 * (Evolution API env missing) or 'failed'. Never throws: a WhatsApp problem
 * must not undo a member's profile or the approval that just happened.
 */
export async function sendGroupInviteDm({ phone, firstName } = {}) {
  const number = normalizeNumber(phone);
  if (number === '') return 'skipped-no-number';
  if (number === null) return 'skipped-bad-number';
  if (!EVOLUTION_URL || !EVOLUTION_KEY || !EVOLUTION_INSTANCE) return 'skipped-not-configured';

  let response;
  try {
    response = await fetch(
      `${EVOLUTION_URL}/message/sendText/${encodeURIComponent(EVOLUTION_INSTANCE)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: EVOLUTION_KEY },
        body: JSON.stringify({ number, text: inviteText(firstName), linkPreview: true }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
    );
  } catch (error) {
    console.error(`sendGroupInviteDm(${number}) failed:`, error.message);
    return 'failed';
  }

  if (response.status !== 201 && !response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 200);
    console.error(`sendGroupInviteDm(${number}) failed: HTTP ${response.status} ${detail}`);
    return 'failed';
  }

  return 'sent';
}
