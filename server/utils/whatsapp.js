/**
 * WhatsApp group-invite DM queue.
 *
 * The site only enqueues. The send happens in whatsapp-sender/run.js, which a
 * scheduled GitHub Action runs every 30 minutes: it reconnects to WhatsApp with
 * Baileys auth state stored in MongoDB, drains this queue, stamps
 * whatsappInviteSentAt, and disconnects. Vercel functions cannot hold a
 * WhatsApp Web session, and an Action on a public repo costs nothing.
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
