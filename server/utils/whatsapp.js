/**
 * WhatsApp group-invite DM queue.
 *
 * The actual send happens in the tiny Render service under whatsapp-sender/.
 * It sleeps on Render's free tier, wakes when there is work, reconnects to
 * WhatsApp with Baileys auth state stored in MongoDB, drains this queue, and
 * goes back to sleep. That keeps hosting free without asking Vercel to hold a
 * persistent WhatsApp Web session, which serverless functions cannot do.
 *
 * This module only enqueues and wakes. It is deliberately free of mongoose:
 * callers pass the WhatsAppSender model, so both the express route and the
 * Vercel function can import it without model-registration collisions.
 */

const GROUP_INVITE_URL = process.env.WHATSAPP_GROUP_INVITE_URL
  || 'https://chat.whatsapp.com/CllWSRvWX49GbLT7dGlSTm?mode=gi_t';

const WAKE_TIMEOUT_MS = 2500;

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
 * Wake the Render sender without waiting for it to finish.
 *
 * A cold start takes about a minute, far longer than an approval webhook
 * should block. The wake request only has to reach Render and start the
 * container; on boot the sender processes pending jobs by itself. A client
 * timeout here is therefore not a failure.
 */
export async function wakeWhatsAppSender() {
  const url = (process.env.WHATSAPP_SENDER_URL || '').replace(/\/$/, '');
  const secret = process.env.WHATSAPP_SENDER_SECRET || '';
  if (!url || !secret) return 'skipped-not-configured';

  try {
    await fetch(`${url}/wake`, {
      method: 'POST',
      headers: { 'x-sender-secret': secret },
      signal: AbortSignal.timeout(WAKE_TIMEOUT_MS),
    });
    return 'wake-sent';
  } catch {
    // Cold starts and client timeouts are expected. The daily cron is the
    // backstop if this wake never lands.
    return 'wake-attempted';
  }
}

/**
 * Queue one invite DM for an approved member and wake the sender.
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
    await wakeWhatsAppSender();
    return result.upsertedCount > 0 ? 'queued' : 'already-queued';
  } catch (error) {
    console.error('queueGroupInviteDm failed:', error.message);
    return 'failed';
  }
}

/** Pending invite jobs that are due for an attempt. Used by the daily cron. */
export async function countDueWhatsAppInvites(model, now = new Date()) {
  return model.countDocuments({
    kind: 'job',
    status: { $in: ['pending', 'failed'] },
    attempts: { $lt: 5 },
    $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }],
  });
}
