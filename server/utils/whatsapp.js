/**
 * WhatsApp group-invite DM queue.
 *
 * The site only enqueues. The send happens in whatsapp-sender/run.js, a GitHub
 * Action: it reconnects to WhatsApp with Baileys auth state stored in MongoDB,
 * drains this queue, stamps whatsappInviteSentAt, and disconnects. Vercel
 * functions cannot hold a WhatsApp Web session, and an Action on a public repo
 * costs nothing. The site starts that Action as soon as it queues a DM
 * (startInviteSender); the Action's own schedule is only the retry backstop,
 * because GitHub fires schedules late or not at all.
 *
 * Deliberately free of mongoose: callers pass the WhatsAppSender model, so both
 * the express route and the Vercel function can import it without
 * model-registration collisions.
 */

export const GROUP_INVITE_URL = process.env.WHATSAPP_GROUP_INVITE_URL
  || 'https://chat.whatsapp.com/CllWSRvWX49GbLT7dGlSTm?mode=gi_t';

/**
 * Normalise a free-text WhatsApp number.
 *
 * Baileys wants full international format, digits only, no `+`. Require a
 * plausible international length: 11-15 digits covers the club's population
 * (US 11, Italy 12, most of Europe 11-13). A 10-digit string is almost
 * certainly missing its country code, and prepending `1` would corrupt
 * Italian mobiles, which are also 10 digits, so it is rejected instead of
 * sent somewhere wrong.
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

// The workflow file in this repo; the token is a fine-grained PAT limited to
// this repository with Actions: read and write, set in Vercel.
const SENDER_DISPATCH_URL = 'https://api.github.com/repos/italian-tech-club/italian-tech-club.github.io/actions/workflows/whatsapp-invites.yml/dispatches';
const DISPATCH_TIMEOUT_MS = 5000;

export const inviteText = (firstName) => `Ciao${firstName ? ` ${firstName}` : ''}! Benvenuto/a nell'Italian Tech Club NYC 🎉\n\nEntra nel gruppo WhatsApp della community qui: ${GROUP_INVITE_URL}`;

/**
 * Queue one invite DM for an approved member.
 *
 * Returns 'queued', 'already-queued', 'skipped-no-number',
 * 'skipped-bad-number', or 'failed'. Never throws: a WhatsApp problem must
 * not undo a member's profile or the approval that just happened. The job is
 * unique per profile, so webhook bursts cannot create duplicates.
 */
export async function queueGroupInviteDm({ phone, firstName, profileId, email, model } = {}) {
  const number = normalizeNumber(phone);
  if (number === '') return 'skipped-no-number';
  if (number === null) return 'skipped-bad-number';
  if (!model || !profileId) return 'failed';

  try {
    const result = await model.updateOne(
      { kind: 'job', profileId },
      {
        $setOnInsert: {
          kind: 'job',
          profileId,
          email: email || null,
          firstName: firstName || '',
          phone: number,
          text: inviteText(firstName),
          status: 'pending',
          attempts: 0,
        },
      },
      { upsert: true },
    );
    return result.upsertedCount > 0 ? 'queued' : 'already-queued';
  } catch (error) {
    console.error('queueGroupInviteDm failed:', error.message);
    return 'failed';
  }
}

/**
 * Start the sender Action now instead of waiting for its schedule.
 *
 * Returns 'started', 'no-token' (GH_DISPATCH_TOKEN unset, e.g. local dev),
 * 'failed-<status>' or 'failed'. Never throws: the DM is already queued, and
 * the next run of any kind sends it.
 */
export async function startInviteSender({ token = process.env.GH_DISPATCH_TOKEN, fetchImpl = fetch } = {}) {
  if (!token) return 'no-token';
  try {
    const response = await fetchImpl(SENDER_DISPATCH_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'itc-nyc-site',
      },
      body: JSON.stringify({ ref: 'main' }),
      signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
    });
    return response.ok ? 'started' : `failed-${response.status}`;
  } catch (error) {
    console.error('startInviteSender failed:', error.message);
    return 'failed';
  }
}
